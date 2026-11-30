import { Database } from 'bun:sqlite'

import { resolveRepaymentPhase } from '../../../shared/repayment-phases'
import { latest_repayment_states } from '../activities/repayment'
import { readDatastore } from '../datastore-db'
import { repaymentPhases } from '../setup-store'
import { sql_date_key } from '../sql-normalization'
import {
  build_filters,
  build_output_column_set,
  normalize_facet_value,
  parse_sort,
  resolve_sort,
  validate_filters
} from './filters'
import {
  BAUX_TABLE,
  build_ledger_output_column_meta,
  COMPTES_TABLE,
  CONTACTS_TABLE,
  CORE_COMPTES_COLUMNS,
  DEFAULT_LEDGER_SORT,
  type LedgerColumnMeta,
  type LedgerFacetsInput,
  type LedgerFacetsResult,
  type LedgerListInput,
  type LedgerListResult,
  type LedgerMovementsResult,
  LedgerQueryError,
  LedgerSchemaError,
  MAX_LEDGER_FACET_DISTINCT_VALUES,
  MAX_LEDGER_FACET_SEARCH_RESULTS,
  PATRIMOINE_TABLE
} from './schema'
import { build_ledger_view_sql, non_empty_locataire, plan_only_ledger_sql } from './view'

const MAX_CACHE_ENTRIES = 32

type LedgerCache = {
  version: string
  balances: Map<string, LedgerListResult>
  facets: Map<string, LedgerFacetsResult>
}

let ledgerCache: LedgerCache | null = null

const currentLedgerCache = (version: string): LedgerCache => {
  if (!ledgerCache || ledgerCache.version !== version) {
    ledgerCache = { version, balances: new Map(), facets: new Map() }
  }
  return ledgerCache
}

const setBounded = <V>(map: Map<string, V>, key: string, value: V): void => {
  if (map.size >= MAX_CACHE_ENTRIES) {
    const oldest = map.keys().next().value
    if (oldest !== undefined) map.delete(oldest)
  }
  map.set(key, value)
}

const table_exists = (db: Database, name: string): boolean =>
  db
    .query<{ n: number }, [string]>(
      "SELECT COUNT(*) as n FROM sqlite_master WHERE type='table' AND name=?"
    )
    .get(name)!.n > 0

const get_table_columns = (db: Database, table: string): LedgerColumnMeta[] =>
  db
    .query<{ name: string; type: string }, []>(`PRAGMA table_info("${table}")`)
    .all()
    .map(({ name, type }) => ({ name, type }))

