import {
  type ColumnDef,
  type ColumnPinningState,
  type ColumnSizingState,
  type ColumnVisibilityState,
  type OnChangeFn,
  type RowData,
  type SortingState,
  useTable
} from '@tanstack/react-table'
import type { RefObject } from 'react'

import {
  BOARD_DATA_COLUMN_MIN_WIDTH,
  BoardDualTable
} from '@/shared/components/table/board-dual-table'
import { BoardTableDataRow } from '@/shared/components/table/board-table-data-row'
import {
  type PierreTableFeatures,
  pierreTableFeatures
} from '@/shared/components/table/table-features'

export function BoardTable<TableRowData extends RowData>(p: {
  rows: readonly TableRowData[]
  columns: ColumnDef<PierreTableFeatures, TableRowData>[]
  getRowId: (row: TableRowData) => string
  columnOrder: string[]
  onColumnOrderChange: OnChangeFn<string[]>
  columnSizing: ColumnSizingState
  onColumnSizingChange: OnChangeFn<ColumnSizingState>
  columnVisibility: ColumnVisibilityState
  onColumnVisibilityChange: OnChangeFn<ColumnVisibilityState>
  pinnedColumns: string[]
  onPinnedColumnsChange: (updater: string[] | ((prev: string[]) => string[])) => void
  columnSorting: SortingState
  onColumnSortingChange: OnChangeFn<SortingState>
  manualSorting?: boolean
  selectedId: string | null
  onRowClick: (row: TableRowData) => void
  onRowHover?: (row: TableRowData) => void
  emptyMessage: string
  scrollRef: RefObject<HTMLElement | null>
}) {
  const columnPinning: ColumnPinningState = {
    start: ['selection', ...p.pinnedColumns.filter((id) => id !== 'selection')],
    end: []
  }

  const dataTable = useTable({
    features: pierreTableFeatures,
    data: [...p.rows],
    columns: p.columns,
    getRowId: p.getRowId,
    defaultColumn: { minSize: BOARD_DATA_COLUMN_MIN_WIDTH },
    enableColumnResizing: true,
    enableColumnPinning: true,
    manualSorting: p.manualSorting ?? false,
    onSortingChange: p.onColumnSortingChange,
    onColumnVisibilityChange: p.onColumnVisibilityChange,
    onColumnOrderChange: p.onColumnOrderChange,
    onColumnPinningChange: (updater) => {
      const next = typeof updater === 'function' ? updater(columnPinning) : updater
      p.onPinnedColumnsChange((next.start ?? []).filter((id) => id !== 'selection'))
    },
    state: {
      sorting: p.columnSorting,
      columnVisibility: p.columnVisibility,
      columnOrder: p.columnOrder,
      columnPinning,
      columnSizing: p.columnSizing
    }
  })

  const headerGroups = dataTable.getHeaderGroups()
  return (
    <BoardDualTable
      headerGroups={headerGroups}
      leafHeaders={headerGroups[0]?.headers ?? []}
      rows={dataTable.getRowModel().rows}
      scrollRef={p.scrollRef}
      emptyMessage={p.emptyMessage}
      onCommitColumnSize={(id, size) => p.onColumnSizingChange({ ...p.columnSizing, [id]: size })}
      renderRow={(row, { index, measureRef }) => {
        const id = p.getRowId(row.original)
        return (
          <BoardTableDataRow
            row={row}
            index={index}
            measureRef={measureRef}
            rowId={id}
            selected={id === p.selectedId}
            onActivate={p.onRowClick}
            onHover={p.onRowHover}
          />
        )
      }}
    />
  )
}
