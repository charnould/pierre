import { Database } from 'bun:sqlite'

import { activityTimestamp, isCivilDate } from '../../../shared/activities'
import {
  CORE_DATA_CONTRACT,
  coreDataContractForTable,
  type DatastoreTable
} from '../../../shared/core-data'
import { DOCUMENTS_METADATA_COLUMNS } from '../../../shared/documents'
import { ACTIVITES_PUBLIC_COLUMNS } from '../../../shared/pii'
import { parseRelocationConfig, RELOCATION_DATE_COLUMNS } from '../../../shared/relocation'
import { type ActiviteDbRow, appendStatusHistory, parseDetails } from '../activities/rows'
import { normalizeEmail, normalizeTelephone } from '../contacts'
import { openDatastore, readDatastore } from '../datastore-db'
import { readOttoCoreMeta } from '../knowledge/knowledge-sources'
import {
  buildQualificationValueFilter,
  hasQualifications,
  isQualifiedTable,
  QUALIFIED_TABLES
} from '../qualify-model'

export const OTTO_MAX_PAGE_LIMIT = 5000
export const OTTO_DEFAULT_PAGE_LIMIT = 1000

const CONTACT_STATUS_COLUMNS = [
  'emails_hard_bounce',
  'emails_soft_bounce',
  'emails_invalides',
  'telephones_rcs',
  'telephones_sms',
  'telephones_non_mobiles'
] as const

const ACTIVITES_FILTER_COLUMNS = new Set([
  'module',
  'type',
  'canal',
  'statut',
  'id_dossier',
  'id_bail',
  'id_lot',
  'id_client',
  'id_reclamation'
])

const DOCUMENTS_FILTER_COLUMNS = new Set([
  'module',
  'type',
  'id_dossier',
  'id_bail',
  'id_lot',
  'id_client',
  'id_reclamation',
  'id_activite'
])

export type OttoPublicTable = DatastoreTable | 'activites' | 'documents'

const CORE_TABLE_SET = new Set<string>(CORE_DATA_CONTRACT.map((c) => c.table))

export function isOttoPublicTable(name: string): name is OttoPublicTable {
  return name === 'activites' || name === 'documents' || CORE_TABLE_SET.has(name)
}

export class OttoQueryError extends Error {
  readonly status: 400 | 404
  readonly code: string

  constructor(status: 400 | 404, code: string, message: string) {
    super(message)
    this.status = status
    this.code = code
    this.name = 'OttoQueryError'
  }
}

type OttoTableManifestEntry = {
  name: OttoPublicTable
  primaryKey: string
  rows: number
  updatedAt: string | null
}

export type OttoManifest = {
  syncedAt: string
  erpDateRef: string | null
  tables: OttoTableManifestEntry[]
}

export type OttoTablePage = {
  table: OttoPublicTable
  primaryKey: string
  columns: string[]
  rows: Record<string, unknown>[]
  syncedAt: string
  nextAfter: string | null
}

function quote(identifier: string): string {
  return `"${identifier.replaceAll('"', '""')}"`
}

function normalizeIsoSecond(raw: string | null | undefined): string | null {
  if (!raw) return null
  const date = new Date(raw)
  return Number.isNaN(date.getTime()) ? null : activityTimestamp(date)
}

const ISO_DATETIME_RE = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:Z|[+-]\d{2}:\d{2})$/

function isValidDateString(value: string): boolean {
  return isCivilDate(value)
}

