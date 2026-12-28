import type { LedgerColumnMeta, LedgerRow } from '@pierre/shared/ledger'
import type { ColumnSizingState, SortingState } from '@tanstack/react-table'

import {
  collectBoardFacetValues,
  filterBoardRows
} from '@/shared/hooks/use-board-table-preferences'
import { formatEuro } from '@/shared/lib/format-fr'
import { formatOrgCollaboratorLabel } from '@/shared/lib/org-users-cache'
import { type ColumnFilters, formatFacetLabel } from '@/shared/lib/ui-settings/tickets-table'

import type { TenantRepaymentRow } from './classify-tenants'
import { formatDaysSinceLastAction, formatDebtRentRatioMonths } from './format-repayment'
import { daysSinceToday } from './ledger-date'
import { getRepaymentActionMeta, type RepaymentActionId } from './repayment-action'
import { getRepaymentBucketMeta, type RepaymentBucketId } from './repayment-bucket'

export type TenantLastAction = { action: RepaymentActionId; date: string }
const UI_COLS = [
  'selection',
  'bucket',
  'derniere_action_realisee',
  'date_derniere_action_realisee'
] as const
export type RepaymentUiColumnId = (typeof UI_COLS)[number]
export type RepaymentColumnId = RepaymentUiColumnId | (string & {})
export type RepaymentColumnFilterGetters = {
  getBucket?: (row: TenantRepaymentRow) => RepaymentBucketId
  getLastAction?: (row: TenantRepaymentRow) => TenantLastAction | null
}

export const LOCKED_REPAYMENT_COLUMN_IDS = [
  'selection'
] as const satisfies readonly RepaymentUiColumnId[]
export const DEFAULT_REPAYMENT_PINNED_COLUMNS = ['id_bail'] as const
export const ALWAYS_HIDDEN_REPAYMENT_COLUMN_IDS = new Set(['bucket', 'statut', 'evolution_solde'])
export const CORE_REPAYMENT_LEDGER_COLUMN_IDS = [
  'id_bail',
  'id_client',
  'solde_locataire',
  'ratio_dette_loyer',
  'email_status',
  'telephone_status',
  'gestionnaire'
] as const
export const DEFAULT_LEDGER_COLUMN_WIDTH = 120
export const DEFAULT_REPAYMENT_COLUMN_SIZING: ColumnSizingState = {
  selection: 44,
  bucket: 160,
  derniere_action_realisee: 200,
  date_derniere_action_realisee: 140,
  solde_locataire: 112,
  ratio_dette_loyer: 148,
  gestionnaire: 160
}

const UI_SET = new Set<string>(UI_COLS)
const NUMERIC = new Set(['solde_locataire', 'ratio_dette_loyer'])
const NON_FILTERABLE = new Set(['evolution_solde', 'alertes'])
const COLORIZABLE = new Set([
  'derniere_action_realisee',
  'bucket',
  'statut',
  'gestionnaire',
  'ratio_dette_loyer'
])

export function isRepaymentUiColumnId(id: string): id is RepaymentUiColumnId {
  return UI_SET.has(id)
}
export function isRepaymentNumericColumn(id: string) {
  return NUMERIC.has(id)
}
export function isRepaymentColumnId(
  id: string,
  ledger: readonly string[] = []
): id is RepaymentColumnId {
  return UI_SET.has(id) || ledger.includes(id)
}
export function ledgerColumnIdsFromMeta(meta?: LedgerColumnMeta[]) {
  return meta?.map((c) => c.name) ?? []
}
export function isRepaymentColorizableColumn(id: string) {
  return COLORIZABLE.has(id) || id.startsWith('id_')
}
export function isRepaymentFilterableColumn(id: string, active?: readonly string[]) {
  return !NON_FILTERABLE.has(id) && (!active || active.includes(id))
}
export function togglableRepaymentColumnIds(active: readonly string[]) {
  return active.filter((id) => id !== 'selection' && !ALWAYS_HIDDEN_REPAYMENT_COLUMN_IDS.has(id))
}

export function resolveRepaymentTableColumnIds(ledger: readonly string[]): string[] {
  const ordered = [
    ...LOCKED_REPAYMENT_COLUMN_IDS,
    ...CORE_REPAYMENT_LEDGER_COLUMN_IDS.filter((c) => ledger.includes(c)),
    ...UI_COLS,
    ...ledger
  ]
  return [...new Set(ordered)].filter((id) => !ALWAYS_HIDDEN_REPAYMENT_COLUMN_IDS.has(id))
}

export function pinLockedRepaymentColumns(order: readonly string[], active?: readonly string[]) {
  const set = active ? new Set(active) : null
  return [
    'selection',
    ...order.filter((id) => id !== 'selection' && (!set || set.has(id) || UI_SET.has(id)))
  ]
}

