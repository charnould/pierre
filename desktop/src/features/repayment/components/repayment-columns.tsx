import type { ColumnDef } from '@tanstack/react-table'

import {
  BoardSelectionCell,
  BoardSelectionHeaderCell
} from '@/shared/components/board/board-selection'
import { ClientColumnHeader } from '@/shared/components/table/client-column-header'
import type {
  AnyPierreColumn,
  AnyPierreTable
} from '@/shared/components/table/column-header-popover'
import type { PierreTableFeatures } from '@/shared/components/table/table-features'
import { formatOrgCollaboratorLabel } from '@/shared/lib/org-users-cache'
import type { ColumnFilters, ColumnValuesConfig } from '@/shared/lib/ui-settings/tickets-table'

import type { TenantRepaymentRow } from '../lib/classify-tenants'
import { formatRepaymentDateIso } from '../lib/format-repayment'
import { getRepaymentActionMeta } from '../lib/repayment-action'
import type { RepaymentBucketId } from '../lib/repayment-bucket'
import {
  collectFilterFacets,
  formatRepaymentFacetLabel,
  isRepaymentColorizableColumn,
  isRepaymentFilterableColumn
} from '../lib/repayment-column-filters'
import type { TenantLastAction } from '../lib/repayment-last-action'
import type { RepaymentRowSignal } from '../lib/repayment-row-signal'
import {
  DEFAULT_LEDGER_COLUMN_WIDTH,
  DEFAULT_REPAYMENT_COLUMN_SIZING,
  isRepaymentNumericColumn,
  isRepaymentUiColumnId,
  LOCKED_REPAYMENT_COLUMN_IDS,
  type RepaymentColumnId
} from '../lib/repayment-table-columns'
import { daysSinceToday } from '../lib/repayment-timeline-days'
import {
  DebtAmountCell,
  DebtRentRatioCell,
  RepaymentActionCell,
  RepaymentBucketCell,
  RepaymentCellValue,
  RepaymentGestionnaireCell
} from './repayment-cells'

const LOCKED_IDS = new Set<string>(LOCKED_REPAYMENT_COLUMN_IDS)

type BuildOptions = {
  allRows: TenantRepaymentRow[]
  activeColumnIds: RepaymentColumnId[]
  visibleRowIds?: readonly string[]
  columnFilters?: ColumnFilters
  onColumnFiltersChange?: (filters: ColumnFilters) => void
  columnValues?: ColumnValuesConfig
  onColumnValuesChange?: (
    updater: ColumnValuesConfig | ((prev: ColumnValuesConfig | undefined) => ColumnValuesConfig)
  ) => void
  getBucket?: (row: TenantRepaymentRow) => RepaymentBucketId
  getLastAction?: (row: TenantRepaymentRow) => TenantLastAction | null
  getRowSignal?: (row: TenantRepaymentRow) => RepaymentRowSignal | null
}

