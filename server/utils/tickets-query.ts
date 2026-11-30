import { Database } from 'bun:sqlite'

import { z } from 'zod'

import { readDatastore } from './datastore-db'
import { ticketsReady } from './setup-store'
import { buildTicketFiltersWhere, type TicketFilterRule } from './ticket-filters'

const CORE_RECLAMATION_COLUMNS = ['id_reclamation', 'id_locataire', 'id_lot'] as const

export const DEFAULT_TICKETS_SORT = '-id_reclamation'

const RESERVED_TICKETS_QUERY_PARAMS = ['limit', 'offset', 'sort', 'rules', 'bucket'] as const
const DEFAULT_TICKET_BUCKET = 'non_traitees'
function ticketBuckets(): { ids: Set<string>; sql: string } {
  const tickets = ticketsReady()
  const ids = Array.isArray(tickets?.buckets)
    ? tickets.buckets.flatMap((entry: { id?: unknown }) =>
        entry && typeof entry === 'object' && 'id' in entry ? [String(entry.id)] : []
      )
    : []
  return {
    ids: new Set(ids),
    sql: ids.length > 0 ? ids.map((id: string) => `'${id.replaceAll("'", "''")}'`).join(', ') : "''"
  }
}

export type TicketsColumnMeta = { name: string; type: string }

export const TicketsPaginationQuery = z.object({
  limit: z.coerce.number().int().min(1).max(1000).default(50),
  offset: z.coerce.number().int().min(0).default(0),
  sort: z.string().trim().min(1).optional(),
  bucket: z.string().trim().min(1).optional()
})

export type TicketsPaginationQuery = z.infer<typeof TicketsPaginationQuery>

export type TicketsListInput = TicketsPaginationQuery & {
  filters: Record<string, string[]>
  filter_rules?: TicketFilterRule[]
}

export type TicketsFacetsInput = {
  column: string
  q?: string
}

const MAX_COLUMN_FILTER_DISTINCT_VALUES = 99
const MAX_COLUMN_FACET_SEARCH_RESULTS = 50

export type TicketsFacetsResult = {
  column: string
  values: string[]
  /** Full-table COUNT(DISTINCT column), independent of search `q`. */
  total: number
  filterable: boolean
}

export type TicketsListResult = {
  data: Record<string, unknown>[]
  meta: {
    total: number
    limit: number
    offset: number
    columns: TicketsColumnMeta[]
    defaultSort: string
  }
}

export class TicketsQueryError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'TicketsQueryError'
  }
}

export class TicketsSchemaError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'TicketsSchemaError'
  }
}

const parse_ticket_tags = (value: unknown): string[] => {
  if (Array.isArray(value)) return value.filter((tag): tag is string => typeof tag === 'string')
  if (typeof value !== 'string' || value.trim() === '') return []
  try {
    const parsed = JSON.parse(value) as unknown
    return Array.isArray(parsed)
      ? parsed.filter((tag): tag is string => typeof tag === 'string')
      : []
  } catch {
    return []
  }
}

const empty_meta = (
  limit: number,
  offset: number,
  columns: TicketsColumnMeta[] = []
): TicketsListResult['meta'] => ({
  total: 0,
  limit,
  offset,
  columns,
  defaultSort: DEFAULT_TICKETS_SORT
})

const table_exists = (db: Database): boolean => sqlite_table_exists(db, 'reclamations')

const sqlite_table_exists = (db: Database, name: string): boolean =>
  db
    .query<{ n: number }, [string]>(
      "SELECT COUNT(*) as n FROM sqlite_master WHERE type='table' AND name=?"
    )
    .get(name)!.n > 0

const sqlite_column_names = (db: Database, table: string): Set<string> =>
  new Set(
    db
      .query<{ name: string }, []>(`PRAGMA table_info("${table}")`)
      .all()
      .map((row) => row.name)
  )

type LotAddress = { adresse: string; code_postal: string; code_insee: string }

