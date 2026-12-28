import { Database } from 'bun:sqlite'

import type { LedgerColumnMeta } from '../../../shared/ledger'
import { resolveRepaymentPhase } from '../../../shared/repayment-phases'
import { latestRepaymentStates } from '../activities/repayment'
import { readDatastore } from '../datastore-db'
import { tableExists } from '../datastore-schema'
import { repaymentPhases } from '../setup-store'
import {
  buildFilters,
  buildOutputColumnSet,
  parseSort,
  resolveSort,
  validateFilters
} from './filters'
import {
  BAUX_TABLE,
  buildLedgerOutputColumnMeta,
  COMMUNES_TABLE,
  CONTACTS_TABLE,
  CORE_ECRITURES_COLUMNS,
  DEFAULT_LEDGER_SORT,
  ECRITURES_TABLE,
  LEASE_BALANCES_TABLE,
  type LedgerListInput,
  type LedgerListResult,
  type LedgerMovementsResult,
  LedgerSchemaError,
  PATRIMOINE_TABLE
} from './schema'
import { buildLedgerViewSql, NON_EMPTY_BAIL, planOnlyLedgerSql } from './view'

const MAX_CACHE_ENTRIES = 32

type LedgerCache = {
  version: string
  balances: Map<string, LedgerListResult>
}

let ledgerCache: LedgerCache | null = null

function currentLedgerCache(version: string): LedgerCache {
  if (!ledgerCache || ledgerCache.version !== version) {
    ledgerCache = { version, balances: new Map() }
  }
  return ledgerCache
}

function setBounded<V>(map: Map<string, V>, key: string, value: V): void {
  if (map.size >= MAX_CACHE_ENTRIES) {
    const oldest = map.keys().next().value
    if (oldest !== undefined) map.delete(oldest)
  }
  map.set(key, value)
}

function getTableColumns(db: Database, table: string): LedgerColumnMeta[] {
  return db
    .query<{ name: string; type: string }, []>(`PRAGMA table_info("${table}")`)
    .all()
    .map(({ name, type }) => ({ name, type }))
}

function tableHasNonEmptyGestionnaire(db: Database, table: string): boolean {
  if (!tableExists(db, table)) return false
  if (!getTableColumns(db, table).some((column) => column.name === 'gestionnaire')) return false
  return (
    db
      .query<{ found: number }, []>(
        `SELECT 1 AS found FROM "${table}"
         WHERE "gestionnaire" IS NOT NULL AND TRIM(CAST("gestionnaire" AS TEXT)) != ''
         LIMIT 1`
      )
      .get() !== null
  )
}

function isGestionnaireAssignable(db: Database): boolean {
  return !tableHasNonEmptyGestionnaire(db, BAUX_TABLE)
}

function assertCoreEcrituresColumns(columns: LedgerColumnMeta[]): void {
  const names = new Set(columns.map((c) => c.name))
  for (const core of CORE_ECRITURES_COLUMNS) {
    if (!names.has(core)) {
      throw new LedgerSchemaError(`missing required column: ${core}`)
    }
  }
}

const PLAN_ONLY_BAUX_COLUMNS: LedgerColumnMeta[] = [
  { name: 'id_client', type: 'TEXT' },
  { name: 'id_lot_principal', type: 'TEXT' },
  { name: 'gestionnaire', type: 'TEXT' },
  { name: 'noms_titulaires', type: 'TEXT' },
  { name: 'adresse_voie', type: 'TEXT' }
]

function stripInternalColumns(rows: Record<string, unknown>[]): Record<string, unknown>[] {
  return rows.map((row) => {
    const rest = { ...row }
    delete rest['_ledger_total']
    return rest
  })
}

/**
 * Lists tenant balances from `lease_balances` (solde exigible),
 * enriched with `baux`, `patrimoine`, `communes`, and `contacts`.
 */
