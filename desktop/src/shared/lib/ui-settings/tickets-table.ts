import { isUiSettingsRecord } from './insurance'

export const TICKETS_PAGE_SIZE = 150
export const TICKET_TABLE_SELECTION_COLUMN_ID = '__selection__'
export const TICKET_TABLE_SELECTION_COLUMN_WIDTH = 44
export const DEFAULT_PINNED_COLUMNS = ['id_reclamation'] as const

const SYSTEM_COLS = new Set<string>([TICKET_TABLE_SELECTION_COLUMN_ID])
const CORE_ORDER = ['id_reclamation', 'id_bail', 'id_lot'] as const
const HEX_COLOR = /^#([0-9A-Fa-f]{3}|[0-9A-Fa-f]{6}|[0-9A-Fa-f]{8})$/
const DEFAULT_BADGE: Required<ColumnValueBadgeDefaults> = {
  fontWeight: 500,
  textColor: '#FFFFFF'
}

export type ColumnFilters = Record<string, string[]>
export type ColumnVisibilityState = Record<string, boolean>
export type ColumnValueBadgeDefaults = {
  fontWeight?: number
  textColor?: string
}
export type ColumnValueStyle = { bgColor: string; textColor: string }
export type ColumnValuesConfig = Record<string, Record<string, ColumnValueStyle>>
export type TicketValueDisplay = {
  text: string
  badgeStyle?: { background: string; color: string; fontWeight?: number }
}

export function facetFilterUnavailableMessage(n: number): string {
  return `Cette colonne compte ${n} valeurs distinctes. Saisissez une recherche pour filtrer.`
}
export function isTicketTableSystemColumn(id: string): boolean {
  return SYSTEM_COLS.has(id)
}
export function ticketServerSort(sort?: { id: string; desc: boolean }): string | undefined {
  return !sort || isTicketTableSystemColumn(sort.id)
    ? undefined
    : sort.desc
      ? `-${sort.id}`
      : sort.id
}
export function stripTicketTableSystemColumns(ids: string[]): string[] {
  return ids.filter((id) => !isTicketTableSystemColumn(id))
}
export function stripTicketTableSystemColumnWidths(
  w: Record<string, number>
): Record<string, number> {
  return Object.fromEntries(Object.entries(w).filter(([id]) => !isTicketTableSystemColumn(id)))
}
export function ticketTableSystemColumnSizing(): Record<string, number> {
  return {
    [TICKET_TABLE_SELECTION_COLUMN_ID]: TICKET_TABLE_SELECTION_COLUMN_WIDTH
  }
}

function parseStringArray(value: unknown): string[] | undefined {
  if (!Array.isArray(value)) return undefined
  const items = value.filter((x): x is string => typeof x === 'string' && x.trim().length > 0)
  return items.length > 0 ? items : undefined
}
export const parseColumnOrder = parseStringArray
export const parseHiddenColumns = parseStringArray
export const parsePinnedColumns = parseStringArray

export function parseColumnWidths(value: unknown): Record<string, number> | undefined {
  if (!isUiSettingsRecord(value)) return undefined
  const out: Record<string, number> = {}
  for (const [k, raw] of Object.entries(value)) {
    const n = typeof raw === 'number' ? raw : Number(raw)
    if (Number.isInteger(n) && n >= 60 && n <= 800) out[k] = n
  }
  return Object.keys(out).length > 0 ? out : undefined
}

export function resolveColumnWidth(saved: number | undefined, fallback: number): number {
  return saved ?? fallback
}

export function parseColumnFilters(value: unknown): ColumnFilters | undefined {
  if (!isUiSettingsRecord(value)) return undefined
  const out: ColumnFilters = {}
  for (const [k, raw] of Object.entries(value)) {
    if (!Array.isArray(raw)) continue
    const vals = raw.filter((v): v is string => typeof v === 'string')
    if (vals.length > 0) out[k] = vals
  }
  return Object.keys(out).length > 0 ? out : undefined
}

export function resolveColumnOrder(schema: string[], userOrder?: string[]): string[] {
  const schemaSet = new Set(schema)
  const ordered = (userOrder?.length ? userOrder : CORE_ORDER).filter((n) => schemaSet.has(n))
  const orderedSet = new Set(ordered)
  return [...ordered, ...schema.filter((n) => !orderedSet.has(n))]
}

export function resolveVisibleColumnNames(
  schema: string[],
  opts?: { columnOrder?: string[]; hiddenColumns?: string[] }
): string[] {
  const hidden = new Set(opts?.hiddenColumns ?? [])
  return resolveColumnOrder(schema, opts?.columnOrder).filter((n) => !hidden.has(n))
}

export function hiddenColumnsToColumnVisibility(
  schema: string[],
  hidden: string[]
): ColumnVisibilityState {
  const set = new Set(hidden)
  return Object.fromEntries(schema.map((n) => [n, !set.has(n)]))
}
export function columnVisibilityToHiddenColumns(
  schema: string[],
  vis: ColumnVisibilityState
): string[] {
  return schema.filter((n) => vis[n] === false)
}
export function resolveUnpinnedColumnOrder(full: string[], pinned: string[]): string[] {
  const set = new Set(pinned)
  return full.filter((n) => !set.has(n))
}
export function mergeFullColumnOrder(pinned: string[], unpinned: string[]): string[] {
  return [...pinned, ...unpinned]
}
export function resolvePinnedColumns(visible: string[], userPinned?: string[] | null): string[] {
  const set = new Set(userPinned === undefined ? DEFAULT_PINNED_COLUMNS : userPinned)
  return visible.filter((n) => set.has(n))
}