/** Hydrates lot address from `patrimoine` and city from `communes` via `code_insee`. */
const hydrate_lot_addresses = (
  db: Database,
  rows: Record<string, unknown>[]
): Record<string, unknown>[] => {
  if (rows.length === 0) return rows
  const lotIds = [
    ...new Set(
      rows
        .map((row) => row['id_lot'])
        .filter((value): value is string | number => value !== null && value !== undefined)
        .map((value) => String(value))
    )
  ]
  const lotsByKey = new Map<string, LotAddress>()
  if (lotIds.length > 0 && sqlite_table_exists(db, 'patrimoine')) {
    const patrimoine = sqlite_column_names(db, 'patrimoine')
    if (patrimoine.has('id_lot') && patrimoine.has('adresse') && patrimoine.has('code_postal')) {
      const hasInsee = patrimoine.has('code_insee')
      const placeholders = lotIds.map(() => '?').join(', ')
      const lotRows = db
        .query<
          {
            lot_key: string
            adresse: string | null
            code_postal: string | null
            code_insee?: string | null
          },
          string[]
        >(
          `SELECT CAST(id_lot AS TEXT) AS lot_key, adresse, code_postal${hasInsee ? ', code_insee' : ''}
           FROM patrimoine
           WHERE CAST(id_lot AS TEXT) IN (${placeholders})
           ORDER BY rowid ASC`
        )
        .all(...lotIds)
      for (const lot of lotRows) {
        if (lotsByKey.has(lot.lot_key)) continue
        lotsByKey.set(lot.lot_key, {
          adresse: lot.adresse ?? '',
          code_postal: lot.code_postal ?? '',
          code_insee: lot.code_insee ? String(lot.code_insee) : ''
        })
      }
    }
  }

  const inseeCodes = new Set<string>()
  for (const row of rows) {
    const rawId = row['id_lot']
    const lot = rawId !== null && rawId !== undefined ? lotsByKey.get(String(rawId)) : undefined
    const codeInsee =
      lot?.code_insee || (row['code_insee'] != null ? String(row['code_insee']) : '')
    if (codeInsee) inseeCodes.add(codeInsee)
  }

  const cityByInsee = new Map<string, string>()
  if (inseeCodes.size > 0 && sqlite_table_exists(db, 'communes')) {
    const communes = sqlite_column_names(db, 'communes')
    if (communes.has('code_insee') && communes.has('nom_commune')) {
      const codes = [...inseeCodes]
      const codePlaceholders = codes.map(() => '?').join(', ')
      for (const entry of db
        .query<{ code_insee: string; nom_commune: string }, string[]>(
          `SELECT code_insee, nom_commune
           FROM communes
           WHERE code_insee IN (${codePlaceholders})`
        )
        .all(...codes)) {
        cityByInsee.set(entry.code_insee, entry.nom_commune)
      }
    }
  }

  return rows.map((row) => {
    const rawId = row['id_lot']
    const lot = rawId !== null && rawId !== undefined ? lotsByKey.get(String(rawId)) : undefined
    const codeInsee =
      lot?.code_insee || (row['code_insee'] != null ? String(row['code_insee']) : '')
    return {
      ...row,
      pierre_adresse: lot?.adresse ?? '',
      pierre_code_postal: lot?.code_postal ?? '',
      pierre_ville: codeInsee ? (cityByInsee.get(codeInsee) ?? '') : ''
    }
  })
}

const activities_table_exists = (db: Database): boolean =>
  db
    .query<{ n: number }, []>(
      "SELECT COUNT(*) as n FROM sqlite_master WHERE type='table' AND name='activites'"
    )
    .get()!.n > 0

const get_table_columns = (db: Database): TicketsColumnMeta[] =>
  db
    .query<{ name: string; type: string }, []>('PRAGMA table_info("reclamations")')
    .all()
    .map(({ name, type }) => ({ name, type }))

const assert_core_columns = (columns: TicketsColumnMeta[]): void => {
  const names = new Set(columns.map((c) => c.name))
  for (const core of CORE_RECLAMATION_COLUMNS) {
    if (!names.has(core)) {
      throw new TicketsSchemaError(`missing required column: ${core}`)
    }
  }
}

const column_names = (columns: TicketsColumnMeta[]): Set<string> =>
  new Set(columns.map((c) => c.name))

const parse_sort = (sort: string): { column: string; direction: 'ASC' | 'DESC' } => {
  const desc = sort.startsWith('-')
  const column = desc ? sort.slice(1) : sort
  if (!column) throw new TicketsQueryError('invalid sort column')
  return { column, direction: desc ? 'DESC' : 'ASC' }
}

const resolve_sort = (sort: string | undefined, names: Set<string>): string => {
  const resolved = sort ?? DEFAULT_TICKETS_SORT
  const { column } = parse_sort(resolved)
  if (!names.has(column)) {
    throw new TicketsQueryError('invalid sort column')
  }
  return resolved
}

