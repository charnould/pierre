import { Database } from 'bun:sqlite'

import { activityTimestamp } from '../../../shared/activities'
import { isCarlArrayField } from '../../../shared/carl'
import { CORE_DATA_CONTRACT, coreDataContractForTable } from '../../../shared/core-data'
import { DOCUMENTS_METADATA_COLUMNS } from '../../../shared/documents'
import { ACTIVITES_PUBLIC_COLUMNS } from '../../../shared/pii'
import { type ActiviteDbRow, appendStatusHistory, parseDetails } from '../activities/rows'
import { openDatastore, readDatastore } from '../datastore-db'
import { buildQualificationValueFilter, isQualifiedTable } from '../qualify-model'
import {
  ensureOttoCorePath,
  getOttoFingerprints,
  listPublishedIntakeTables,
  readErpDateRef
} from './snapshot'

export const OTTO_MAX_PAGE_LIMIT = 5000
export const OTTO_DEFAULT_PAGE_LIMIT = 1000

const FILTER_OPS: Readonly<Record<string, string>> = {
  eq: '=',
  gt: '>',
  gte: '>=',
  lt: '<',
  lte: '<='
}

const INT_RE = /^-?\d+$/u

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
  name: string
  primaryKey: string
  rows: number
}

export type OttoManifest = {
  etag: string
  erpDateRef: string | null
  tables: OttoTableManifestEntry[]
}

export type OttoTablePage = {
  table: string
  primaryKey: string
  columns: string[]
  rows: Record<string, unknown>[]
  nextAfter: string | null
}

type ResolvedTableTarget = {
  db: Database
  table: string
  primaryKey: string
  pkIsInt: boolean
  columns: string[]
  colTypes: Map<string, string>
  baseWhere: string[]
}