export function filtersToQueryParams(filters?: ColumnFilters): Record<string, string[]> {
  return Object.fromEntries(Object.entries(filters ?? {}).filter(([, v]) => v.length > 0))
}
export function sanitizeColumnFilters(
  filters: ColumnFilters | undefined,
  schema: string[]
): ColumnFilters {
  const allowed = new Set(schema)
  return Object.fromEntries(
    Object.entries(filters ?? {}).filter(([k, v]) => allowed.has(k) && v.length > 0)
  )
}
export function areColumnFiltersEqual(a: ColumnFilters, b: ColumnFilters): boolean {
  const keys = Object.keys(a)
  return (
    keys.length === Object.keys(b).length &&
    keys.every((k) => {
      const av = a[k]
      const bv = b[k]
      return Boolean(av && bv) && av!.length === bv!.length && av!.every((v, i) => v === bv![i])
    })
  )
}
export function hasActiveColumnFilters(filters?: ColumnFilters): boolean {
  return Object.values(filters ?? {}).some((v) => v.length > 0)
}
export function clearAllColumnFilters(): ColumnFilters {
  return {}
}
export function formatFacetLabel(value: string): string {
  return value === '' ? '(vide)' : value
}

export function parseBadgeFontWeight(v: unknown): number | undefined {
  return typeof v === 'number' && Number.isFinite(v) && v >= 100 && v <= 900
    ? Math.round(v / 100) * 100
    : undefined
}
export function parseHexColor(v: unknown): string | undefined {
  if (typeof v !== 'string') return undefined
  const t = v.trim()
  return HEX_COLOR.test(t) ? t : undefined
}
export function parseColumnValueBadgeDefaults(v: unknown): ColumnValueBadgeDefaults | undefined {
  if (!isUiSettingsRecord(v)) return undefined
  const fontWeight = parseBadgeFontWeight(v['fontWeight'])
  const textColor = parseHexColor(v['textColor'])
  return fontWeight || textColor
    ? { ...(fontWeight && { fontWeight }), ...(textColor && { textColor }) }
    : undefined
}
export function resolveColumnValueBadgeDefaults(
  d?: ColumnValueBadgeDefaults
): Required<ColumnValueBadgeDefaults> {
  return {
    fontWeight: d?.fontWeight ?? DEFAULT_BADGE.fontWeight,
    textColor: d?.textColor ?? DEFAULT_BADGE.textColor
  }
}
export function columnValueStyleToBadge(
  style: ColumnValueStyle,
  defaults: Required<ColumnValueBadgeDefaults>
): NonNullable<TicketValueDisplay['badgeStyle']> {
  return {
    background: style.bgColor,
    color: style.textColor,
    fontWeight: defaults.fontWeight
  }
}

export function normalizeColumnValueKey(value: string): string {
  return value.trim().normalize('NFC')
}

export function lookupNormalized<T>(
  record: Record<string, T> | undefined,
  key: string
): T | undefined {
  if (!record) return undefined
  const norm = normalizeColumnValueKey(key)
  if (record[norm] !== undefined) return record[norm]
  if (record[key] !== undefined) return record[key]
  const lower = norm.toLowerCase()
  return Object.entries(record).find(
    ([k]) => normalizeColumnValueKey(k).toLowerCase() === lower
  )?.[1]
}

export function findColumnValueStyle(
  columnValues: ColumnValuesConfig | undefined,
  column: string,
  valueKey: string
): ColumnValueStyle | undefined {
  return lookupNormalized(lookupNormalized(columnValues, column), valueKey)
}

export function parseColumnValues(value: unknown): ColumnValuesConfig | undefined {
  if (!isUiSettingsRecord(value)) return undefined
  const config: ColumnValuesConfig = {}
  for (const [column, rawValues] of Object.entries(value)) {
    if (!isUiSettingsRecord(rawValues)) continue
    const values: Record<string, ColumnValueStyle> = {}
    for (const [rawKey, rawStyle] of Object.entries(rawValues)) {
      if (!isUiSettingsRecord(rawStyle)) continue
      const bgColor = parseHexColor(rawStyle['bgColor'])
      const textColor = parseHexColor(rawStyle['textColor'])
      if (bgColor && textColor) values[normalizeColumnValueKey(rawKey)] = { bgColor, textColor }
    }
    if (Object.keys(values).length > 0) config[normalizeColumnValueKey(column)] = values
  }
  return Object.keys(config).length > 0 ? config : undefined
}

export function resolveTicketValueDisplay(
  column: string,
  value: unknown,
  columnValues?: ColumnValuesConfig,
  badgeDefaults?: ColumnValueBadgeDefaults
): TicketValueDisplay {
  const raw =
    typeof value === 'string'
      ? value
      : typeof value === 'number' || typeof value === 'boolean'
        ? String(value)
        : ''
  if (raw === '') return { text: '—' }
  const style = findColumnValueStyle(columnValues, column, normalizeColumnValueKey(raw))
  return style
    ? {
        text: raw,
        badgeStyle: columnValueStyleToBadge(style, resolveColumnValueBadgeDefaults(badgeDefaults))
      }
    : { text: raw }
}
