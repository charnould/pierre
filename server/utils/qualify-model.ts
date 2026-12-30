import { Database } from 'bun:sqlite'
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'

import { activityTimestamp } from '../../shared/activities'
import {
  CARL_RECLAMATION_FIELDS,
  CARL_TRAVAUX_FIELDS,
  type CarlField,
  type CarlRegister,
  type CarlResult,
  isCarlArrayField
} from '../../shared/carl'
import { openDatastore } from './datastore-db'
import { migrateDatastore } from './migrations'
import { datastorePaths, modelDir } from './paths'
import { recordTelemetry } from './telemetry'

const COMMIT_BATCH = 100
const INFERENCE_WAVE = 500

export type QualifiedTableName = 'reclamations' | 'prestations_travaux'

export type QualifiedTableSpec = {
  readonly table: QualifiedTableName
  readonly label: string
  readonly idCol: 'id_reclamation' | 'id_prestation'
  readonly textCol: 'message_initial' | 'libelle_prestation'
  readonly requireTextColumn: boolean
  readonly register: CarlRegister
  readonly fields: readonly CarlField[]
}

/** Source unique de correspondance table Core Data HLM <-> qualification CARL v2. */
export const QUALIFIED_TABLES: Readonly<Record<QualifiedTableName, QualifiedTableSpec>> = {
  reclamations: {
    table: 'reclamations',
    label: 'CARL réclamations',
    idCol: 'id_reclamation',
    textCol: 'message_initial',
    requireTextColumn: true,
    register: 'reclamation',
    fields: CARL_RECLAMATION_FIELDS
  },
  prestations_travaux: {
    table: 'prestations_travaux',
    label: 'CARL prestations travaux',
    idCol: 'id_prestation',
    textCol: 'libelle_prestation',
    requireTextColumn: false,
    register: 'travaux',
    fields: CARL_TRAVAUX_FIELDS
  }
}

export const QUALIFIED_TABLE_NAMES = [
  'reclamations',
  'prestations_travaux'
] as const satisfies readonly QualifiedTableName[]

export function isQualifiedTable(name: string): name is QualifiedTableName {
  return name === 'reclamations' || name === 'prestations_travaux'
}

export class QualificationError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'QualificationError'
  }
}

type ClassifyFn = (text: string) => Promise<CarlResult>
type MissingRow = { id: string; text: string | null }
type FreshRow = { id: string; output: string }

function tableExists(db: Database, name: string): boolean {
  return (
    db
      .query<{ n: number }, [string]>(
        "SELECT COUNT(*) AS n FROM sqlite_master WHERE type = 'table' AND name = ?"
      )
      .get(name)?.n === 1
  )
}

function tableColumns(db: Database, name: string): Set<string> {
  return new Set(
    db
      .query<{ name: string }, []>(`PRAGMA table_info("${name}")`)
      .all()
      .map((row) => row.name)
  )
}

export function installedCarlVersion(): string {
  const file = join(modelDir('carl'), 'version')
  if (!existsSync(file)) return 'carl-local'
  return readFileSync(file, 'utf8').trim() || 'carl-local'
}

/** O(1) PK seek confirming whether `model_qualifications` has at least one row for `tableName`. */
export function hasQualifications(
  db: Database,
  tableName: QualifiedTableName,
  schema?: 'canonical'
): boolean {
  const prefix = schema ? `${schema}.` : ''
  return (
    db
      .query<{ ok: number }, [string]>(
        `SELECT 1 AS ok FROM ${prefix}model_qualifications WHERE table_name = ? LIMIT 1`
      )
      .get(tableName) !== null
  )
}

/**
 * Parses one JSON qualification object once, dropping `null`, `""`, and `[]`.
 */
