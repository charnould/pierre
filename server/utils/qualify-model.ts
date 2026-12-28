import { Database } from 'bun:sqlite'
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'

import { activityTimestamp } from '../../shared/activities'
import { FIELDS as CARL_FIELDS, type Mention } from './carl'
import { openDatastore } from './datastore-db'
import { FIELDS as MARIO_FIELDS, type MarioResult } from './mario'
import { migrateDatastore } from './migrations'
import { datastorePaths, modelDir } from './paths'
import { recordTelemetry } from './telemetry'

const BATCH = 100
const SAFE_KEY_RE = /^[a-z][a-z0-9_]*$/

export type QualificationModel = 'carl' | 'mario'

export type QualifiedTableSpec = {
  readonly model: QualificationModel
  readonly idCol: string
  readonly knownOrder: readonly string[]
}

/** Source unique de correspondance table Core Data HLM <-> modèle de qualification (CARL / MARIO). */
export const QUALIFIED_TABLES: Readonly<Record<string, QualifiedTableSpec>> = {
  reclamations: {
    model: 'carl',
    idCol: 'id_reclamation',
    knownOrder: CARL_FIELDS
  },
  prestations_travaux: {
    model: 'mario',
    idCol: 'id_prestation',
    knownOrder: MARIO_FIELDS
  }
}

export class QualificationError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'QualificationError'
  }
}

type ClassifyFn<T extends Record<string, unknown>> = (text: string) => Promise<T>
type MissingRow = { id: string; text: string | null }
type FreshRow = { id: string; output: string }

type QualificationSpec<T extends Record<string, unknown>> = {
  model: QualificationModel
  label: string
  table: 'reclamations' | 'prestations_travaux'
  idColumn: 'id_reclamation' | 'id_prestation'
  textColumn: 'message_initial' | 'libelle_prestation'
  requireTextColumn: boolean
  loadBatchClassifier: () => Promise<(texts: readonly string[]) => Promise<T[]>>
}

const CARL_SPEC: QualificationSpec<Mention> = {
  model: 'carl',
  label: 'CARL réclamations',
  table: 'reclamations',
  idColumn: 'id_reclamation',
  textColumn: 'message_initial',
  requireTextColumn: true,
  loadBatchClassifier: async () => (await import('./carl-session')).classifyBatch
}

const MARIO_SPEC: QualificationSpec<MarioResult> = {
  model: 'mario',
  label: 'MARIO prestations travaux',
  table: 'prestations_travaux',
  idColumn: 'id_prestation',
  textColumn: 'libelle_prestation',
  requireTextColumn: false,
  loadBatchClassifier: async () => (await import('./mario-session')).classifyBatch
}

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

export function installedModelVersion(model: QualificationModel): string {
  const file = join(modelDir(model), 'version')
  if (!existsSync(file)) return `${model}-local`
  return readFileSync(file, 'utf8').trim() || `${model}-local`
}

/**
 * O(1) schema discovery for cached model qualification outputs (1 PK seek on `(model, item_id)`).
 * Orders known keys first and appends any newly introduced keys alphabetically.
 */
export function qualificationOutputKeys(
  db: Database,
  model: QualificationModel,
  options: {
    schema?: 'canonical'
    knownOrder?: readonly string[]
    fallback?: readonly string[]
  } = {}
): string[] {
  const prefix = options.schema ? `${options.schema}.` : ''
  const row = db
    .query<{ output: string }, [string]>(
      `SELECT output FROM ${prefix}model_qualifications WHERE model = ? LIMIT 1`
    )
    .get(model)
  if (!row?.output) return options.fallback ? [...options.fallback] : []

  let parsed: unknown
  try {
    parsed = JSON.parse(row.output)
  } catch {
    return options.fallback ? [...options.fallback] : []
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    return options.fallback ? [...options.fallback] : []
  }

  const keys = Object.keys(parsed as Record<string, unknown>).filter((key) => SAFE_KEY_RE.test(key))
  if (keys.length === 0) return options.fallback ? [...options.fallback] : []

  const known = options.knownOrder ?? []
  const keySet = new Set(keys)
  const ordered = known.filter((key) => keySet.has(key))
  const knownSet = new Set(ordered)
  const extras = keys.filter((key) => !knownSet.has(key)).toSorted()
  return [...ordered, ...extras]
}

/**
 * Parses one JSON qualification object once, dropping empty strings, empty arrays,
 * and optional sentinel values (e.g. `'sans_objet'` for CARL).
 */