function parseSinceIso(raw: string): string {
  const trimmed = raw.trim()
  if (/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) {
    if (!isValidDateString(trimmed)) {
      throw new OttoQueryError(400, 'invalid_query', `Date invalide dans since : ${trimmed}.`)
    }
    return `${trimmed}T00:00:00Z`
  }
  if (!ISO_DATETIME_RE.test(trimmed)) {
    throw new OttoQueryError(
      400,
      'invalid_query',
      `Paramètre since invalide : ${trimmed} (attendu YYYY-MM-DD ou ISO-8601 avec fuseau).`
    )
  }
  const datePart = trimmed.slice(0, 10)
  if (!isValidDateString(datePart)) {
    throw new OttoQueryError(400, 'invalid_query', `Date invalide dans since : ${trimmed}.`)
  }
  const date = new Date(trimmed)
  if (Number.isNaN(date.getTime())) {
    throw new OttoQueryError(400, 'invalid_query', `Horodatage invalide dans since : ${trimmed}.`)
  }
  return activityTimestamp(date)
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

function tableColumns(db: Database, name: string): string[] {
  return db
    .query<{ name: string }, []>(`PRAGMA table_info(${quote(name)})`)
    .all()
    .map((row) => row.name)
}

function primaryKeyForTable(table: OttoPublicTable): string {
  if (table === 'activites') return 'id_activite'
  if (table === 'documents') return 'id_document'
  return coreDataContractForTable(table)!.primaryKey
}

function readSourceUpdatedAtMap(db: Database): Map<string, string> {
  const map = new Map<string, string>()
  if (!tableExists(db, 'knowledge_records')) return map
  const rows = db
    .query<{ name: string | null; updated_at: string | null }, []>(
      `SELECT lower(json_extract(payload, '$.original_name')) AS name, MAX(updated_at) AS updated_at
       FROM knowledge_records
       WHERE kind = 'source'
       GROUP BY lower(json_extract(payload, '$.original_name'))`
    )
    .all()
  for (const row of rows) {
    const normalized = normalizeIsoSecond(row.updated_at)
    if (row.name && normalized) map.set(row.name, normalized)
  }
  return map
}

function readPierreRelocationCols(db: Database): string[] {
  if (!tableExists(db, 'settings')) return []
  const row = db
    .query<{ value: Uint8Array }, []>("SELECT value FROM settings WHERE key = 'relocation' LIMIT 1")
    .get()
  if (!row?.value) return []
  try {
    const parsed = parseRelocationConfig(JSON.parse(new TextDecoder().decode(row.value)))
    return RELOCATION_DATE_COLUMNS.filter((col) => parsed.dateSources[col] === 'pierre')
  } catch {
    return []
  }
}

function latestTimestamp(...values: Array<string | null | undefined>): string | null {
  let max: string | null = null
  for (const val of values) {
    if (val && (max === null || val > max)) max = val
  }
  return max
}

function readErpDateRef(): string | null {
  const meta = readOttoCoreMeta()
  if (!meta) return null
  const dates = Object.values(meta.extractions).toSorted()
  return dates.at(-1) ?? null
}

export function getOttoManifest(): OttoManifest {
  const { db } = readDatastore()
  const syncedAt = activityTimestamp()
  const sourceUpdatedAt = readSourceUpdatedAtMap(db)
  const pierreCols = readPierreRelocationCols(db)
  const tables: OttoTableManifestEntry[] = []

  for (const contract of CORE_DATA_CONTRACT) {
    if (!tableExists(db, contract.table)) continue
    const rows =
      db.query<{ n: number }, []>(`SELECT COUNT(*) AS n FROM ${quote(contract.table)}`).get()?.n ??
      0
    let updatedAt: string | null = sourceUpdatedAt.get(contract.filename.toLowerCase()) ?? null
    const qualSpec = isQualifiedTable(contract.table) ? QUALIFIED_TABLES[contract.table] : undefined
    if (qualSpec && tableExists(db, 'model_qualifications')) {
      const qualMax =
        db
          .query<{ m: string | null }, [string]>(
            'SELECT MAX(date_heure) AS m FROM model_qualifications WHERE table_name = ?'
          )
          .get(qualSpec.table)?.m ?? null
      updatedAt = latestTimestamp(updatedAt, qualMax)
    }
    if (contract.table === 'baux') {
      const contactsMax = tableExists(db, 'contacts')
        ? (db.query<{ m: string | null }, []>('SELECT MAX(checked_at) AS m FROM contacts').get()
            ?.m ?? null)
        : null
      const relocMax =
        pierreCols.length > 0 && tableExists(db, 'activites')
          ? (db
              .query<{ m: string | null }, []>(
                "SELECT MAX(modifie_le) AS m FROM activites WHERE module = 'relocation' AND type = 'changement'"
              )
              .get()?.m ?? null)
          : null
      updatedAt = latestTimestamp(updatedAt, contactsMax, relocMax)
    }
    tables.push({
      name: contract.table,
      primaryKey: contract.primaryKey,
      rows,
      updatedAt
    })
  }

  if (tableExists(db, 'activites')) {
    const agg = db
      .query<{ n: number; m: string | null }, []>(
        'SELECT COUNT(*) AS n, MAX(modifie_le) AS m FROM activites'
      )
      .get()
    tables.push({
      name: 'activites',
      primaryKey: 'id_activite',
      rows: agg?.n ?? 0,
      updatedAt: agg?.m ?? null
    })
  }

  if (tableExists(db, 'documents')) {
    const agg = db
      .query<{ n: number; m: string | null }, []>(
        "SELECT COUNT(*) AS n, MAX(modifie_le) AS m FROM documents WHERE statut = 'valide'"
      )
      .get()
    tables.push({
      name: 'documents',
      primaryKey: 'id_document',
      rows: agg?.n ?? 0,
      updatedAt: agg?.m ?? null
    })
  }

  return {
    syncedAt,
    erpDateRef: readErpDateRef(),
    tables
  }
}

function splitLines(value: unknown): string[] {
  if (typeof value !== 'string' || !value.trim()) return []
  return value
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean)
}