function quote(identifier: string): string {
  return `"${identifier.replaceAll('"', '""')}"`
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

function tableColumnTypes(db: Database, name: string): Map<string, string> {
  const map = new Map<string, string>()
  for (const row of db
    .query<{ name: string; type: string }, []>(`PRAGMA table_info(${quote(name)})`)
    .all()) {
    map.set(row.name, (row.type || 'TEXT').trim().toUpperCase())
  }
  return map
}

function resolveOttoTable(tableName: string): ResolvedTableTarget {
  const { db: liveDb } = readDatastore()

  if (tableName === 'activites') {
    if (!tableExists(liveDb, 'activites')) {
      throw new OttoQueryError(404, 'table_not_found', 'La table activites n’est pas disponible.')
    }
    return {
      db: liveDb,
      table: 'activites',
      primaryKey: 'id_activite',
      pkIsInt: true,
      columns: [...ACTIVITES_PUBLIC_COLUMNS],
      colTypes: tableColumnTypes(liveDb, 'activites'),
      baseWhere: [`"type" != 'brouillon_ia'`]
    }
  }

  if (tableName === 'documents') {
    if (!tableExists(liveDb, 'documents')) {
      throw new OttoQueryError(404, 'table_not_found', 'La table documents n’est pas disponible.')
    }
    return {
      db: liveDb,
      table: 'documents',
      primaryKey: 'id_document',
      pkIsInt: false,
      columns: [...DOCUMENTS_METADATA_COLUMNS],
      colTypes: tableColumnTypes(liveDb, 'documents'),
      baseWhere: [`"statut" = 'valide'`]
    }
  }

  if (tableName.startsWith('intake_')) {
    const published = listPublishedIntakeTables(liveDb)
    if (!published.includes(tableName)) {
      throw new OttoQueryError(404, 'table_not_found', `Table inconnue : ${tableName}`)
    }
    const colTypes = tableColumnTypes(liveDb, tableName)
    return {
      db: liveDb,
      table: tableName,
      primaryKey: 'id',
      pkIsInt: false,
      columns: [...colTypes.keys()],
      colTypes,
      baseWhere: []
    }
  }

  const contract = coreDataContractForTable(tableName)
  if (!contract || !tableExists(liveDb, contract.table)) {
    throw new OttoQueryError(404, 'table_not_found', `Table inconnue : ${tableName}`)
  }

  const { db: ottoDb } = readDatastore(ensureOttoCorePath())
  const colTypes = tableColumnTypes(ottoDb, contract.table)
  return {
    db: ottoDb,
    table: contract.table,
    primaryKey: contract.primaryKey,
    pkIsInt: false,
    columns: [...colTypes.keys()],
    colTypes,
    baseWhere: []
  }
}

function coerceFilterValue(col: string, sqlType: string, raw: string): string | number {
  if (sqlType === 'INTEGER') {
    const trimmed = raw.trim()
    if (!INT_RE.test(trimmed)) {
      throw new OttoQueryError(400, 'invalid_query', `Valeur entière attendue pour ${col}.`)
    }
    const n = Number(trimmed)
    if (!Number.isSafeInteger(n)) {
      throw new OttoQueryError(400, 'invalid_query', `Valeur entière hors limites pour ${col}.`)
    }
    return n
  }
  if (sqlType === 'REAL') {
    const trimmed = raw.trim()
    if (!trimmed) {
      throw new OttoQueryError(400, 'invalid_query', `Valeur numérique attendue pour ${col}.`)
    }
    const n = Number(trimmed)
    if (!Number.isFinite(n)) {
      throw new OttoQueryError(400, 'invalid_query', `Valeur numérique invalide pour ${col}.`)
    }
    return n
  }
  return raw
}

export function getOttoManifest(): OttoManifest {
  const { db } = readDatastore()
  const { etag } = getOttoFingerprints()
  const tables: OttoTableManifestEntry[] = []

  for (const contract of CORE_DATA_CONTRACT) {
    if (!tableExists(db, contract.table)) continue
    const rows =
      db.query<{ n: number }, []>(`SELECT COUNT(*) AS n FROM ${quote(contract.table)}`).get()?.n ??
      0
    tables.push({ name: contract.table, primaryKey: contract.primaryKey, rows })
  }

  if (tableExists(db, 'activites')) {
    const rows =
      db
        .query<{ n: number }, []>(
          `SELECT COUNT(*) AS n FROM "activites" WHERE "type" != 'brouillon_ia'`
        )
        .get()?.n ?? 0
    tables.push({ name: 'activites', primaryKey: 'id_activite', rows })
  }

  if (tableExists(db, 'documents')) {
    const rows =
      db
        .query<{ n: number }, []>(`SELECT COUNT(*) AS n FROM "documents" WHERE "statut" = 'valide'`)
        .get()?.n ?? 0
    tables.push({ name: 'documents', primaryKey: 'id_document', rows })
  }

  for (const physical of listPublishedIntakeTables(db)) {
    const rows =
      db.query<{ n: number }, []>(`SELECT COUNT(*) AS n FROM ${quote(physical)}`).get()?.n ?? 0
    tables.push({ name: physical, primaryKey: 'id', rows })
  }

  return { etag, erpDateRef: readErpDateRef(), tables }
}

export type QueryOttoTableInput = {
  table: string
  after?: string
  limit?: number
  filters?: ReadonlyArray<readonly [key: string, value: string]>
}

export function queryOttoTable(input: QueryOttoTableInput): OttoTablePage {
  const target = resolveOttoTable(input.table)
  const allowedCols = new Set(target.columns)
  const limit = input.limit ?? OTTO_DEFAULT_PAGE_LIMIT
  const where = [...target.baseWhere]
  const params: Array<string | number> = []

  if (input.after !== undefined) {
    if (target.pkIsInt) {
      const afterNum = Number(input.after)
      if (!INT_RE.test(input.after.trim()) || !Number.isSafeInteger(afterNum) || afterNum < 0) {
        throw new OttoQueryError(
          400,
          'invalid_query',
          `Paramètre after entier attendu pour ${target.table}.`
        )
      }
      where.push(`${quote(target.primaryKey)} > ?`)
      params.push(afterNum)
    } else {
      where.push(`${quote(target.primaryKey)} > ?`)
      params.push(input.after)
    }
  }

  for (const [rawKey, rawVal] of input.filters ?? []) {
    const dot = rawKey.indexOf('.')
    const col = dot === -1 ? rawKey : rawKey.slice(0, dot)
    const op = dot === -1 ? 'eq' : rawKey.slice(dot + 1)

    if (!allowedCols.has(col)) {
      throw new OttoQueryError(
        400,
        'invalid_query',
        `Colonne inconnue sur ${target.table} : ${col}.`
      )
    }
    if (op === 'is') {
      if (rawVal === 'null') where.push(`${quote(col)} IS NULL`)
      else if (rawVal === 'not_null') where.push(`${quote(col)} IS NOT NULL`)
      else
        throw new OttoQueryError(
          400,
          'invalid_query',
          `Opérateur .is attend null ou not_null (${col}).`
        )
      continue
    }

    const sqlOp = FILTER_OPS[op]
    if (!sqlOp) {
      throw new OttoQueryError(400, 'invalid_query', `Opérateur de filtre inconnu : ${op}.`)
    }
    if (isQualifiedTable(target.table) && isCarlArrayField(col)) {
      if (op !== 'eq') {
        throw new OttoQueryError(
          400,
          'invalid_query',
          `Opérateur .${op} interdit sur la colonne tableau ${col}.`
        )
      }
      const clause = buildQualificationValueFilter(col, quote(col), [rawVal])
      where.push(clause.sql)
      params.push(...clause.params)
      continue
    }

    where.push(`${quote(col)} ${sqlOp} ?`)
    params.push(coerceFilterValue(col, target.colTypes.get(col) ?? 'TEXT', rawVal))
  }

  const whereSql = where.length > 0 ? `WHERE ${where.join(' AND ')}` : ''
  const rows = target.db
    .query<Record<string, unknown>, Array<string | number>>(
      `SELECT ${target.columns.map(quote).join(', ')}
       FROM ${quote(target.table)}
       ${whereSql}
       ORDER BY ${quote(target.primaryKey)} ASC
       LIMIT ${limit + 1}`
    )
    .all(...params)

  const hasMore = rows.length > limit
  const pageRows = hasMore ? rows.slice(0, limit) : rows
  const nextAfter = hasMore ? String(pageRows[pageRows.length - 1]![target.primaryKey]) : null
  return {
    table: target.table,
    primaryKey: target.primaryKey,
    columns: target.columns,
    rows: pageRows,
    nextAfter
  }
}

export function getOttoRowById(table: string, id: string): Record<string, unknown> | null {
  const target = resolveOttoTable(table)
  let pkValue: string | number = id
  if (target.pkIsInt) {
    const num = Number(id)
    if (!INT_RE.test(id.trim()) || !Number.isSafeInteger(num) || num <= 0) {
      throw new OttoQueryError(400, 'invalid_id', 'Identifiant d’activité entier attendu.')
    }
    pkValue = num
  }
  const where = [...target.baseWhere, `${quote(target.primaryKey)} = ?`].join(' AND ')
  return (
    target.db
      .query<Record<string, unknown>, [string | number]>(
        `SELECT ${target.columns.map(quote).join(', ')}
         FROM ${quote(target.table)}
         WHERE ${where}
         LIMIT 1`
      )
      .get(pkValue) ?? null
  )
}

export function ackOttoActivities(input: {
  ids: readonly number[]
  status: 'envoye' | 'echoue'
  reason?: string
}): number {
  const uniqueIds = [...new Set(input.ids)]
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
        ...(input.status === 'echoue' && input.reason ? { motif_echec: input.reason } : {}),
        historique_statuts: appendStatusHistory(
          currentDetails.historique_statuts,
          'a_envoyer',
          row.date_heure,
          input.status,
          now
        )
      }
      db.run(
        `UPDATE activites
         SET statut = ?, details = ?, modifie_le = ?
         WHERE id_activite = ?`,
        [input.status, JSON.stringify(nextDetails), now, id]
      )
      updated += 1
    }
    db.run('COMMIT')
    return updated
  } catch (error) {
    if (db.inTransaction) db.run('ROLLBACK')
    throw error
  } finally {
    db.close()
  }
}