const validate_filters = (filters: Record<string, string[]>, names: Set<string>): void => {
  for (const key of Object.keys(filters)) {
    if (!names.has(key)) {
      throw new TicketsQueryError('invalid filter column')
    }
    if (!Array.isArray(filters[key]) || filters[key].length === 0) {
      throw new TicketsQueryError('invalid filter value')
    }
  }
}

const build_filters = (filters: Record<string, string[]>): { where: string; params: string[] } => {
  const conditions: string[] = []
  const params: string[] = []

  for (const [column, values] of Object.entries(filters)) {
    if (values.length === 1) {
      conditions.push(`"${column}" = ?`)
      params.push(values[0]!)
    } else {
      conditions.push(`"${column}" IN (${values.map(() => '?').join(', ')})`)
      params.push(...values)
    }
  }

  return {
    where: conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '',
    params
  }
}

const merge_where_clauses = (
  columnFilters: { where: string; params: string[] },
  rules: { where: string; params: string[] }
): { where: string; params: string[] } => {
  const filtersCond = columnFilters.where.replace(/^WHERE\s+/i, '')
  const rulesCond = rules.where.replace(/^WHERE\s+/i, '')
  const conditions = [filtersCond, rulesCond].filter((c) => c.length > 0)
  if (conditions.length === 0) return { where: '', params: [] }
  return {
    where: `WHERE ${conditions.join(' AND ')}`,
    params: [...columnFilters.params, ...rules.params]
  }
}

const normalize_facet_value = (value: unknown): string => {
  if (value === null || value === undefined || value === '') return ''
  return String(value)
}

/** Parse repeated query params into multi-value filters. */
export const parse_tickets_filters = (
  params: URLSearchParams,
  reserved = new Set<string>(RESERVED_TICKETS_QUERY_PARAMS)
): Record<string, string[]> => {
  const filters: Record<string, string[]> = {}
  for (const [key, value] of params.entries()) {
    if (reserved.has(key)) continue
    const trimmed = value.trim()
    if (!trimmed) continue
    if (!filters[key]) filters[key] = []
    filters[key].push(trimmed)
  }
  return filters
}

type TicketsCache = {
  version: string
  lists: Map<string, TicketsListResult>
  facets: Map<string, TicketsFacetsResult>
}

let ticketsCache: TicketsCache | null = null

const currentTicketsCache = (version: string): TicketsCache => {
  if (!ticketsCache || ticketsCache.version !== version) {
    ticketsCache = { version, lists: new Map(), facets: new Map() }
  }
  return ticketsCache
}

const setBoundedTickets = <V>(map: Map<string, V>, key: string, value: V): void => {
  if (map.size >= 32) {
    const oldest = map.keys().next().value
    if (oldest !== undefined) map.delete(oldest)
  }
  map.set(key, value)
}

const hydrate_ticket_activities = (
  db: Database,
  rows: Record<string, unknown>[],
  validBuckets: ReadonlySet<string>
): Record<string, unknown>[] => {
  if (rows.length === 0) return rows
  const refs = [
    ...new Set(
      rows
        .map((row) => row['id_reclamation'])
        .filter((value): value is string | number => value !== null && value !== undefined)
        .map((value) => `tickets:${String(value)}`)
    )
  ]
  const bucketByRef = new Map<string, string>()
  const tagsByRef = new Map<string, string[]>()
  if (refs.length > 0 && activities_table_exists(db)) {
    const placeholders = refs.map(() => '?').join(', ')
    const bucketRows = db
      .query<{ rattachement: string; bucket: string }, string[]>(
        `SELECT rattachement, json_extract(contenu, '$.after') AS bucket
         FROM activites
         WHERE type = 'case.bucket_changed'
           AND rattachement IN (${placeholders})
           AND json_valid(contenu)
           AND json_extract(contenu, '$.version') = 1
           AND json_type(contenu, '$.after') = 'text'
           AND trim(json_extract(contenu, '$.after')) <> ''
         ORDER BY date_creation DESC, id DESC`
      )
      .all(...refs)
    for (const entry of bucketRows) {
      if (!bucketByRef.has(entry.rattachement) && validBuckets.has(entry.bucket)) {
        bucketByRef.set(entry.rattachement, entry.bucket)
      }
    }
    const tagRows = db
      .query<{ rattachement: string; tags: string }, string[]>(
        `SELECT rattachement, json_extract(contenu, '$.after') AS tags
         FROM activites
         WHERE type = 'case.tags_changed'
           AND rattachement IN (${placeholders})
           AND json_valid(contenu)
           AND json_extract(contenu, '$.version') = 1
           AND json_type(contenu, '$.after') = 'array'
         ORDER BY date_creation DESC, id DESC`
      )
      .all(...refs)
    for (const entry of tagRows) {
      if (!tagsByRef.has(entry.rattachement)) {
        tagsByRef.set(entry.rattachement, parse_ticket_tags(entry.tags))
      }
    }
  }
  return rows.map((row) => {
    const rawId = row['id_reclamation']
    const ref = rawId !== null && rawId !== undefined ? `tickets:${String(rawId)}` : ''
    return {
      ...row,
      pierre_bucket: (ref && bucketByRef.get(ref)) || DEFAULT_TICKET_BUCKET,
      pierre_tags: (ref && tagsByRef.get(ref)) || []
    }
  })
}