function enrichBauxRows(
  db: Database,
  rows: Record<string, unknown>[],
  baseColumns: string[],
  pierreCols: readonly string[]
): { columns: string[]; rows: Record<string, unknown>[] } {
  const columns = [...baseColumns]
  for (const col of pierreCols) {
    if (!columns.includes(col)) columns.push(col)
  }
  for (const col of CONTACT_STATUS_COLUMNS) {
    if (!columns.includes(col)) columns.push(col)
  }
  if (rows.length === 0) return { columns, rows }

  const bailIds = rows
    .map((row) => row['id_bail'])
    .filter((id): id is string => typeof id === 'string' && id.length > 0)

  // 1) Dates Relocation possédées par PIERRE
  if (pierreCols.length > 0 && bailIds.length > 0 && tableExists(db, 'activites')) {
    const colPlaceholders = pierreCols.map(() => '?').join(', ')
    const changes: Array<{
      id_bail: string
      objet: string
      details: string | null
    }> = []
    for (let offset = 0; offset < bailIds.length; offset += 400) {
      const chunk = bailIds.slice(offset, offset + 400)
      const idPlaceholders = chunk.map(() => '?').join(', ')
      changes.push(
        ...db
          .query<{ id_bail: string; objet: string; details: string | null }, string[]>(
            `SELECT id_bail, objet, details
             FROM activites
             WHERE module = 'relocation'
               AND type = 'changement'
               AND id_bail IN (${idPlaceholders})
               AND objet IN (${colPlaceholders})
             ORDER BY date_heure ASC, id_activite ASC`
          )
          .all(...chunk, ...pierreCols)
      )
    }

    const overrides = new Map<string, Record<string, unknown>>()
    for (const change of changes) {
      if (!change.details) continue
      try {
        const parsed = JSON.parse(change.details) as { apres?: unknown }
        if ('apres' in parsed) {
          let entry = overrides.get(change.id_bail)
          if (!entry) {
            entry = {}
            overrides.set(change.id_bail, entry)
          }
          entry[change.objet] = parsed.apres ?? null
        }
      } catch {
        // ignore malformed details
      }
    }

    for (const row of rows) {
      const bailId = typeof row['id_bail'] === 'string' ? row['id_bail'] : null
      for (const col of pierreCols) {
        if (!(col in row)) row[col] = null
      }
      if (!bailId) continue
      const entry = overrides.get(bailId)
      if (entry) {
        for (const [col, val] of Object.entries(entry)) {
          row[col] = val
        }
      }
    }
  }

  // 2) Statuts contacts (emails & téléphones) — filtre email par '@' pour ne jamais classer les fixes en invalides
  const normalizedAddresses = new Set<string>()
  const parsedPerRow = rows.map((row) => {
    const emails = splitLines(row['emails_titulaires']).map((raw) => ({
      raw,
      norm: normalizeEmail(raw)
    }))
    const phones = splitLines(row['telephones_titulaires']).map((raw) => ({
      raw,
      norm: normalizeTelephone(raw)
    }))
    for (const e of emails) {
      if (e.norm.value) normalizedAddresses.add(e.norm.value)
    }
    for (const p of phones) {
      if (p.norm.value) normalizedAddresses.add(p.norm.value)
    }
    return { emails, phones }
  })

  const statusByAddress = new Map<string, string>()
  if (normalizedAddresses.size > 0 && tableExists(db, 'contacts')) {
    const allAddresses = [...normalizedAddresses]
    for (let offset = 0; offset < allAddresses.length; offset += 500) {
      const chunk = allAddresses.slice(offset, offset + 500)
      const placeholders = chunk.map(() => '?').join(', ')
      const found = db
        .query<{ address: string; status: string }, string[]>(
          `SELECT address, status FROM contacts WHERE address IN (${placeholders})`
        )
        .all(...chunk)
      for (const item of found) {
        statusByAddress.set(item.address, item.status)
      }
    }
  }

  function joinUnique(values: string[]): string | null {
    return values.length > 0 ? [...new Set(values)].join('\n') : null
  }

  for (let i = 0; i < rows.length; i += 1) {
    const row = rows[i]!
    const { emails, phones } = parsedPerRow[i]!
    const hardBounce: string[] = []
    const softBounce: string[] = []
    const invalidEmails: string[] = []
    const rcsPhones: string[] = []
    const smsPhones: string[] = []
    const nonMobilePhones: string[] = []

    for (const { raw, norm } of emails) {
      const status = norm.value.includes('@') ? statusByAddress.get(norm.value) : undefined
      if (status === 'hard_bounce') hardBounce.push(norm.value)
      else if (status === 'soft_bounce') softBounce.push(norm.value)
      else if (status === 'invalid' || norm.status === 'invalid') {
        invalidEmails.push(norm.value || raw)
      }
    }

    for (const { raw, norm } of phones) {
      const status =
        norm.value && !norm.value.includes('@') ? statusByAddress.get(norm.value) : undefined
      const effective = status ?? (norm.status === 'invalid' ? 'invalid' : undefined)
      if (effective === 'rcs_compatible') rcsPhones.push(norm.value)
      else if (effective === 'sms_compatible') smsPhones.push(norm.value)
      else if (effective === 'invalid') nonMobilePhones.push(norm.value || raw)
    }

    row['emails_hard_bounce'] = joinUnique(hardBounce)
    row['emails_soft_bounce'] = joinUnique(softBounce)
    row['emails_invalides'] = joinUnique(invalidEmails)
    row['telephones_rcs'] = joinUnique(rcsPhones)
    row['telephones_sms'] = joinUnique(smsPhones)
    row['telephones_non_mobiles'] = joinUnique(nonMobilePhones)
  }

  return { columns, rows }
}