export function listLedgerBalances(input: LedgerListInput): LedgerListResult {
  const { db, version } = readDatastore()
  const cache = currentLedgerCache(version)
  const cacheKey = JSON.stringify(input)
  const cached = cache.balances.get(cacheKey)
  if (cached) return cached

  const hasEcritures = tableExists(db, ECRITURES_TABLE)
  if (hasEcritures) assertCoreEcrituresColumns(getTableColumns(db, ECRITURES_TABLE))
  const bauxColumnList = hasEcritures
    ? tableExists(db, BAUX_TABLE)
      ? getTableColumns(db, BAUX_TABLE)
      : []
    : PLAN_ONLY_BAUX_COLUMNS
  const patrimoineColumnList =
    hasEcritures && tableExists(db, PATRIMOINE_TABLE) ? getTableColumns(db, PATRIMOINE_TABLE) : []
  const gestionnaireAssignable = isGestionnaireAssignable(db)

  const outputColumnMeta = buildLedgerOutputColumnMeta(bauxColumnList, patrimoineColumnList)
  const outputColumns = buildOutputColumnSet(outputColumnMeta)

  validateFilters(input.filters, outputColumns)
  const sort = resolveSort(input.sort, outputColumns)
  const { where, params } = buildFilters(input.filters)
  const { column, direction } = parseSort(sort)

  const hasContacts = hasEcritures && tableExists(db, CONTACTS_TABLE)
  const hasCommunes = hasEcritures && tableExists(db, COMMUNES_TABLE)
  const fastDefaultPage =
    hasEcritures && params.length === 0 && column === 'solde_locataire' && direction === 'DESC'
  const viewSql = hasEcritures
    ? buildLedgerViewSql(
        bauxColumnList,
        patrimoineColumnList,
        hasContacts,
        hasCommunes,
        fastDefaultPage ? input.limit + input.offset : undefined
      )
    : planOnlyLedgerSql()

  const rows = fastDefaultPage
    ? db
        .query<Record<string, unknown>, [number, number]>(
          `SELECT ledger.*
           FROM (${viewSql}) ledger
           ORDER BY "solde_locataire" DESC, "id_bail" ASC
           LIMIT ? OFFSET ?`
        )
        .all(input.limit, input.offset)
    : db
        .query<Record<string, unknown>, (string | number)[]>(
          `SELECT ledger.*, COUNT(*) OVER() AS _ledger_total
           FROM (${viewSql}) ledger
           ${where}
           ORDER BY "${column}" ${direction}, "id_bail" ASC
           LIMIT ? OFFSET ?`
        )
        .all(...params, input.limit, input.offset)

  const total = fastDefaultPage
    ? db
        .query<{ n: number }, []>(
          `SELECT
             (SELECT COUNT(*) FROM "${LEASE_BALANCES_TABLE}" WHERE balance_cents > 0)
             + (SELECT COUNT(*) FROM activites
                WHERE type = 'dossier_impayes'
                  AND statut IN ('brouillon', 'finalise')
                  AND id_bail IS NOT NULL
                  AND TRIM(id_bail) != ''
                  AND NOT EXISTS (
                    SELECT 1 FROM "${LEASE_BALANCES_TABLE}" lb
                    WHERE lb.id_bail = activites.id_bail AND lb.balance_cents > 0
                  )) AS n`
        )
        .get()!.n
    : rows.length > 0
      ? Number(rows[0]!['_ledger_total'])
      : input.offset === 0
        ? 0
        : undefined

  const stripped = stripInternalColumns(rows)
  function leaseIdOf(row: Record<string, unknown>): string {
    const raw = row['id_bail']
    return typeof raw === 'string' || typeof raw === 'number' ? String(raw).trim() : ''
  }
  const leaseIds = stripped.map(leaseIdOf).filter(Boolean)
  const activityStates = latestRepaymentStates(db, leaseIds)
  const phases = repaymentPhases()
  const data = stripped.map((row) => {
    const leaseId = leaseIdOf(row)
    const state = activityStates.get(leaseId)
    const pierreGestionnaire = state?.gestionnaire?.trim() || null
    return {
      ...row,
      ...(pierreGestionnaire ? { gestionnaire: pierreGestionnaire } : {}),
      bucket: resolveRepaymentPhase(state?.bucket, phases),
      repayment_tags: state?.tags ?? [],
      derniere_action_realisee: state?.derniere_action_realisee ?? null,
      date_derniere_action_realisee: state?.date_derniere_action_realisee ?? null
    }
  })

  const metaBase = {
    limit: input.limit,
    offset: input.offset,
    columns: outputColumnMeta,
    defaultSort: DEFAULT_LEDGER_SORT,
    gestionnaireAssignable
  }

  const resolvedTotal =
    total !== undefined
      ? total
      : db
          .query<{ n: number }, string[]>(`SELECT COUNT(*) as n FROM (${viewSql}) ledger ${where}`)
          .get(...params)!.n

  const result: LedgerListResult = {
    data,
    meta: {
      total: resolvedTotal,
      ...metaBase
    }
  }
  setBounded(cache.balances, cacheKey, result)
  return result
}

/**
 * Lists all financial movements for a single `id_bail`, newest first.
 */
export function listLedgerMovements(leaseId: string): LedgerMovementsResult {
  const { db } = readDatastore()

  if (!tableExists(db, ECRITURES_TABLE)) {
    return { data: [], meta: { total: 0 } }
  }

  const movementColumnList = getTableColumns(db, ECRITURES_TABLE)
  assertCoreEcrituresColumns(movementColumnList)

  const rows = db
    .query<Record<string, unknown>, [string]>(
      `SELECT *
       FROM "${ECRITURES_TABLE}"
       WHERE ${NON_EMPTY_BAIL} AND "id_bail" = ?
       ORDER BY "exigible_le" DESC, rowid DESC`
    )
    .all(leaseId)

  return {
    data: rows,
    meta: {
      total: rows.length
    }
  }
}