const table_has_non_empty_gestionnaire = (db: Database, table: string): boolean => {
  if (!table_exists(db, table)) return false
  if (!get_table_columns(db, table).some((column) => column.name === 'gestionnaire')) return false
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

/**
 * Pierre may assign a gestionnaire when the SI column is unused:
 * missing or 100% null/empty in both `comptes` and `baux`.
 */
const is_gestionnaire_assignable = (db: Database): boolean =>
  !table_has_non_empty_gestionnaire(db, COMPTES_TABLE) &&
  !table_has_non_empty_gestionnaire(db, BAUX_TABLE)

const assert_core_comptes_columns = (columns: LedgerColumnMeta[]): void => {
  const names = new Set(columns.map((c) => c.name))
  for (const core of CORE_COMPTES_COLUMNS) {
    if (!names.has(core)) {
      throw new LedgerSchemaError(`missing required column: ${core}`)
    }
  }
}

const read_snapshot_date = (db: Database): string | null => {
  const row = db
    .query<{ snapshot_date: string | null }, []>(
      `SELECT "date_extraction" AS snapshot_date
       FROM "${COMPTES_TABLE}"
       WHERE "date_extraction" IS NOT NULL
       ORDER BY ${sql_date_key('"date_extraction"')} DESC, rowid DESC
       LIMIT 1`
    )
    .get()
  return row?.snapshot_date ?? null
}

const PLAN_ONLY_MOVEMENT_COLUMNS: LedgerColumnMeta[] = [
  { name: 'id_locataire', type: 'TEXT' },
  { name: 'id_client', type: 'TEXT' },
  { name: 'id_lot', type: 'TEXT' },
  { name: 'gestionnaire', type: 'TEXT' },
  { name: 'prenom', type: 'TEXT' },
  { name: 'nom', type: 'TEXT' }
]

const strip_internal_columns = (rows: Record<string, unknown>[]): Record<string, unknown>[] =>
  rows.map((row) => {
    const rest = { ...row }
    delete rest['_ledger_total']
    return rest
  })

/**
 * Lists tenant balances aggregated by `id_locataire` from `comptes` (solde exigible),
 * enriched with `baux` (identity, contact, lease dates) and `patrimoine` (address, rent, occupancy).
 */
export const list_ledger_balances = (input: LedgerListInput): LedgerListResult => {
  const { db, version } = readDatastore()
  const cache = currentLedgerCache(version)
  const cacheKey = JSON.stringify(input)
  const cached = cache.balances.get(cacheKey)
  if (cached) return cached

  const comptes_present = table_exists(db, COMPTES_TABLE)
  const movement_column_list = comptes_present
    ? get_table_columns(db, COMPTES_TABLE)
    : PLAN_ONLY_MOVEMENT_COLUMNS
  if (comptes_present) assert_core_comptes_columns(movement_column_list)
  const baux_column_list =
    comptes_present && table_exists(db, BAUX_TABLE) ? get_table_columns(db, BAUX_TABLE) : []
  const patrimoine_column_list =
    comptes_present && table_exists(db, PATRIMOINE_TABLE)
      ? get_table_columns(db, PATRIMOINE_TABLE)
      : []
  const gestionnaire_assignable = is_gestionnaire_assignable(db)

  const output_column_meta = build_ledger_output_column_meta(
    movement_column_list,
    baux_column_list,
    patrimoine_column_list
  )
  const output_columns = build_output_column_set(output_column_meta)

  validate_filters(input.filters, output_columns)
  const sort = resolve_sort(input.sort, output_columns)
  const { where, params } = build_filters(input.filters)
  const { column, direction } = parse_sort(sort)

  const has_contacts = comptes_present && table_exists(db, CONTACTS_TABLE)
  const view_sql = comptes_present
    ? build_ledger_view_sql(
        movement_column_list,
        baux_column_list,
        patrimoine_column_list,
        has_contacts
      )
    : plan_only_ledger_sql()
  const snapshot_date = comptes_present ? read_snapshot_date(db) : null

  const rows = db
    .query<Record<string, unknown>, (string | number)[]>(
      `SELECT ledger.*, COUNT(*) OVER() AS _ledger_total
       FROM (${view_sql}) ledger
       ${where}
       ORDER BY "${column}" ${direction}, "id_locataire" ASC
       LIMIT ? OFFSET ?`
    )
    .all(...params, input.limit, input.offset)

  const total =
    rows.length > 0 ? Number(rows[0]!['_ledger_total']) : input.offset === 0 ? 0 : undefined

  const stripped = strip_internal_columns(rows)
  const tenantIds = stripped.map((row) => String(row['id_locataire'] ?? '').trim()).filter(Boolean)
  const activityStates = latest_repayment_states(db, tenantIds)
  const phases = repaymentPhases()
  const data = stripped.map((row) => {
    const tenantId = String(row['id_locataire'] ?? '').trim()
    const state = activityStates.get(tenantId)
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
    snapshotDate: snapshot_date,
    columns: output_column_meta,
    defaultSort: DEFAULT_LEDGER_SORT,
    gestionnaireAssignable: gestionnaire_assignable
  }

  const resolvedTotal =
    total !== undefined
      ? total
      : db
          .query<{ n: number }, string[]>(`SELECT COUNT(*) as n FROM (${view_sql}) ledger ${where}`)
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
 * Returns distinct values for a ledger view column (full dataset, not paginated).
 */
export const get_ledger_column_facets = (input: LedgerFacetsInput): LedgerFacetsResult => {
  const { db, version } = readDatastore()
  const cache = currentLedgerCache(version)
  const cacheKey = JSON.stringify(input)
  const cached = cache.facets.get(cacheKey)
  if (cached) return cached

  const comptes_present = table_exists(db, COMPTES_TABLE)
  const movement_column_list = comptes_present
    ? get_table_columns(db, COMPTES_TABLE)
    : PLAN_ONLY_MOVEMENT_COLUMNS
  if (comptes_present) assert_core_comptes_columns(movement_column_list)
  const baux_column_list =
    comptes_present && table_exists(db, BAUX_TABLE) ? get_table_columns(db, BAUX_TABLE) : []
  const patrimoine_column_list =
    comptes_present && table_exists(db, PATRIMOINE_TABLE)
      ? get_table_columns(db, PATRIMOINE_TABLE)
      : []

  const output_column_meta = build_ledger_output_column_meta(
    movement_column_list,
    baux_column_list,
    patrimoine_column_list
  )
  const filterable_columns = build_output_column_set(output_column_meta)

  if (!filterable_columns.has(input.column)) {
    throw new LedgerQueryError('invalid filter column')
  }

  const has_contacts = comptes_present && table_exists(db, CONTACTS_TABLE)
  const view_sql = comptes_present
    ? build_ledger_view_sql(
        movement_column_list,
        baux_column_list,
        patrimoine_column_list,
        has_contacts
      )
    : plan_only_ledger_sql()

  const q = input.q?.trim()
  if (!q) {
    // Fast single-pass path: fetch up to MAX+2 distinct values (extra slot accounts for NULL).
    const probe = db
      .query<{ value: unknown }, []>(
        `SELECT DISTINCT "${input.column}" as value FROM (${view_sql}) ledger ORDER BY "${input.column}" ASC LIMIT ${MAX_LEDGER_FACET_DISTINCT_VALUES + 2}`
      )
      .all()
    const nonNullCount = probe.filter((row) => row.value !== null).length
    if (nonNullCount <= MAX_LEDGER_FACET_DISTINCT_VALUES) {
      const result: LedgerFacetsResult = {
        column: input.column,
        values: probe.map(({ value }) => normalize_facet_value(value)),
        total: nonNullCount,
        filterable: true
      }
      setBounded(cache.facets, cacheKey, result)
      return result
    }
    const total =
      db
        .query<{ n: number }, []>(
          `SELECT COUNT(DISTINCT "${input.column}") as n FROM (${view_sql}) ledger`
        )
        .get()?.n ?? 0
    const result: LedgerFacetsResult = {
      column: input.column,
      values: [],
      total,
      filterable: false
    }
    setBounded(cache.facets, cacheKey, result)
    return result
  }

  const total =
    db
      .query<{ n: number }, []>(
        `SELECT COUNT(DISTINCT "${input.column}") as n FROM (${view_sql}) ledger`
      )
      .get()?.n ?? 0
  const filterable = total <= MAX_LEDGER_FACET_DISTINCT_VALUES
  const limitClause = !filterable ? ` LIMIT ${MAX_LEDGER_FACET_SEARCH_RESULTS}` : ''
  const rows = db
    .query<{ value: unknown }, string[]>(
      `SELECT DISTINCT "${input.column}" as value FROM (${view_sql}) ledger WHERE "${input.column}" IS NOT NULL AND LOWER(CAST("${input.column}" AS TEXT)) LIKE LOWER(?) ORDER BY "${input.column}" ASC${limitClause}`
    )
    .all(`${q}%`)

  const result: LedgerFacetsResult = {
    column: input.column,
    values: rows.map(({ value }) => normalize_facet_value(value)),
    total,
    filterable
  }
  setBounded(cache.facets, cacheKey, result)
  return result
}

/**
 * Lists all financial movements for a single `id_locataire`, newest first.
 */
export const list_ledger_movements = (id_locataire: string): LedgerMovementsResult => {
  const { db } = readDatastore()

  if (!table_exists(db, COMPTES_TABLE)) {
    return { data: [], meta: { total: 0, snapshotDate: null } }
  }

  const movement_column_list = get_table_columns(db, COMPTES_TABLE)
  assert_core_comptes_columns(movement_column_list)

  const snapshot_date = read_snapshot_date(db)
  const selected = movement_column_list.map((column) => `"${column.name}"`).join(', ')

  const rows = db
    .query<Record<string, unknown>, [string]>(
      `SELECT ${selected}
       FROM "${COMPTES_TABLE}"
       WHERE ${non_empty_locataire} AND "id_locataire" = ?
       ORDER BY ${sql_date_key('"date_exigibilite"')} DESC, rowid DESC`
    )
    .all(id_locataire)

  return {
    data: rows,
    meta: {
      total: rows.length,
      snapshotDate: snapshot_date
    }
  }
}
