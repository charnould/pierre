import type { ColumnDef } from '@tanstack/react-table'
import type { ReactNode } from 'react'

import {
  BoardSelectionCell,
  BoardSelectionHeaderCell
} from '@/shared/components/board/board-selection'
import { ClientColumnHeader } from '@/shared/components/table/client-column-header'
import { TableCellValue } from '@/shared/components/table/table-cell-value'
import type { PierreTableFeatures } from '@/shared/components/table/table-features'
import {
  type ColumnFilters,
  type ColumnValuesConfig,
  resolveTicketValueDisplay
} from '@/shared/lib/ui-settings/tickets-table'

export type BoardColumnOverride<RowItem> = {
  title?: string
  size?: number
  enableSorting?: boolean
  enableFacets?: boolean
  enableColorize?: boolean
  isCollaborator?: boolean
  numeric?: boolean
  accessorFn?: (row: RowItem) => unknown
  formatFacetLabel?: (value: string) => string
  cell?: (row: RowItem) => ReactNode
}

export function buildBoardColumns<RowItem extends Record<string, unknown>>({
  columnIds,
  visibleIds,
  getRowId,
  selectionLabel,
  unreadIds,
  defaultSizing,
  lockedColumnIds,
  columnFilters,
  onColumnFiltersChange,
  columnValues,
  onColumnValuesChange,
  collectFacets,
  overrides = {},
  defaultColorize = true,
  nonColorizable
}: {
  columnIds: readonly string[]
  visibleIds: readonly string[]
  getRowId: (row: RowItem) => string
  selectionLabel: (row: RowItem) => string
  unreadIds?: ReadonlySet<string>
  defaultSizing: Record<string, number>
  lockedColumnIds: ReadonlySet<string>
  columnFilters?: ColumnFilters
  onColumnFiltersChange?: (filters: ColumnFilters) => void
  columnValues?: ColumnValuesConfig
  onColumnValuesChange?: (
    updater: ColumnValuesConfig | ((prev: ColumnValuesConfig | undefined) => ColumnValuesConfig)
  ) => void
  collectFacets: (columnId: string) => string[]
  overrides?: Record<string, BoardColumnOverride<RowItem>>
  defaultColorize?: boolean
  nonColorizable?: ReadonlySet<string>
}): ColumnDef<PierreTableFeatures, RowItem>[] {
  const selectionCol: ColumnDef<PierreTableFeatures, RowItem> = {
    id: 'selection',
    size: 44,
    minSize: 44,
    maxSize: 44,
    enableHiding: false,
    enableResizing: false,
    enableSorting: false,
    meta: {
      headerClassName: 'px-0 text-center',
      cellClassName: 'px-0 text-center'
    },
    header: () => <BoardSelectionHeaderCell visibleIds={visibleIds} />,
    cell: ({ row }) => {
      const id = getRowId(row.original)
      return (
        <BoardSelectionCell
          id={id}
          label={selectionLabel(row.original)}
          unread={unreadIds?.has(id) ?? false}
        />
      )
    }
  }

  const dataCols: ColumnDef<PierreTableFeatures, RowItem>[] = columnIds.map((colId) => {
    const ov = overrides[colId]
    const enableColorize =
      ov?.enableColorize ?? (defaultColorize && !(nonColorizable?.has(colId) ?? false))
    return {
      id: colId,
      size: ov?.size ?? defaultSizing[colId] ?? 150,
      enableSorting: ov?.enableSorting ?? true,
      accessorFn: ov?.accessorFn ?? ((row) => row[colId] ?? null),
      meta: ov?.numeric
        ? {
            headerClassName: 'text-right',
            cellClassName: 'text-right tabular-nums'
          }
        : undefined,
      header: ({ column, table }) => (
        <ClientColumnHeader
          column={column}
          table={table}
          columnId={colId}
          title={ov?.title ?? colId}
          lockedColumnIds={lockedColumnIds}
          columnFilters={columnFilters}
          onColumnFiltersChange={onColumnFiltersChange}
          enableFacets={ov?.enableFacets ?? true}
          collectFacets={() => collectFacets(colId)}
          formatFacetLabel={ov?.formatFacetLabel}
          isCollaborator={ov?.isCollaborator}
          enableColorize={enableColorize}
          columnValues={columnValues}
          onColumnValuesChange={onColumnValuesChange}
        />
      ),
      cell: ({ row }) => {
        if (ov?.cell) return ov.cell(row.original)
        const raw = ov?.accessorFn ? ov.accessorFn(row.original) : row.original[colId]
        if (raw == null || raw === '') return <span className="text-muted-foreground">—</span>
        return <TableCellValue display={resolveTicketValueDisplay(colId, raw, columnValues)} />
      }
    }
  })

  return [selectionCol, ...dataCols]
}