export function parseQualificationOutput(raw: unknown): Record<string, unknown> {
  if (typeof raw !== 'string' || !raw) return {}
  let parsed: unknown
  try {
    parsed = JSON.parse(raw)
  } catch {
    return {}
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {}
  const out: Record<string, unknown> = {}
  for (const [key, value] of Object.entries(parsed as Record<string, unknown>)) {
    if (value === null || value === undefined) continue
    if (typeof value === 'string') {
      const trimmed = value.trim()
      if (!trimmed) continue
      out[key] = trimmed
      continue
    }
    if (Array.isArray(value)) {
      const items = value
        .filter((entry): entry is string => typeof entry === 'string')
        .map((entry) => entry.trim())
        .filter((entry) => entry.length > 0)
      if (items.length > 0) out[key] = items
      continue
    }
    if (typeof value === 'number' || typeof value === 'boolean') {
      out[key] = value
    }
  }
  return out
}

/** Single-query fingerprint per qualified table (`version:count|...`) for projection invalidation. */
export function qualificationFingerprints(db: Database): Map<string, string> {
  const result = new Map<string, string>()
  if (!tableExists(db, 'model_qualifications')) return result
  const rows = db
    .query<{ table_name: string; model_version: string; n: number }, []>(
      `SELECT table_name, model_version, COUNT(*) AS n
       FROM model_qualifications
       GROUP BY table_name, model_version
       ORDER BY table_name, model_version`
    )
    .all()
  for (const row of rows) {
    const part = `${row.model_version}:${row.n}`
    const prev = result.get(row.table_name)
    result.set(row.table_name, prev ? `${prev}|${part}` : part)
  }
  return result
}

/** Shared SQL filter helper for scalar and JSON-array CARL columns (Tickets & OTTO). */
export function buildQualificationValueFilter(
  column: string,
  expr: string,
  values: readonly string[]
): { sql: string; params: string[] } {
  const params = [...values]
  if (isCarlArrayField(column)) {
    const match =
      values.length === 1 ? 'value = ?' : `value IN (${values.map(() => '?').join(', ')})`
    return {
      sql: `EXISTS (SELECT 1 FROM json_each(${expr}) WHERE ${match})`,
      params
    }
  }
  const sql =
    values.length === 1 ? `${expr} = ?` : `${expr} IN (${values.map(() => '?').join(', ')})`
  return { sql, params }
}

/**
 * Delta-only CARL qualification: reads rows absent from `model_qualifications` or
 * qualified with a different `model_version`, classifies in waves of 500 texts, and
 * commits in slices of 100 rows without rewriting the canonical Core Data table.
 */
export async function qualifyMissing(
  table: QualifiedTableName,
  classifyText?: ClassifyFn,
  versionOverride?: string
): Promise<number> {
  const spec = QUALIFIED_TABLES[table]
  await migrateDatastore(datastorePaths().database)
  const db = openDatastore()
  try {
    if (!tableExists(db, spec.table)) return 0
    const cols = tableColumns(db, spec.table)
    if (!cols.has(spec.idCol)) {
      throw new QualificationError(`La colonne ${spec.idCol} est absente.`)
    }
    if (!cols.has(spec.textCol)) {
      if (spec.requireTextColumn) {
        throw new QualificationError(`La colonne ${spec.textCol} est absente.`)
      }
      return 0
    }

    const version = versionOverride ?? installedCarlVersion()
    const total =
      db.query<{ n: number }, []>(`SELECT COUNT(*) AS n FROM "${spec.table}"`).get()?.n ?? 0
    const missing = db
      .query<MissingRow, [string, string]>(
        `SELECT t."${spec.idCol}" AS id, t."${spec.textCol}" AS text
         FROM "${spec.table}" t
         LEFT JOIN model_qualifications q
           ON q.table_name = ?
          AND q.item_id = t."${spec.idCol}"
          AND q.model_version = ?
         WHERE q.item_id IS NULL
           AND t."${spec.idCol}" IS NOT NULL
           AND TRIM(t."${spec.idCol}") != ''`
      )
      .all(spec.table, version)

    if (missing.length === 0) {
      console.info(`${spec.label} : ${total}/${total} déjà qualifiées (${version})`)
      return 0
    }

    console.info(`${spec.label} : ${total} au total, ${missing.length} à qualifier (${version})`)
    const classifyBatch = classifyText ? null : (await import('./carl-session')).classifyBatch
    const insert = db.prepare(
      `INSERT OR REPLACE INTO model_qualifications (table_name, item_id, model_version, output, date_heure)
       VALUES (?, ?, ?, ?, ?)`
    )
    const commit = db.transaction((batch: readonly FreshRow[]) => {
      const now = activityTimestamp()
      for (const item of batch) {
        insert.run(spec.table, item.id, version, item.output, now)
      }
      recordTelemetry('modele.carl', db, batch.length)
    })

    const pending: FreshRow[] = []
    let qualified = 0
    const started = performance.now()
    function flush() {
      if (pending.length === 0) return
      commit(pending)
      qualified += pending.length
      pending.length = 0
      console.info(`${spec.label} : ${qualified}/${missing.length} qualifiées`)
    }

    const uniqueGroups = new Map<string, string[]>()
    for (const row of missing) {
      const key = (row.text ?? '').trim()
      const ids = uniqueGroups.get(key)
      if (ids) ids.push(row.id)
      else uniqueGroups.set(key, [row.id])
    }
    const uniqueEntries = [...uniqueGroups.entries()]

    try {
      if (classifyText) {
        for (const [text, ids] of uniqueEntries) {
          const output = JSON.stringify(await classifyText(text))
          for (const id of ids) {
            pending.push({ id, output })
            if (pending.length === COMMIT_BATCH) flush()
          }
        }
        flush()
      } else {
        for (let offset = 0; offset < uniqueEntries.length; offset += INFERENCE_WAVE) {
          const wave = uniqueEntries.slice(offset, offset + INFERENCE_WAVE)
          const outputs = await classifyBatch!(
            wave.map(([text]) => text),
            spec.register
          )
          for (let i = 0; i < wave.length; i += 1) {
            const output = JSON.stringify(outputs[i]!)
            for (const id of wave[i]![1]) {
              pending.push({ id, output })
              if (pending.length === COMMIT_BATCH) flush()
            }
          }
          flush()
        }
      }
    } finally {
      insert.finalize()
    }

    const seconds = Math.round((performance.now() - started) / 1000)
    console.info(`${spec.label} : ${missing.length}/${missing.length} qualifiées en ${seconds}s`)
    return missing.length
  } finally {
    db.close()
  }
}
