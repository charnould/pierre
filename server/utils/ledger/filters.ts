import {
  DEFAULT_LEDGER_SORT,
  type LedgerColumnMeta,
  LedgerQueryError,
  RESERVED_LEDGER_QUERY_PARAMS
} from './schema'

export const buildOutputColumnSet = (columns: LedgerColumnMeta[]): Set<string> =>
  new Set(columns.map((column) => column.name))

export const parseSort = (sort: string): { column: string; direction: 'ASC' | 'DESC' } => {
  const desc = sort.startsWith('-')
  const column = desc ? sort.slice(1) : sort
  if (!column) throw new LedgerQueryError('invalid sort column')
  return { column, direction: desc ? 'DESC' : 'ASC' }
}

export const resolveSort = (sort: string | undefined, columns: Set<string>): string => {
  const resolved = sort ?? DEFAULT_LEDGER_SORT
  if (!columns.has(parseSort(resolved).column)) throw new LedgerQueryError('invalid sort column')
  return resolved
}

export const validateFilters = (filters: Record<string, string[]>, columns: Set<string>): void => {
  for (const key of Object.keys(filters)) {
    if (!columns.has(key)) throw new LedgerQueryError('invalid filter column')
    if (!Array.isArray(filters[key]) || filters[key].length === 0) {
      throw new LedgerQueryError('invalid filter value')
    }
  }
}

export const buildFilters = (
  filters: Record<string, string[]>
): { where: string; params: string[] } => {
  const conditions: string[] = []
  const params: string[] = []
  for (const [column, values] of Object.entries(filters)) {
    conditions.push(
      values.length === 1
        ? `"${column}" = ?`
        : `"${column}" IN (${values.map(() => '?').join(', ')})`
    )
    params.push(...values)
  }
  return { where: conditions.length ? `WHERE ${conditions.join(' AND ')}` : '', params }
}

export const normalizeFacetValue = (value: unknown): string => {
  if (typeof value === 'string') return value
  if (typeof value === 'number' || typeof value === 'boolean' || typeof value === 'bigint') {
    return String(value)
  }
  return ''
}

export const parseLedgerFilters = (
  params: URLSearchParams,
  reserved = new Set<string>(RESERVED_LEDGER_QUERY_PARAMS)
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