/**
 * Lists tickets from `datastore.sqlite` with optional filters and pagination.
 * Column names for filters and sort are validated against `PRAGMA table_info("reclamations")`.
 */
export const list_tickets = (input: TicketsListInput): TicketsListResult => {
  const { db, version } = readDatastore()
  const cache = currentTicketsCache(version)
  const cacheKey = JSON.stringify(input)
  const cached = cache.lists.get(cacheKey)
  if (cached) return cached

  if (!table_exists(db)) {
    return { data: [], meta: empty_meta(input.limit, input.offset) }
  }

  const columns = get_table_columns(db)
  assert_core_columns(columns)
  const names = column_names(columns)
  const buckets = ticketBuckets()
  if (input.bucket && !buckets.ids.has(input.bucket)) {
    throw new TicketsQueryError('invalid ticket bucket')
  }

  validate_filters(input.filters, names)
  const sort = resolve_sort(input.sort, names)
  const filtersWhere = build_filters(input.filters)
  const rulesWhere =
    input.filter_rules && input.filter_rules.length > 0
      ? buildTicketFiltersWhere(input.filter_rules, names)
      : { where: '', params: [] as string[] }
  const merged = merge_where_clauses(filtersWhere, rulesWhere)
  const { column, direction } = parse_sort(sort)

  // Fast path when not filtering by bucket: paginate reclamations first and hydrate
  // bucket/tags/lot addresses only for the returned page via indexed seeks.
  if (!input.bucket) {
    const paged = db
      .query<Record<string, unknown>, (string | number)[]>(
        `SELECT reclamations.*, COUNT(*) OVER () AS _total
         FROM reclamations
         ${merged.where}
         ORDER BY "${column}" ${direction}
         LIMIT ? OFFSET ?`
      )
      .all(...merged.params, input.limit, input.offset)
    const total =
      paged.length > 0
        ? Number(paged[0]!['_total'])
        : db
            .query<{ n: number }, string[]>(
              `SELECT COUNT(*) as n FROM reclamations ${merged.where}`
            )
            .get(...merged.params)!.n
    const stripped = paged.map((row) => {
      const { _total: _ignored, ...rest } = row
      return rest
    })
    const rows = hydrate_lot_addresses(db, hydrate_ticket_activities(db, stripped, buckets.ids))
    const result: TicketsListResult = {
      data: rows,
      meta: {
        total,
        limit: input.limit,
        offset: input.offset,
        columns,
        defaultSort: DEFAULT_TICKETS_SORT
      }
    }
    setBoundedTickets(cache.lists, cacheKey, result)
    return result
  }

  const existingCondition = merged.where.replace(/^WHERE\s+/i, '')
  const conditions = [existingCondition, `"pierre_bucket" = ?`].filter(Boolean)
  const where = `WHERE ${conditions.join(' AND ')}`
  const params = [...merged.params, input.bucket]
  const ticketRows = (bucketSql: string, joins: string) => `ticket_rows AS (
         SELECT reclamations.*,
           ${bucketSql} AS pierre_bucket
         FROM reclamations
         ${joins}
       )`
  const source = activities_table_exists(db)
    ? `WITH ranked_ticket_buckets AS (
         SELECT
           substr(rattachement, length('tickets:') + 1) AS id_reclamation,
           json_extract(contenu, '$.after') AS bucket,
           ROW_NUMBER() OVER (
             PARTITION BY rattachement
             ORDER BY date_creation DESC, id DESC
           ) AS row_number
         FROM activites
         WHERE type = 'case.bucket_changed'
           AND rattachement >= 'tickets:' AND rattachement < 'tickets;'
           AND json_valid(contenu)
           AND json_extract(contenu, '$.version') = 1
           AND json_type(contenu, '$.after') = 'text'
           AND trim(json_extract(contenu, '$.after')) <> ''
           AND json_extract(contenu, '$.after') IN (${buckets.sql})
       ),
       ${ticketRows(
         `CASE
             WHEN latest.bucket IN (${buckets.sql}) THEN latest.bucket
             ELSE '${DEFAULT_TICKET_BUCKET}'
           END`,
         `LEFT JOIN ranked_ticket_buckets latest
           ON latest.id_reclamation = CAST(reclamations.id_reclamation AS TEXT)
          AND latest.row_number = 1`
       )}`
    : `WITH ${ticketRows(`'${DEFAULT_TICKET_BUCKET}'`, '')}`

  const paged = db
    .query<Record<string, unknown>, (string | number)[]>(
      `${source}
       SELECT *, COUNT(*) OVER () AS _total FROM ticket_rows
       ${where}
       ORDER BY "${column}" ${direction}
       LIMIT ? OFFSET ?`
    )
    .all(...params, input.limit, input.offset)
  const total =
    paged.length > 0
      ? Number(paged[0]!['_total'])
      : db
          .query<{ n: number }, string[]>(
            `${source} SELECT COUNT(*) as n FROM ticket_rows ${where}`
          )
          .get(...params)!.n
  const stripped = paged.map((row) => {
    const { _total: _ignored, ...rest } = row
    return rest
  })
  const rows = hydrate_lot_addresses(db, hydrate_ticket_activities(db, stripped, buckets.ids))

  const result: TicketsListResult = {
    data: rows,
    meta: {
      total,
      limit: input.limit,
      offset: input.offset,
      columns,
      defaultSort: DEFAULT_TICKETS_SORT
    }
  }
  setBoundedTickets(cache.lists, cacheKey, result)
  return result
}

