import {
  type ColumnDef,
  type ColumnPinningState,
  type ColumnSizingState,
  type ColumnVisibilityState,
  type OnChangeFn,
  type RowData,
  type SortingState,
  type Updater,
  useTable
} from '@tanstack/react-table'
import { type RefObject, useCallback, useMemo } from 'react'

import {
  BOARD_DATA_COLUMN_MIN_WIDTH,
  BoardDualTable
} from '@/shared/components/table/board-dual-table'
import { BoardTableDataRow } from '@/shared/components/table/board-table-data-row'
import {
  type PierreTableFeatures,
  pierreTableFeatures
} from '@/shared/components/table/table-features'

function applyUpdater<T>(updater: Updater<T>, previous: T): T {
  return typeof updater === 'function' ? (updater as (old: T) => T)(previous) : updater
}

export function BoardTable<TData extends RowData>({
  rows,
  columns,
  getRowId,
  columnOrder,
  onColumnOrderChange,
  columnSizing,
  onColumnSizingChange,
  columnVisibility,
  onColumnVisibilityChange,
  pinnedColumns,
  onPinnedColumnsChange,
  columnSorting,
  onColumnSortingChange,
  selectedId,
  onRowClick,
  onRowHover,
  emptyMessage,
  scrollRef
}: {
  rows: readonly TData[]
  columns: ColumnDef<PierreTableFeatures, TData, unknown>[]
  getRowId: (row: TData) => string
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
  selectedId: string | null
  onRowClick: (row: TData) => void
  onRowHover?: (row: TData) => void
  emptyMessage: string
  scrollRef: RefObject<HTMLElement | null>
}) {
  const columnPinning = useMemo<ColumnPinningState>(
    () => ({
      start: ['selection', ...pinnedColumns.filter((id) => id !== 'selection')],
      end: []
    }),
    [pinnedColumns]
  )

  const handleColumnPinningChange = useCallback<OnChangeFn<ColumnPinningState>>(
    (updater) => {
      const next = applyUpdater(updater, columnPinning)
      onPinnedColumnsChange((next.start ?? []).filter((id) => id !== 'selection'))
    },
    [columnPinning, onPinnedColumnsChange]
  )

  const handleCommitColumnSize = useCallback(
    (columnId: string, size: number) => {
      onColumnSizingChange({ ...columnSizing, [columnId]: size })
    },
    [columnSizing, onColumnSizingChange]
  )

  const data = useMemo(() => [...rows], [rows])

  const dataTable = useTable(
    useMemo(
      () => ({
        features: pierreTableFeatures,
        data,
        columns,
        getRowId,
        defaultColumn: { minSize: BOARD_DATA_COLUMN_MIN_WIDTH },
        enableColumnResizing: true,
        enableColumnPinning: true,
        onSortingChange: onColumnSortingChange,
        onColumnVisibilityChange,
        onColumnOrderChange,
        onColumnPinningChange: handleColumnPinningChange,
        state: {
          sorting: columnSorting,
          columnVisibility,
          columnOrder,
          columnPinning,
          columnSizing
        }
      }),
      [
        columnOrder,
        columnPinning,
        columnSizing,
        columnSorting,
        columnVisibility,
        columns,
        data,
        getRowId,
        handleColumnPinningChange,
        onColumnOrderChange,
        onColumnSortingChange,
        onColumnVisibilityChange
      ]
    )
  )

  const tableRows = dataTable.getRowModel().rows
  const headerGroups = dataTable.getHeaderGroups()
  const leafHeaders = headerGroups[0]?.headers ?? []

  return (
    <BoardDualTable
      headerGroups={headerGroups}
      leafHeaders={leafHeaders}
      rows={tableRows}
      scrollRef={scrollRef}
      emptyMessage={emptyMessage}
      onCommitColumnSize={handleCommitColumnSize}
      renderRow={(row, { index, measureRef }) => {
        const id = getRowId(row.original)
        return (
          <BoardTableDataRow
            row={row}
            index={index}
            measureRef={measureRef}
            rowId={id}
            selected={id === selectedId}
            onActivate={onRowClick}
            onHover={onRowHover}
          />
        )
      }}
    />
  )
}