export function buildRepaymentColumns(
  options: BuildOptions
): ColumnDef<PierreTableFeatures, TenantRepaymentRow>[] {
  const { columnValues, onColumnValuesChange, allRows, activeColumnIds } = options
  const activeSet = new Set(activeColumnIds)

  const header = (column: AnyPierreColumn, table: AnyPierreTable, columnId: RepaymentColumnId) => (
    <ClientColumnHeader
      column={column}
      table={table}
      columnId={columnId}
      lockedColumnIds={LOCKED_IDS}
      columnFilters={options.columnFilters}
      onColumnFiltersChange={options.onColumnFiltersChange}
      enableFacets={isRepaymentFilterableColumn(columnId)}
      collectFacets={() =>
        collectFilterFacets(columnId, allRows, {
          getBucket: options.getBucket,
          getLastAction: options.getLastAction
        })
      }
      formatFacetLabel={(value) => formatRepaymentFacetLabel(columnId, value)}
      isCollaborator={columnId === 'gestionnaire'}
      enableColorize={isRepaymentColorizableColumn(columnId)}
      columnValues={columnValues}
      onColumnValuesChange={onColumnValuesChange}
    />
  )

  const uiColumns: ColumnDef<PierreTableFeatures, TenantRepaymentRow>[] = [
    {
      id: 'selection',
      header: () => <BoardSelectionHeaderCell visibleIds={options.visibleRowIds ?? []} />,
      cell: ({ row }) => {
        const tenant = row.original
        return (
          <BoardSelectionCell
            id={tenant.id_bail}
            label={`Sélectionner le dossier ${tenant.id_client} · ${tenant.id_bail}`}
            unread={Boolean(options.getRowSignal?.(tenant)?.hasUnread)}
          />
        )
      },
      enableSorting: false,
      enableHiding: false,
      enableResizing: false,
      enablePinning: false,
      minSize: DEFAULT_REPAYMENT_COLUMN_SIZING.selection,
      maxSize: DEFAULT_REPAYMENT_COLUMN_SIZING.selection,
      size: DEFAULT_REPAYMENT_COLUMN_SIZING.selection
    },
    {
      id: 'bucket',
      accessorFn: (row) => options.getBucket?.(row) ?? '',
      header: ({ column, table }) =>
        header(column as AnyPierreColumn, table as AnyPierreTable, 'bucket'),
      cell: ({ row }) => {
        const getBucket = options.getBucket
        if (!getBucket) return <span>—</span>

        return <RepaymentBucketCell value={getBucket(row.original)} columnValues={columnValues} />
      },
      enableSorting: Boolean(options.getBucket),
      sortFn: 'text',
      enableHiding: false,
      enablePinning: true,
      size: DEFAULT_REPAYMENT_COLUMN_SIZING.bucket
    },
    {
      id: 'derniere_action_realisee',
      accessorFn: (row) => {
        const last = options.getLastAction?.(row)
        return last ? getRepaymentActionMeta(last.action).label : ''
      },
      header: ({ column, table }) =>
        header(column as AnyPierreColumn, table as AnyPierreTable, 'derniere_action_realisee'),
      cell: ({ row }) => {
        const last = options.getLastAction?.(row.original)
        if (!last) return <span>—</span>
        return <RepaymentActionCell action={last.action} columnValues={columnValues} />
      },
      enableSorting: Boolean(options.getLastAction),
      sortFn: 'text',
      enablePinning: true,
      size: DEFAULT_REPAYMENT_COLUMN_SIZING.derniere_action_realisee
    },
    {
      id: 'date_derniere_action_realisee',
      accessorFn: (row) => {
        const last = options.getLastAction?.(row)
        if (!last) return -1
        return daysSinceToday(last.date)
      },
      header: ({ column, table }) =>
        header(column as AnyPierreColumn, table as AnyPierreTable, 'date_derniere_action_realisee'),
      cell: ({ row }) => {
        const last = options.getLastAction?.(row.original)
        if (!last) {
          return <span className="block truncate tabular-nums">—</span>
        }
        const days = daysSinceToday(last.date)
        return (
          <span className="block truncate tabular-nums">
            {formatRepaymentDateIso(last.date)}
            <span className="text-muted-foreground"> · {days}j.</span>
          </span>
        )
      },
      enableSorting: Boolean(options.getLastAction),
      sortFn: 'basic',
      enablePinning: true,
      size: DEFAULT_REPAYMENT_COLUMN_SIZING.date_derniere_action_realisee
    }
  ]

  const ledgerColumnIds = activeColumnIds.filter((id) => !isRepaymentUiColumnId(id))

  const ledgerColumns: ColumnDef<PierreTableFeatures, TenantRepaymentRow>[] = ledgerColumnIds.map(
    (columnId) => {
      if (columnId === 'solde_locataire') {
        return {
          id: columnId,
          accessorKey: columnId,
          header: ({ column, table }) =>
            header(column as AnyPierreColumn, table as AnyPierreTable, columnId),
          cell: ({ getValue }) => (
            <DebtAmountCell amount={Number(getValue() ?? 0)} className="block font-medium" />
          ),
          enableSorting: true,
          enablePinning: true,
          sortFn: 'basic',
          size: DEFAULT_REPAYMENT_COLUMN_SIZING.solde_locataire
        }
      }

      if (columnId === 'ratio_dette_loyer') {
        return {
          id: columnId,
          accessorKey: columnId,
          header: ({ column, table }) =>
            header(column as AnyPierreColumn, table as AnyPierreTable, columnId),
          cell: ({ row }) => (
            <DebtRentRatioCell ratio={row.original.ratio_dette_loyer} columnValues={columnValues} />
          ),
          enableSorting: true,
          enablePinning: true,
          sortFn: 'basic',
          size: DEFAULT_REPAYMENT_COLUMN_SIZING.ratio_dette_loyer
        }
      }

      if (columnId === 'gestionnaire') {
        return {
          id: columnId,
          accessorFn: (row) => {
            const value = row['gestionnaire']
            if (typeof value !== 'string' || value === '') return ''
            return formatOrgCollaboratorLabel(value)
          },
          header: ({ column, table }) =>
            header(column as AnyPierreColumn, table as AnyPierreTable, columnId),
          cell: ({ row }) => {
            const raw = row.original['gestionnaire']
            const identity = typeof raw === 'string' ? raw : ''
            return <RepaymentGestionnaireCell identity={identity} />
          },
          enableSorting: true,
          enablePinning: true,
          sortFn: 'alphanumeric',
          size: DEFAULT_REPAYMENT_COLUMN_SIZING.gestionnaire
        }
      }

      const numeric = isRepaymentNumericColumn(columnId)
      return {
        id: columnId,
        accessorKey: columnId,
        header: ({ column, table }) =>
          header(column as AnyPierreColumn, table as AnyPierreTable, columnId),
        cell: ({ getValue }) => (
          <RepaymentCellValue
            column={columnId}
            value={getValue()}
            columnValues={columnValues}
            numeric={numeric}
            className={numeric ? 'block' : undefined}
          />
        ),
        enableSorting: true,
        enablePinning: true,
        sortFn: numeric ? 'basic' : 'alphanumeric',
        size: DEFAULT_REPAYMENT_COLUMN_SIZING[columnId] ?? DEFAULT_LEDGER_COLUMN_WIDTH
      }
    }
  )

  return [...uiColumns, ...ledgerColumns].filter((column) =>
    activeSet.has(column.id as RepaymentColumnId)
  )
}
