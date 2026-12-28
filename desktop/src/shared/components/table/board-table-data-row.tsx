import { flexRender, type Row, type RowData } from '@tanstack/react-table'
import { memo, type ReactElement } from 'react'

import { useBoardSelection } from '@/shared/components/board/board-selection'
import { TableCell, TableRow } from '@/shared/components/ui/table'
import { cn } from '@/shared/lib/utils'

import type { PierreTableFeatures } from './table-features'

export function isBoardIdColumn(columnId: string): boolean {
  return columnId === 'id' || columnId.startsWith('id_')
}

type BoardTableDataRowProps<TableRowData extends RowData> = {
  row: Row<PierreTableFeatures, TableRowData>
  index: number
  measureRef: (node: HTMLTableRowElement | null) => void
  rowId?: string
  selected: boolean
  onActivate: (data: TableRowData) => void
  onHover?: (data: TableRowData) => void
}

function BoardTableDataRowInner<TableRowData extends RowData>({
  measureRef,
  ...p
}: BoardTableDataRowProps<TableRowData>) {
  const selection = useBoardSelection()
  const checked = p.rowId != null && selection?.checkedIds.has(p.rowId) === true
  function activate() {
    return p.onActivate(p.row.original)
  }
  const hover = p.onHover ? () => p.onHover?.(p.row.original) : undefined

  return (
    <TableRow
      variant="board"
      data-index={p.index}
      ref={measureRef}
      data-state={p.selected ? 'selected' : undefined}
      data-checked={checked ? true : undefined}
      aria-selected={p.selected}
      tabIndex={0}
      onClick={activate}
      onPointerEnter={hover}
      onFocus={hover}
      onKeyDown={(e) => {
        if (
          (e.key !== 'Enter' && e.key !== ' ') ||
          (e.target instanceof Element &&
            e.target.closest('[data-slot="checkbox"],button,a,input,textarea,select'))
        ) {
          return
        }
        e.preventDefault()
        activate()
      }}
    >
      {p.row.getVisibleCells().map((cell, cellIndex) => {
        const isPinned = cell.column.getIsPinned() === 'start'
        const isSelection = cell.column.id === '__selection__' || cell.column.id === 'selection'
        return (
          <TableCell
            key={cell.id}
            variant="board"
            data-col-idx={cellIndex}
            data-pinned={isPinned ? 'start' : undefined}
            data-pin-edge={isPinned && cell.column.getIsLastColumn('start') ? 'true' : undefined}
            data-flush={isSelection ? 'true' : undefined}
            data-mono={!isSelection && isBoardIdColumn(cell.column.id) ? 'true' : undefined}
            style={isPinned ? { left: cell.column.getStart('start') } : undefined}
            className={cn('max-w-0 text-start', !isPinned && 'overflow-hidden')}
          >
            <div className={isSelection ? 'h-full w-full' : 'truncate'}>
              {flexRender(cell.column.columnDef.cell, cell.getContext())}
            </div>
          </TableCell>
        )
      })}
      <TableCell variant="board" data-flush="true" data-col-filler="" aria-hidden />
    </TableRow>
  )
}

export const BoardTableDataRow = memo(BoardTableDataRowInner) as <TableRowData extends RowData>(
  props: BoardTableDataRowProps<TableRowData>
) => ReactElement