function findChangedBailIdsSince(
  db: Database,
  since: string,
  pierreCols: readonly string[]
): Set<string> {
  const changed = new Set<string>()
  if (pierreCols.length > 0 && tableExists(db, 'activites')) {
    const colPlaceholders = pierreCols.map(() => '?').join(', ')
    const relocRows = db
      .query<{ id_bail: string }, string[]>(
        `SELECT DISTINCT id_bail
         FROM activites
         WHERE module = 'relocation'
           AND type = 'changement'
           AND id_bail IS NOT NULL
           AND objet IN (${colPlaceholders})
           AND modifie_le >= ?`
      )
      .all(...pierreCols, since)
    for (const row of relocRows) changed.add(row.id_bail)
  }

  if (tableExists(db, 'contacts')) {
    const contactRows = db
      .query<{ address: string }, [string]>('SELECT address FROM contacts WHERE checked_at >= ?')
      .all(since)
    if (contactRows.length > 0) {
      const changedAddresses = new Set(contactRows.map((row) => row.address))
      const cols = new Set(tableColumns(db, 'baux'))
      const hasEmails = cols.has('emails_titulaires')
      const hasPhones = cols.has('telephones_titulaires')
      if (hasEmails || hasPhones) {
        const selectParts = [
          'id_bail',
          hasEmails ? 'emails_titulaires' : 'NULL AS emails_titulaires',
          hasPhones ? 'telephones_titulaires' : 'NULL AS telephones_titulaires'
        ].join(', ')
        const baux = db
          .query<
            {
              id_bail: string
              emails_titulaires: string | null
              telephones_titulaires: string | null
            },
            []
          >(`SELECT ${selectParts} FROM baux`)
          .all()
        for (const bail of baux) {
          let hit = false
          for (const raw of splitLines(bail.emails_titulaires)) {
            if (changedAddresses.has(normalizeEmail(raw).value)) {
              hit = true
              break
            }
          }
          if (!hit) {
            for (const raw of splitLines(bail.telephones_titulaires)) {
              if (changedAddresses.has(normalizeTelephone(raw).value)) {
                hit = true
                break
              }
            }
          }
          if (hit) changed.add(bail.id_bail)
        }
      }
    }
  }

  return changed
}