/**
 * Returns distinct values for a tickets column (full table, not paginated).
 */
export const get_ticket_column_facets = (input: TicketsFacetsInput): TicketsFacetsResult => {
  const { db, version } = readDatastore()
  const cache = currentTicketsCache(version)
  const cacheKey = JSON.stringify(input)
  const cached = cache.facets.get(cacheKey)
  if (cached) return cached

  if (!table_exists(db)) {
    return {
      column: input.column,
      values: [],
      total: 0,
      filterable: true
    }
  }

  const columns = get_table_columns(db)
  assert_core_columns(columns)
  const names = column_names(columns)

  if (!names.has(input.column)) {
    throw new TicketsQueryError('invalid filter column')
  }

  const total =
    db
      .query<{ n: number }, []>(`SELECT COUNT(DISTINCT "${input.column}") as n FROM reclamations`)
      .get()?.n ?? 0

  const filterable = total <= MAX_COLUMN_FILTER_DISTINCT_VALUES
  const q = input.q?.trim()

  if (!filterable && !q) {
    const result: TicketsFacetsResult = {
      column: input.column,
      values: [],
      total,
      filterable: false
    }
    setBoundedTickets(cache.facets, cacheKey, result)
    return result
  }

  const where = q
    ? `WHERE "${input.column}" IS NOT NULL AND LOWER(CAST("${input.column}" AS TEXT)) LIKE LOWER(?)`
    : ''
  const params = q ? [`${q}%`] : []
  const limitClause = !filterable ? ` LIMIT ${MAX_COLUMN_FACET_SEARCH_RESULTS}` : ''

  const rows = db
    .query<{ value: unknown }, string[]>(
      `SELECT DISTINCT "${input.column}" as value FROM reclamations ${where} ORDER BY "${input.column}" ASC${limitClause}`
    )
    .all(...params)

  const values = rows.map(({ value }) => normalize_facet_value(value))
  const result: TicketsFacetsResult = { column: input.column, values, total, filterable }
  setBoundedTickets(cache.facets, cacheKey, result)
  return result
}
