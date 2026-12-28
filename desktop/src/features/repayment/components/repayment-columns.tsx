import type { ColumnDef } from '@tanstack/react-table'

import { CollaboratorChip } from '@/shared/components/inspector/collaborator-chip'
import {
  type BoardColumnOverride,
  buildBoardColumns
} from '@/shared/components/table/build-board-columns'
import { TableCellValue } from '@/shared/components/table/table-cell-value'
import type { PierreTableFeatures } from '@/shared/components/table/table-features'
import { Badge } from '@/shared/components/ui/badge'
import { formatEuro } from '@/shared/lib/format-fr'
import { formatOrgCollaboratorLabel } from '@/shared/lib/org-users-cache'
import {
  type ColumnFilters,
  type ColumnValuesConfig,
  columnValueStyleToBadge,
  findColumnValueStyle,
  normalizeColumnValueKey,
  resolveColumnValueBadgeDefaults,
  resolveTicketValueDisplay
} from '@/shared/lib/ui-settings/tickets-table'
import { cn } from '@/shared/lib/utils'

import type { TenantRepaymentRow } from '../lib/classify-tenants'
import { formatDebtRentRatioMonths, formatRepaymentDateIso } from '../lib/format-repayment'
import { daysSinceToday } from '../lib/ledger-date'
import { getRepaymentActionMeta, type RepaymentActionId } from '../lib/repayment-action'
import type { RepaymentBucketId } from '../lib/repayment-bucket'
import {
  collectFilterFacets,
  DEFAULT_LEDGER_COLUMN_WIDTH,
  DEFAULT_REPAYMENT_COLUMN_SIZING,
  formatRepaymentFacetLabel,
  isRepaymentColorizableColumn,
  isRepaymentFilterableColumn,
  isRepaymentNumericColumn,
  LOCKED_REPAYMENT_COLUMN_IDS,
  type RepaymentColumnId,
  type TenantLastAction
} from '../lib/repayment-table-columns'

const LOCKED_IDS = new Set<string>(LOCKED_REPAYMENT_COLUMN_IDS)

export function RepaymentActionBadge({
  action,
  columnValues,
  className
}: {
  action: RepaymentActionId
  columnValues?: ColumnValuesConfig
  className?: string
}) {
  const { label } = getRepaymentActionMeta(action)
  const style = findColumnValueStyle(
    columnValues,
    'derniere_action_realisee',
    normalizeColumnValueKey(label)
  )
  return style ? (
    <TableCellValue
      display={{
        text: label,
        badgeStyle: columnValueStyleToBadge(style, resolveColumnValueBadgeDefaults())
      }}
      className={className}
    />
  ) : (
    <Badge variant="outline" className={cn('max-w-full min-w-0', className)}>
      <span className="truncate">{label}</span>
    </Badge>
  )
}

export function buildRepaymentColumns(opts: {
  allRows: TenantRepaymentRow[]
  activeColumnIds: RepaymentColumnId[]
  visibleRowIds?: readonly string[]
  unreadIds?: ReadonlySet<string>
  columnFilters?: ColumnFilters
  onColumnFiltersChange?: (filters: ColumnFilters) => void
  columnValues?: ColumnValuesConfig
  onColumnValuesChange?: (
    u: ColumnValuesConfig | ((prev: ColumnValuesConfig | undefined) => ColumnValuesConfig)
  ) => void
  getBucket?: (row: TenantRepaymentRow) => RepaymentBucketId
  getLastAction?: (row: TenantRepaymentRow) => TenantLastAction | null
}): ColumnDef<PierreTableFeatures, TenantRepaymentRow>[] {
  const { allRows, activeColumnIds, columnValues, getBucket, getLastAction } = opts
  const dataIds = activeColumnIds.filter((id) => id !== 'selection')

  const overrides: Record<string, BoardColumnOverride<TenantRepaymentRow>> = {
    derniere_action_realisee: {
      enableSorting: Boolean(getLastAction),
      accessorFn: (r) =>
        getLastAction?.(r) ? getRepaymentActionMeta(getLastAction(r)!.action).label : '',
      cell: (r) =>
        getLastAction?.(r) ? (
          <RepaymentActionBadge
            action={getLastAction(r)!.action}
            columnValues={columnValues}
            className="max-w-full"
          />
        ) : (
          <span>—</span>
        )
    },
    date_derniere_action_realisee: {
      enableSorting: Boolean(getLastAction),
      accessorFn: (r) => (getLastAction?.(r) ? daysSinceToday(getLastAction(r)!.date) : -1),
      formatFacetLabel: (v) => formatRepaymentFacetLabel('date_derniere_action_realisee', v),
      cell: (r) => {
        const last = getLastAction?.(r)
        return last ? (
          <span className="block truncate tabular-nums">
            {formatRepaymentDateIso(last.date)}
            <span className="text-muted-foreground"> · {daysSinceToday(last.date)}j.</span>
          </span>
        ) : (
          <span className="block truncate tabular-nums">—</span>
        )
      }
    },
    solde_locataire: {
      numeric: true,
      enableColorize: false,
      cell: (r) => (
        <span className="block truncate font-medium tabular-nums">
          {r.solde_locataire > 0 ? formatEuro(r.solde_locataire) : '—'}
        </span>
      )
    },
    ratio_dette_loyer: {
      numeric: true,
      cell: (r) =>
        r.ratio_dette_loyer != null && r.ratio_dette_loyer > 0 ? (
          <TableCellValue
            display={resolveTicketValueDisplay(
              'ratio_dette_loyer',
              formatDebtRentRatioMonths(r.ratio_dette_loyer),
              columnValues
            )}
            numeric
          />
        ) : (
          <span className="text-muted-foreground truncate tabular-nums">—</span>
        )
    },
    gestionnaire: {
      isCollaborator: true,
      accessorFn: (r) =>
        typeof r['gestionnaire'] === 'string' && r['gestionnaire']
          ? formatOrgCollaboratorLabel(r['gestionnaire'])
          : '',
      cell: (r) =>
        typeof r['gestionnaire'] === 'string' && r['gestionnaire'] ? (
          <CollaboratorChip
            identity={r['gestionnaire']}
            title={r['gestionnaire'].includes('@') ? r['gestionnaire'] : undefined}
            className="max-w-full"
          />
        ) : (
          <span>—</span>
        )
    }
  }

  for (const id of dataIds) {
    overrides[id] ??= {
      size: DEFAULT_REPAYMENT_COLUMN_SIZING[id] ?? DEFAULT_LEDGER_COLUMN_WIDTH,
      numeric: isRepaymentNumericColumn(id),
      enableFacets: isRepaymentFilterableColumn(id),
      enableColorize: isRepaymentColorizableColumn(id)
    }
  }

  return buildBoardColumns<TenantRepaymentRow>({
    columnIds: dataIds,
    visibleIds: opts.visibleRowIds ?? [],
    getRowId: (r) => r.id_bail,
    selectionLabel: (r) => `Sélectionner le dossier ${r.id_client} · ${r.id_bail}`,
    unreadIds: opts.unreadIds,
    defaultSizing: DEFAULT_REPAYMENT_COLUMN_SIZING,
    lockedColumnIds: LOCKED_IDS,
    columnFilters: opts.columnFilters,
    onColumnFiltersChange: opts.onColumnFiltersChange,
    columnValues,
    onColumnValuesChange: opts.onColumnValuesChange,
    collectFacets: (id) => collectFilterFacets(id, allRows, { getBucket, getLastAction }),
    overrides
  }).map((col) => ({ ...col, enablePinning: col.id !== 'selection' }))
}