export type QueryOttoTableInput = {
  table: OttoPublicTable
  since?: string
  after?: string
  limit?: number | null
  filters?: Record<string, string>
}

export function queryOttoTable(input: QueryOttoTableInput): OttoTablePage {
  const { db } = readDatastore()
  const syncedAt = activityTimestamp()
  const pk = primaryKeyForTable(input.table)
  const since = input.since ? parseSinceIso(input.since) : undefined
  const limit = input.limit === null ? null : (input.limit ?? OTTO_DEFAULT_PAGE_LIMIT)

  if (!tableExists(db, input.table)) {
    throw new OttoQueryError(404, 'table_not_found', `La table ${input.table} n’est pas importée.`)
  }

  const filters = input.filters ?? {}

  // 1) activites
  if (input.table === 'activites') {
    const columns = [...ACTIVITES_PUBLIC_COLUMNS]
    const where: string[] = []
    const params: Array<string | number> = []

    if (since) {
      where.push('"modifie_le" >= ?')
      params.push(since)
    }
    if (input.after !== undefined) {
      const afterNum = Number(input.after)
      if (!Number.isInteger(afterNum) || afterNum < 0) {
        throw new OttoQueryError(
          400,
          'invalid_query',
          'Paramètre after entier attendu pour activites.'
        )
      }
      where.push('"id_activite" > ?')
      params.push(afterNum)
    }
    for (const [key, value] of Object.entries(filters)) {
      if (!ACTIVITES_FILTER_COLUMNS.has(key)) {
        throw new OttoQueryError(
          400,
          'invalid_query',
          `Filtre non autorisé sur activites : ${key}.`
        )
      }
      where.push(`${quote(key)} = ?`)
      params.push(value)
    }

    const whereClause = where.length > 0 ? `WHERE ${where.join(' AND ')}` : ''
    const limitClause = limit !== null ? `LIMIT ${limit + 1}` : ''
    const rows = db
      .query<Record<string, unknown>, Array<string | number>>(
        `SELECT ${columns.map(quote).join(', ')}
         FROM "activites"
         ${whereClause}
         ORDER BY "id_activite" ASC
         ${limitClause}`
      )
      .all(...params)

    const hasMore = limit !== null && rows.length > limit
    const pageRows = hasMore ? rows.slice(0, limit) : rows
    const nextAfter = hasMore ? String(pageRows[pageRows.length - 1]![pk]) : null
    return {
      table: 'activites',
      primaryKey: pk,
      columns,
      rows: pageRows,
      syncedAt,
      nextAfter
    }
  }

  // 2) documents (statut = 'valide' uniquement, zéro BLOB)
  if (input.table === 'documents') {
    const columns = [...DOCUMENTS_METADATA_COLUMNS]
    const where: string[] = [`"statut" = 'valide'`]
    const params: Array<string | number> = []

    if (since) {
      where.push('"modifie_le" >= ?')
      params.push(since)
    }
    if (input.after !== undefined) {
      where.push('"id_document" > ?')
      params.push(input.after)
    }
    for (const [key, value] of Object.entries(filters)) {
      if (!DOCUMENTS_FILTER_COLUMNS.has(key)) {
        throw new OttoQueryError(
          400,
          'invalid_query',
          `Filtre non autorisé sur documents : ${key}.`
        )
      }
      if (key === 'id_activite') {
        const parsed = Number(value)
        if (!Number.isInteger(parsed)) {
          throw new OttoQueryError(400, 'invalid_query', 'id_activite doit être un entier.')
        }
        where.push('"id_activite" = ?')
        params.push(parsed)
      } else {
        where.push(`${quote(key)} = ?`)
        params.push(value)
      }
    }

    const limitClause = limit !== null ? `LIMIT ${limit + 1}` : ''
    const rows = db
      .query<Record<string, unknown>, Array<string | number>>(
        `SELECT ${columns.map(quote).join(', ')}
         FROM "documents"
         WHERE ${where.join(' AND ')}
         ORDER BY "id_document" ASC
         ${limitClause}`
      )
      .all(...params)

    const hasMore = limit !== null && rows.length > limit
    const pageRows = hasMore ? rows.slice(0, limit) : rows
    const nextAfter = hasMore ? String(pageRows[pageRows.length - 1]![pk]) : null
    return {
      table: 'documents',
      primaryKey: pk,
      columns,
      rows: pageRows,
      syncedAt,
      nextAfter
    }
  }

  // 3) Tables Core Data HLM (avec enrichissements baux / CARL)
  const contract = coreDataContractForTable(input.table)!
  const baseCols = tableColumns(db, input.table)
  const baseColSet = new Set(baseCols)
  const sourceUpdatedAt = readSourceUpdatedAtMap(db)
  const fileUpdatedAt = sourceUpdatedAt.get(contract.filename.toLowerCase()) ?? null
  const fileChangedSince = !since || (fileUpdatedAt !== null && fileUpdatedAt >= since)

  const qualSpec = isQualifiedTable(input.table) ? QUALIFIED_TABLES[input.table] : undefined
  if (qualSpec && tableExists(db, 'model_qualifications')) {
    const qualKeys: string[] = hasQualifications(db, qualSpec.table) ? [...qualSpec.fields] : []
    const qualSet = new Set<string>([...qualKeys, 'model_version'])
    const keptBase = baseCols.filter((col) => !qualSet.has(col))
    const columns = [...keptBase, ...qualKeys, 'model_version']
    const allowedFilterCols = new Set(keptBase)

    const where: string[] = []
    const params: Array<string | number> = [qualSpec.table]

    if (since && !fileChangedSince) {
      where.push('q."date_heure" >= ?')
      params.push(since)
    }
    if (input.after !== undefined) {
      where.push(`t.${quote(pk)} > ?`)
      params.push(input.after)
    }
    for (const [key, value] of Object.entries(filters)) {
      if (allowedFilterCols.has(key)) {
        where.push(`t.${quote(key)} = ?`)
        params.push(value)
      } else if (qualKeys.includes(key)) {
        const clause = buildQualificationValueFilter(key, `json_extract(q.output, '$.${key}')`, [
          value
        ])
        where.push(clause.sql)
        params.push(...clause.params)
      } else if (key === 'model_version') {
        where.push('q."model_version" = ?')
        params.push(value)
      } else {
        throw new OttoQueryError(
          400,
          'invalid_query',
          `Filtre non autorisé sur ${input.table} : ${key}.`
        )
      }
    }

    const selectExprs = [
      ...keptBase.map((col) => `t.${quote(col)} AS ${quote(col)}`),
      ...qualKeys.map((key) => `json_extract(q.output, '$.${key}') AS ${quote(key)}`),
      'q."model_version" AS "model_version"'
    ].join(', ')
    const whereClause = where.length > 0 ? `WHERE ${where.join(' AND ')}` : ''
    const limitClause = limit !== null ? `LIMIT ${limit + 1}` : ''

    const rows = db
      .query<Record<string, unknown>, Array<string | number>>(
        `SELECT ${selectExprs}
         FROM ${quote(input.table)} t
         LEFT JOIN "model_qualifications" q
           ON q."table_name" = ? AND q."item_id" = t.${quote(pk)}
         ${whereClause}
         ORDER BY t.${quote(pk)} ASC
         ${limitClause}`
      )
      .all(...params)

    const hasMore = limit !== null && rows.length > limit
    const pageRows = hasMore ? rows.slice(0, limit) : rows
    const nextAfter = hasMore ? String(pageRows[pageRows.length - 1]![pk]) : null
    return {
      table: input.table,
      primaryKey: pk,
      columns,
      rows: pageRows,
      syncedAt,
      nextAfter
    }
  }

  // baux (enrichi Relocation PIERRE + contacts)
  if (input.table === 'baux') {
    const pierreCols = readPierreRelocationCols(db)
    for (const key of Object.keys(filters)) {
      if (!baseColSet.has(key)) {
        throw new OttoQueryError(400, 'invalid_query', `Filtre non autorisé sur baux : ${key}.`)
      }
    }

    const where: string[] = []
    const params: Array<string | number> = []

    if (since && !fileChangedSince) {
      const changedIds = findChangedBailIdsSince(db, since, pierreCols)
      if (changedIds.size === 0) {
        const empty = enrichBauxRows(db, [], baseCols, pierreCols)
        return {
          table: 'baux',
          primaryKey: pk,
          columns: empty.columns,
          rows: [],
          syncedAt,
          nextAfter: null
        }
      }
      const sortedIds = [...changedIds].toSorted()
      const filteredIds =
        input.after !== undefined ? sortedIds.filter((id) => id > input.after!) : sortedIds
      if (filteredIds.length === 0) {
        const empty = enrichBauxRows(db, [], baseCols, pierreCols)
        return {
          table: 'baux',
          primaryKey: pk,
          columns: empty.columns,
          rows: [],
          syncedAt,
          nextAfter: null
        }
      }
      where.push(`${quote(pk)} IN (SELECT value FROM json_each(?))`)
      params.push(JSON.stringify(filteredIds))
    } else if (input.after !== undefined) {
      where.push(`${quote(pk)} > ?`)
      params.push(input.after)
    }

    for (const [key, value] of Object.entries(filters)) {
      where.push(`${quote(key)} = ?`)
      params.push(value)
    }

    const whereClause = where.length > 0 ? `WHERE ${where.join(' AND ')}` : ''
    const limitClause = limit !== null ? `LIMIT ${limit + 1}` : ''
    const rawRows = db
      .query<Record<string, unknown>, Array<string | number>>(
        `SELECT ${baseCols.map(quote).join(', ')}
         FROM "baux"
         ${whereClause}
         ORDER BY ${quote(pk)} ASC
         ${limitClause}`
      )
      .all(...params)

    const hasMore = limit !== null && rawRows.length > limit
    const pageRaw = hasMore ? rawRows.slice(0, limit) : rawRows
    const enriched = enrichBauxRows(db, pageRaw, baseCols, pierreCols)
    const nextAfter = hasMore ? String(enriched.rows[enriched.rows.length - 1]![pk]) : null
    return {
      table: 'baux',
      primaryKey: pk,
      columns: enriched.columns,
      rows: enriched.rows,
      syncedAt,
      nextAfter
    }
  }

  // Autres tables Core Data pures (patrimoine, communes, ecritures_locataires, candidatures)
  for (const key of Object.keys(filters)) {
    if (!baseColSet.has(key)) {
      throw new OttoQueryError(
        400,
        'invalid_query',
        `Filtre non autorisé sur ${input.table} : ${key}.`
      )
    }
  }

  if (since && !fileChangedSince) {
    return {
      table: input.table,
      primaryKey: pk,
      columns: baseCols,
      rows: [],
      syncedAt,
      nextAfter: null
    }
  }

  const where: string[] = []
  const params: Array<string | number> = []
  if (input.after !== undefined) {
    where.push(`${quote(pk)} > ?`)
    params.push(input.after)
  }
  for (const [key, value] of Object.entries(filters)) {
    where.push(`${quote(key)} = ?`)
    params.push(value)
  }

  const whereClause = where.length > 0 ? `WHERE ${where.join(' AND ')}` : ''
  const limitClause = limit !== null ? `LIMIT ${limit + 1}` : ''
  const rows = db
    .query<Record<string, unknown>, Array<string | number>>(
      `SELECT ${baseCols.map(quote).join(', ')}
       FROM ${quote(input.table)}
       ${whereClause}
       ORDER BY ${quote(pk)} ASC
       ${limitClause}`
    )
    .all(...params)

  const hasMore = limit !== null && rows.length > limit
  const pageRows = hasMore ? rows.slice(0, limit) : rows
  const nextAfter = hasMore ? String(pageRows[pageRows.length - 1]![pk]) : null
  return {
    table: input.table,
    primaryKey: pk,
    columns: baseCols,
    rows: pageRows,
    syncedAt,
    nextAfter
  }
}

