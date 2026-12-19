import { Database } from 'bun:sqlite'

import { z } from 'zod'

import { firstListLine } from '../../shared/core-data'
import { case_states_cte } from './activities/rows'
import { FIELDS as CARL_FIELDS } from './carl'
import { readDatastore } from './datastore-db'
import { qualificationOutputKeys } from './qualify-model'
import { ticketsReady } from './setup-store'
import { buildTicketFiltersWhere, type TicketFilterRule } from './ticket-filters'

const CORE_RECLAMATION_COLUMNS = ['id_reclamation'] as const

export const DEFAULT_TICKETS_SORT = '-id_reclamation'

const RESERVED_TICKETS_QUERY_PARAMS = ['limit', 'offset', 'sort', 'rules', 'bucket'] as const
const DEFAULT_TICKET_BUCKET = 'non_traitees'

function ticketBuckets(): { ids: Set<string>; sql: string } {
  const tickets = ticketsReady()
  const ids = Array.isArray(tickets?.buckets)
    ? tickets.buckets.flatMap((entry) =>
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
    bucket_counts?: Record<string, number>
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

const sqlite_table_exists = (db: Database, name: string): boolean =>
  db
    .query<{ n: number }, [string]>(
      "SELECT COUNT(*) as n FROM sqlite_master WHERE type='table' AND name=?"
    )
    .get(name)!.n > 0

const table_exists = (db: Database): boolean => sqlite_table_exists(db, 'reclamations')

const sqlite_column_names = (db: Database, table: string): Set<string> =>
  new Set(
    db
      .query<{ name: string }, []>(`PRAGMA table_info("${table}")`)
      .all()
      .map((row) => row.name)
  )

const get_table_columns = (
  db: Database
): { columns: TicketsColumnMeta[]; joinedCarlFields: Set<string> } => {
  const base = db
    .query<{ name: string; type: string }, []>('PRAGMA table_info("reclamations")')
    .all()
    .map(({ name, type }) => ({ name, type }))
  const baseNames = new Set(base.map((c) => c.name))
  const hasQualTable = sqlite_table_exists(db, 'model_qualifications')
  const carlKeys = hasQualTable
    ? qualificationOutputKeys(db, 'carl', { knownOrder: CARL_FIELDS, fallback: CARL_FIELDS })
    : []
  const missingCarl = carlKeys.filter((field) => !baseNames.has(field))
  if (missingCarl.length === 0) {
    return { columns: base, joinedCarlFields: new Set() }
  }
  return {
    columns: [...base, ...missingCarl.map((name) => ({ name, type: 'TEXT' }))],
    joinedCarlFields: new Set(missingCarl)
  }
}

const qualify_ticket_column = (column: string, joinedCarlFields: ReadonlySet<string>): string =>
  joinedCarlFields.has(column)
    ? `json_extract(q.output, '$.${column}')`
    : `reclamations."${column}"`

/**
 * Hydrates 3NF ticket context in one indexed pass:
 * - `patrimoine.adresse_voie` + `communes.nom_commune` (with `batiment` fallback for common areas)
 * - primary lease holder email/phone from `baux` (`emails_titulaires` / `telephones_titulaires` line 1).
 */
const hydrate_ticket_context = (
  db: Database,
  rows: Record<string, unknown>[]
): Record<string, unknown>[] => {
  if (rows.length === 0) return rows

  const hasPatrimoine = sqlite_table_exists(db, 'patrimoine')
  const hasCommunes = sqlite_table_exists(db, 'communes')
  const hasBaux = sqlite_table_exists(db, 'baux')

  const patCols = hasPatrimoine ? sqlite_column_names(db, 'patrimoine') : new Set<string>()
  const comCols = hasCommunes ? sqlite_column_names(db, 'communes') : new Set<string>()
  const bauxCols = hasBaux ? sqlite_column_names(db, 'baux') : new Set<string>()

  const canJoinCommunes =
    hasCommunes && comCols.has('code_commune_insee') && comCols.has('nom_commune')
  const hasExtraPostal = patCols.has('extra_code_postal')

  type GeoInfo = { adresse: string; code_postal: string; ville: string }
  const geoByLot = new Map<string, GeoInfo>()
  const geoByBatiment = new Map<string, GeoInfo>()

  if (hasPatrimoine && patCols.has('id_lot')) {
    const lotIds = [
      ...new Set(
        rows
          .map((row) => row['id_lot'])
          .filter((value): value is string => typeof value === 'string' && value.trim() !== '')
      )
    ]
    if (lotIds.length > 0) {
      const placeholders = lotIds.map(() => '?').join(', ')
      const selectAdresse = patCols.has('adresse_voie') ? 'p.adresse_voie' : 'NULL'
      const selectPostal = hasExtraPostal ? 'p.extra_code_postal' : 'NULL'
      const selectVille =
        canJoinCommunes && patCols.has('code_commune_insee') ? 'com.nom_commune' : 'NULL'
      const joinCom =
        canJoinCommunes && patCols.has('code_commune_insee')
          ? 'LEFT JOIN communes com ON com.code_commune_insee = p.code_commune_insee'
          : ''
      for (const lot of db
        .query<
          {
            id_lot: string
            adresse: string | null
            code_postal: string | null
            ville: string | null
          },
          string[]
        >(
          `SELECT p.id_lot, ${selectAdresse} AS adresse, ${selectPostal} AS code_postal, ${selectVille} AS ville
           FROM patrimoine p ${joinCom}
           WHERE p.id_lot IN (${placeholders})`
        )
        .all(...lotIds)) {
        geoByLot.set(lot.id_lot, {
          adresse: lot.adresse ?? '',
          code_postal: lot.code_postal ?? '',
          ville: lot.ville ?? ''
        })
      }
    }

    if (patCols.has('batiment')) {
      const batiments = [
        ...new Set(
          rows
            .filter(
              (row) => !row['id_lot'] && typeof row['batiment'] === 'string' && row['batiment']
            )
            .map((row) => String(row['batiment']))
        )
      ]
      if (batiments.length > 0) {
        const placeholders = batiments.map(() => '?').join(', ')
        const selectAdresse = patCols.has('adresse_voie') ? 'p.adresse_voie' : 'NULL'
        const selectPostal = hasExtraPostal ? 'p.extra_code_postal' : 'NULL'
        const selectVille =
          canJoinCommunes && patCols.has('code_commune_insee') ? 'com.nom_commune' : 'NULL'
        const joinCom =
          canJoinCommunes && patCols.has('code_commune_insee')
            ? 'LEFT JOIN communes com ON com.code_commune_insee = p.code_commune_insee'
            : ''
        for (const item of db
          .query<
            {
              batiment: string
              adresse: string | null
              code_postal: string | null
              ville: string | null
            },
            string[]
          >(
            `SELECT p.batiment, ${selectAdresse} AS adresse, ${selectPostal} AS code_postal, ${selectVille} AS ville
             FROM patrimoine p ${joinCom}
             WHERE p.batiment IN (${placeholders})
             GROUP BY p.batiment`
          )
          .all(...batiments)) {
          geoByBatiment.set(item.batiment, {
            adresse: item.adresse ?? '',
            code_postal: item.code_postal ?? '',
            ville: item.ville ?? ''
          })
        }
      }
    }
  }

  const contactsByBail = new Map<string, { email: string; telephone: string }>()
  if (hasBaux && bauxCols.has('id_bail')) {
    const bailIds = [
      ...new Set(
        rows
          .map((row) => row['id_bail'])
          .filter((value): value is string => typeof value === 'string' && value.trim() !== '')
      )
    ]
    if (bailIds.length > 0) {
      const placeholders = bailIds.map(() => '?').join(', ')
      const selectEmail = bauxCols.has('emails_titulaires') ? 'emails_titulaires' : 'NULL'
      const selectPhone = bauxCols.has('telephones_titulaires') ? 'telephones_titulaires' : 'NULL'
      for (const bail of db
        .query<{ id_bail: string; emails: string | null; phones: string | null }, string[]>(
          `SELECT id_bail, ${selectEmail} AS emails, ${selectPhone} AS phones
           FROM baux
           WHERE id_bail IN (${placeholders})`
        )
        .all(...bailIds)) {
        contactsByBail.set(bail.id_bail, {
          email: firstListLine(bail.emails) ?? '',
          telephone: firstListLine(bail.phones) ?? ''
        })
      }
    }
  }

  return rows.map((row) => {
    const idLot = typeof row['id_lot'] === 'string' ? row['id_lot'] : ''
    const batiment = typeof row['batiment'] === 'string' ? row['batiment'] : ''
    const idBail = typeof row['id_bail'] === 'string' ? row['id_bail'] : ''
    const geo =
      (idLot ? geoByLot.get(idLot) : undefined) ??
      (batiment ? geoByBatiment.get(batiment) : undefined)
    const contact = idBail ? contactsByBail.get(idBail) : undefined
    return {
      ...row,
      pierre_adresse: geo?.adresse ?? '',
      pierre_code_postal: geo?.code_postal ?? '',
      pierre_ville: geo?.ville ?? '',
      pierre_email: contact?.email ?? '',
      pierre_telephone: contact?.telephone ?? ''
    }
  })
}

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

const build_filters = (
  filters: Record<string, string[]>,
  joinedCarlFields: ReadonlySet<string>
): { where: string; params: string[] } => {
  const conditions: string[] = []
  const params: string[] = []

  for (const [column, values] of Object.entries(filters)) {
    const colSql = qualify_ticket_column(column, joinedCarlFields)
    if (values.length === 1) {
      conditions.push(`${colSql} = ?`)
      params.push(values[0]!)
    } else {
      conditions.push(`${colSql} IN (${values.map(() => '?').join(', ')})`)
      params.push(...values)
    }
  }

  return {
    where: conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '',
    params
  }
}

const merge_conditions = (
  columnFilters: { where: string; params: string[] },
  rules: { where: string; params: string[] }
): { conditions: string[]; params: string[] } => {
  const filtersCond = columnFilters.where.replace(/^WHERE\s+/i, '')
  const rulesCond = rules.where.replace(/^WHERE\s+/i, '')
  const conditions = [filtersCond, rulesCond].filter((c) => c.length > 0)
  return {
    conditions,
    params: [...columnFilters.params, ...rules.params]
  }
}

const normalize_facet_value = (value: unknown): string => {
  if (typeof value === 'string') return value
  if (typeof value === 'number' || typeof value === 'boolean' || typeof value === 'bigint') {
    return String(value)
  }
  return ''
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

const project_ticket_rows = (
  paged: Record<string, unknown>[],
  validBuckets: ReadonlySet<string>
): Record<string, unknown>[] =>
  paged.map((row) => {
    const { _total: _ignored, _case_bucket: rawBucket, _case_tags: rawTags, ...rest } = row
    const bucket =
      typeof rawBucket === 'string' && validBuckets.has(rawBucket)
        ? rawBucket
        : DEFAULT_TICKET_BUCKET
    return {
      ...rest,
      pierre_bucket: bucket,
      pierre_tags: parse_ticket_tags(rawTags)
    }
  })

const compute_bucket_counts = (
  db: Database,
  buckets: { ids: Set<string>; sql: string },
  hasCases: boolean,
  carlJoin: string,
  baseConditions: readonly string[],
  baseParams: readonly (string | number)[]
): Record<string, number> => {
  const counts: Record<string, number> = {}
  for (const id of buckets.ids) counts[id] = 0
  if (!(DEFAULT_TICKET_BUCKET in counts)) counts[DEFAULT_TICKET_BUCKET] = 0

  const baseWhere = baseConditions.length > 0 ? `WHERE ${baseConditions.join(' AND ')}` : ''
  if (!hasCases) {
    const total =
      db
        .query<{ n: number }, (string | number)[]>(
          `SELECT COUNT(*) AS n FROM reclamations ${carlJoin} ${baseWhere}`
        )
        .get(...baseParams)?.n ?? 0
    counts[DEFAULT_TICKET_BUCKET] = total
    return counts
  }

  const rows = db
    .query<{ bucket_id: string; n: number }, (string | number)[]>(
      `WITH ${case_states_cte('reclamations')}
       SELECT
         CASE
           WHEN c.etape IS NOT NULL AND c.etape IN (${buckets.sql}) THEN c.etape
           ELSE '${DEFAULT_TICKET_BUCKET}'
         END AS bucket_id,
         COUNT(*) AS n
       FROM reclamations
       ${carlJoin}
       LEFT JOIN case_states c ON c.id_dossier = reclamations.id_reclamation
       ${baseWhere}
       GROUP BY bucket_id`
    )
    .all(...baseParams)
  for (const row of rows) {
    counts[row.bucket_id] = Number(row.n)
  }
  return counts
}

/**
 * Lists tickets from `datastore.sqlite` with optional filters, CARL join, and pagination.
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

  const { columns, joinedCarlFields } = get_table_columns(db)
  assert_core_columns(columns)
  const names = column_names(columns)
  const buckets = ticketBuckets()
  if (input.bucket && !buckets.ids.has(input.bucket)) {
    throw new TicketsQueryError('invalid ticket bucket')
  }

  validate_filters(input.filters, names)
  const sort = resolve_sort(input.sort, names)
  const filtersWhere = build_filters(input.filters, joinedCarlFields)
  const rulesWhere =
    input.filter_rules && input.filter_rules.length > 0
      ? buildTicketFiltersWhere(input.filter_rules, names, (col) =>
          qualify_ticket_column(col, joinedCarlFields)
        )
      : { where: '', params: [] as string[] }
  const merged = merge_conditions(filtersWhere, rulesWhere)
  const { column, direction } = parse_sort(sort)
  const hasCases = sqlite_table_exists(db, 'activites')
  const carlJoin =
    joinedCarlFields.size > 0
      ? "LEFT JOIN model_qualifications q ON q.model = 'carl' AND q.item_id = reclamations.id_reclamation"
      : ''
  const carlSelect =
    joinedCarlFields.size > 0
      ? `, ${[...joinedCarlFields].map((field) => `json_extract(q.output, '$.${field}') AS "${field}"`).join(', ')}`
      : ''

  const bucket_counts = compute_bucket_counts(
    db,
    buckets,
    hasCases,
    carlJoin,
    merged.conditions,
    merged.params
  )

  const withPrefix = hasCases ? `WITH ${case_states_cte('reclamations')}\n` : ''
  let fromClause: string
  let selectCaseCols: string
  const conditions = [...merged.conditions]
  const params: Array<string | number> = [...merged.params]

  if (input.bucket && input.bucket !== DEFAULT_TICKET_BUCKET) {
    if (!hasCases) {
      const empty: TicketsListResult = {
        data: [],
        meta: { ...empty_meta(input.limit, input.offset, columns), bucket_counts }
      }
      setBoundedTickets(cache.lists, cacheKey, empty)
      return empty
    }
    fromClause = `FROM case_states c
      INNER JOIN reclamations ON reclamations.id_reclamation = c.id_dossier
      ${carlJoin}`
    selectCaseCols = 'c.etape AS _case_bucket, c.etiquettes AS _case_tags'
    conditions.unshift(`c.etape IS NOT NULL AND c.etape = ?`)
    params.unshift(input.bucket)
  } else if (hasCases) {
    fromClause = `FROM reclamations
      ${carlJoin}
      LEFT JOIN case_states c ON c.id_dossier = reclamations.id_reclamation`
    selectCaseCols = 'c.etape AS _case_bucket, c.etiquettes AS _case_tags'
    if (input.bucket === DEFAULT_TICKET_BUCKET) {
      conditions.push(`(c.etape IS NULL OR c.etape = ? OR c.etape NOT IN (${buckets.sql}))`)
      params.push(DEFAULT_TICKET_BUCKET)
    }
  } else {
    fromClause = `FROM reclamations ${carlJoin}`
    selectCaseCols = 'NULL AS _case_bucket, NULL AS _case_tags'
  }

  const where = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : ''
  const orderCol = qualify_ticket_column(column, joinedCarlFields)
  const paged = db
    .query<Record<string, unknown>, (string | number)[]>(
      `${withPrefix}SELECT reclamations.*${carlSelect}, ${selectCaseCols}, COUNT(*) OVER () AS _total
       ${fromClause}
       ${where}
       ORDER BY ${orderCol} ${direction}
       LIMIT ? OFFSET ?`
    )
    .all(...params, input.limit, input.offset)

  const total =
    paged.length > 0
      ? Number(paged[0]!['_total'])
      : db
          .query<{ n: number }, (string | number)[]>(
            `${withPrefix}SELECT COUNT(*) AS n ${fromClause} ${where}`
          )
          .get(...params)!.n

  const rows = hydrate_ticket_context(db, project_ticket_rows(paged, buckets.ids))
  const result: TicketsListResult = {
    data: rows,
    meta: {
      total,
      limit: input.limit,
      offset: input.offset,
      columns,
      defaultSort: DEFAULT_TICKETS_SORT,
      bucket_counts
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

  const { columns, joinedCarlFields } = get_table_columns(db)
  assert_core_columns(columns)
  const names = column_names(columns)

  if (!names.has(input.column)) {
    throw new TicketsQueryError('invalid filter column')
  }

  const colSql = qualify_ticket_column(input.column, joinedCarlFields)
  const fromSql = joinedCarlFields.has(input.column)
    ? "FROM reclamations LEFT JOIN model_qualifications q ON q.model = 'carl' AND q.item_id = reclamations.id_reclamation"
    : 'FROM reclamations'

  const total =
    db.query<{ n: number }, []>(`SELECT COUNT(DISTINCT ${colSql}) as n ${fromSql}`).get()?.n ?? 0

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
    ? `WHERE ${colSql} IS NOT NULL AND LOWER(CAST(${colSql} AS TEXT)) LIKE LOWER(?)`
    : ''
  const params = q ? [`${q}%`] : []
  const limitClause = !filterable ? ` LIMIT ${MAX_COLUMN_FACET_SEARCH_RESULTS}` : ''

  const rows = db
    .query<{ value: unknown }, string[]>(
      `SELECT DISTINCT ${colSql} as value ${fromSql} ${where} ORDER BY ${colSql} ASC${limitClause}`
    )
    .all(...params)

  const values = rows.map(({ value }) => normalize_facet_value(value))
  const result: TicketsFacetsResult = { column: input.column, values, total, filterable }
  setBoundedTickets(cache.facets, cacheKey, result)
  return result
}