export function parseQualificationOutput(
  raw: unknown,
  omitValues?: ReadonlySet<string>
): Record<string, unknown> {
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
      if (!trimmed || omitValues?.has(trimmed)) continue
      out[key] = trimmed
      continue
    }
    if (Array.isArray(value)) {
      const items = value
        .filter((entry): entry is string => typeof entry === 'string')
        .map((entry) => entry.trim())
        .filter((entry) => entry.length > 0 && !omitValues?.has(entry))
      if (items.length > 0) out[key] = items
      continue
    }
    if (typeof value === 'number' || typeof value === 'boolean') {
      out[key] = value
    }
  }
  return out
}

/** Single-query fingerprint per model (`version:count|...`) for profile cache invalidation. */
export function qualificationFingerprints(db: Database): Map<string, string> {
  const result = new Map<string, string>()
  if (!tableExists(db, 'model_qualifications')) return result
  const rows = db
    .query<{ model: string; model_version: string; n: number }, []>(
      `SELECT model, model_version, COUNT(*) AS n
       FROM model_qualifications
       GROUP BY model, model_version
       ORDER BY model, model_version`
    )
    .all()
  for (const row of rows) {
    const part = `${row.model_version}:${row.n}`
    const prev = result.get(row.model)
    result.set(row.model, prev ? `${prev}|${part}` : part)
  }
  return result
}

/**
 * Delta-only model qualification: reads rows absent from `model_qualifications` or
 * qualified with a different `model_version`, classifies in batches, and stores the
 * raw JSON output without rewriting the canonical Core Data table.
 */
async function qualifyModelRows<T extends Record<string, unknown>>(
  spec: QualificationSpec<T>,
  classifyText?: ClassifyFn<T>,
  versionOverride?: string
): Promise<number> {
  await migrateDatastore(datastorePaths().database)
  const db = openDatastore()
  try {
    if (!tableExists(db, spec.table)) return 0
    const cols = tableColumns(db, spec.table)
    if (!cols.has(spec.idColumn)) {
      throw new QualificationError(`La colonne ${spec.idColumn} est absente.`)
    }
    if (!cols.has(spec.textColumn)) {
      if (spec.requireTextColumn) {
        throw new QualificationError(`La colonne ${spec.textColumn} est absente.`)
      }
      return 0
    }

    const version = versionOverride ?? installedModelVersion(spec.model)
    const total =
      db.query<{ n: number }, []>(`SELECT COUNT(*) AS n FROM "${spec.table}"`).get()?.n ?? 0
    const missing = db
      .query<MissingRow, [string, string]>(
        `SELECT t."${spec.idColumn}" AS id, t."${spec.textColumn}" AS text
         FROM "${spec.table}" t
         LEFT JOIN model_qualifications q
           ON q.model = ?
          AND q.item_id = t."${spec.idColumn}"
          AND q.model_version = ?
         WHERE q.item_id IS NULL
           AND t."${spec.idColumn}" IS NOT NULL
           AND TRIM(t."${spec.idColumn}") != ''`
      )
      .all(spec.model, version)

    if (missing.length === 0) {
      console.info(`${spec.label} : ${total}/${total} déjà qualifiées (${version})`)
      return 0
    }

    console.info(`${spec.label} : ${total} au total, ${missing.length} à qualifier (${version})`)
    const classifyBatch = classifyText ? null : await spec.loadBatchClassifier()
    const insert = db.prepare(
      `INSERT OR REPLACE INTO model_qualifications (model, item_id, model_version, output, date_heure)
       VALUES (?, ?, ?, ?, ?)`
    )
    const commit = db.transaction((batch: readonly FreshRow[]) => {
      const now = activityTimestamp()
      for (const item of batch) {
        insert.run(spec.model, item.id, version, item.output, now)
      }
      recordTelemetry(spec.model === 'carl' ? 'modele.carl' : 'modele.mario', db, batch.length)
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
            if (pending.length === BATCH) flush()
          }
        }
        flush()
      } else {
        for (let offset = 0; offset < uniqueEntries.length; offset += BATCH) {
          const chunk = uniqueEntries.slice(offset, offset + BATCH)
          const outputs = await classifyBatch!(chunk.map(([text]) => text))
          for (let i = 0; i < chunk.length; i += 1) {
            const output = JSON.stringify(outputs[i]!)
            for (const id of chunk[i]![1]) {
              pending.push({ id, output })
              if (pending.length === BATCH) flush()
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

export function qualifyMissingReclamations(
  classifyText?: ClassifyFn<Mention>,
  versionOverride?: string
): Promise<number> {
  return qualifyModelRows(CARL_SPEC, classifyText, versionOverride)
}

export function qualifyMissingPrestationsTravaux(
  classifyText?: ClassifyFn<MarioResult>,
  versionOverride?: string
): Promise<number> {
  return qualifyModelRows(MARIO_SPEC, classifyText, versionOverride)
}