export function getOttoRowById(table: OttoPublicTable, id: string): Record<string, unknown> | null {
  const { db } = readDatastore()
  if (!tableExists(db, table)) {
    throw new OttoQueryError(404, 'table_not_found', `La table ${table} n’est pas importée.`)
  }
  const pk = primaryKeyForTable(table)

  if (table === 'activites') {
    const idNum = Number(id)
    if (!Number.isInteger(idNum) || idNum <= 0) {
      throw new OttoQueryError(400, 'invalid_id', 'Identifiant d’activité entier attendu.')
    }
    const columns = [...ACTIVITES_PUBLIC_COLUMNS]
    return (
      db
        .query<Record<string, unknown>, [number]>(
          `SELECT ${columns.map(quote).join(', ')} FROM "activites" WHERE "id_activite" = ? LIMIT 1`
        )
        .get(idNum) ?? null
    )
  }

  if (table === 'documents') {
    const columns = [...DOCUMENTS_METADATA_COLUMNS]
    return (
      db
        .query<Record<string, unknown>, [string]>(
          `SELECT ${columns.map(quote).join(', ')}
           FROM "documents"
           WHERE "id_document" = ? AND "statut" = 'valide'
           LIMIT 1`
        )
        .get(id) ?? null
    )
  }

  const baseCols = tableColumns(db, table)
  const qualSpec = isQualifiedTable(table) ? QUALIFIED_TABLES[table] : undefined
  if (qualSpec && tableExists(db, 'model_qualifications')) {
    const qualKeys: string[] = hasQualifications(db, qualSpec.table) ? [...qualSpec.fields] : []
    const qualSet = new Set<string>([...qualKeys, 'model_version'])
    const keptBase = baseCols.filter((col) => !qualSet.has(col))
    const selectExprs = [
      ...keptBase.map((col) => `t.${quote(col)} AS ${quote(col)}`),
      ...qualKeys.map((key) => `json_extract(q.output, '$.${key}') AS ${quote(key)}`),
      'q."model_version" AS "model_version"'
    ].join(', ')
    return (
      db
        .query<Record<string, unknown>, [string, string]>(
          `SELECT ${selectExprs}
           FROM ${quote(table)} t
           LEFT JOIN "model_qualifications" q
             ON q."table_name" = ? AND q."item_id" = t.${quote(pk)}
           WHERE t.${quote(pk)} = ?
           LIMIT 1`
        )
        .get(qualSpec.table, id) ?? null
    )
  }

  const row =
    db
      .query<Record<string, unknown>, [string]>(
        `SELECT ${baseCols.map(quote).join(', ')} FROM ${quote(table)} WHERE ${quote(pk)} = ? LIMIT 1`
      )
      .get(id) ?? null
  if (!row) return null
  if (table === 'baux') {
    return enrichBauxRows(db, [row], baseCols, readPierreRelocationCols(db)).rows[0] ?? null
  }
  return row
}