export function defaultRepaymentColumnSizing(ledger: readonly string[]): ColumnSizingState {
  return {
    ...Object.fromEntries(ledger.map((id) => [id, DEFAULT_LEDGER_COLUMN_WIDTH])),
    ...DEFAULT_REPAYMENT_COLUMN_SIZING
  }
}

export function cellValueForColumn(
  col: string,
  row: TenantRepaymentRow,
  g?: RepaymentColumnFilterGetters
): string {
  if (col === 'bucket') return g?.getBucket ? getRepaymentBucketMeta(g.getBucket(row)).label : ''
  if (col === 'derniere_action_realisee')
    return g?.getLastAction?.(row) ? getRepaymentActionMeta(g.getLastAction(row)!.action).label : ''
  if (col === 'ratio_dette_loyer')
    return row.ratio_dette_loyer != null && row.ratio_dette_loyer > 0
      ? formatDebtRentRatioMonths(row.ratio_dette_loyer)
      : ''
  if (col === 'gestionnaire')
    return typeof row['gestionnaire'] === 'string' && row['gestionnaire']
      ? formatOrgCollaboratorLabel(row['gestionnaire'])
      : ''
  const v = row[col]
  return typeof v === 'string' || typeof v === 'number' || typeof v === 'boolean' ? String(v) : ''
}

export function collectDistinctColumnValues(
  col: string,
  rows: TenantRepaymentRow[],
  g?: RepaymentColumnFilterGetters
) {
  return isRepaymentColorizableColumn(col)
    ? collectBoardFacetValues(rows, col, (r, c) => {
        const v = cellValueForColumn(c, r, g)
        return v ? [v] : []
      })
    : []
}

export function formatRepaymentFacetLabel(col: string, value: string) {
  return col === 'date_derniere_action_realisee' && Number.isFinite(Number(value))
    ? formatDaysSinceLastAction(Number(value))
    : formatFacetLabel(value)
}

function filterVal(r: TenantRepaymentRow, c: string, g?: RepaymentColumnFilterGetters): string[] {
  return c === 'date_derniere_action_realisee'
    ? [g?.getLastAction?.(r) ? String(daysSinceToday(g.getLastAction(r)!.date)) : '']
    : [c === 'solde_locataire' ? formatEuro(r.solde_locataire) : cellValueForColumn(c, r, g)]
}

export function collectFilterFacets(
  col: string,
  rows: TenantRepaymentRow[],
  g?: RepaymentColumnFilterGetters
) {
  return isRepaymentFilterableColumn(col)
    ? collectBoardFacetValues(rows, col, (r, c) => filterVal(r, c, g)).toSorted((a, b) =>
        formatRepaymentFacetLabel(col, a).localeCompare(formatRepaymentFacetLabel(col, b), 'fr')
      )
    : []
}

export function sanitizeRepaymentColumnFilters(
  filters?: ColumnFilters,
  active?: readonly string[]
): ColumnFilters {
  return Object.fromEntries(
    Object.entries(filters ?? {})
      .filter(([k]) => isRepaymentFilterableColumn(k, active))
      .map(([k, vals]) => [k, vals.filter((v): v is string => typeof v === 'string')] as const)
      .filter(([, vals]) => vals.length > 0)
  )
}

export function filterRepaymentRows(
  rows: TenantRepaymentRow[],
  filters: ColumnFilters,
  g?: RepaymentColumnFilterGetters,
  active?: readonly string[]
) {
  return filterBoardRows(rows, sanitizeRepaymentColumnFilters(filters, active), (r, c) =>
    filterVal(r, c, g)
  )
}

export function sanitizeColumnSorting(sorting?: SortingState): SortingState {
  return sorting?.[0]?.id && sorting[0].id !== 'evolution_solde'
    ? [{ id: sorting[0].id, desc: sorting[0].desc }]
    : []
}

export function mapLedgerRowToTenantRepaymentRow(row: LedgerRow): TenantRepaymentRow {
  function s(v: unknown) {
    return typeof v === 'string' || typeof v === 'number' || typeof v === 'boolean' ? String(v) : ''
  }
  const solde = Number(row['solde_locataire'])
  const ratio =
    row['ratio_dette_loyer'] == null || row['ratio_dette_loyer'] === ''
      ? null
      : Number(row['ratio_dette_loyer'])
  return {
    ...row,
    id_bail: s(row['id_bail']),
    id_client: s(row['id_client']),
    solde_locataire: Number.isFinite(solde) ? solde : 0,
    ratio_dette_loyer: ratio != null && Number.isFinite(ratio) ? ratio : null
  }
}