export function ackOttoActivities(sentActivityIds: readonly number[]): number {
  const uniqueIds = [...new Set(sentActivityIds)]
  if (uniqueIds.length === 0) return 0

  const db = openDatastore()
  try {
    db.run('BEGIN IMMEDIATE')
    let updated = 0
    const now = activityTimestamp()
    for (const id of uniqueIds) {
      const row = db
        .query<ActiviteDbRow, [number]>(
          `SELECT * FROM activites
           WHERE id_activite = ?
             AND type = 'message_sortant'
             AND canal = 'erp'
             AND statut = 'a_envoyer'
           LIMIT 1`
        )
        .get(id)
      if (!row) continue
      const currentDetails = parseDetails('message_sortant', row.details)
      const nextDetails = {
        ...currentDetails,
        historique_statuts: appendStatusHistory(
          currentDetails.historique_statuts,
          'a_envoyer',
          row.date_heure,
          'envoye',
          now
        )
      }
      db.run(
        `UPDATE activites
         SET statut = 'envoye', details = ?, modifie_le = ?
         WHERE id_activite = ?`,
        [JSON.stringify(nextDetails), now, id]
      )
      updated += 1
    }
    db.run('COMMIT')
    return updated
  } catch (error) {
    db.run('ROLLBACK')
    throw error
  } finally {
    db.close()
  }
}
