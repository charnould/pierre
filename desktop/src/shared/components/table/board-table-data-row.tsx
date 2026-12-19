import { flexRender, type Row, type RowData } from '@tanstack/react-table'
import { memo, type ReactElement } from 'react'

import { useBoardSelection } from '@/shared/components/board/board-selection'
import { TableCell, TableRow } from '@/shared/components/ui/table'
import { cn } from '@/shared/lib/utils'

import type { PierreTableFeatures } from './table-features'

export const isBoardIdColumn = (columnId: string): boolean =>
  columnId === 'id' || columnId.startsWith('id_')

type BoardTableDataRowProps<TData extends RowData> = {
  row: Row<PierreTableFeatures, TData>
  index: number
  measureRef: (node: HTMLTableRowElement | null) => void
  rowId?: string
  selected: boolean
  onActivate: (data: TData) => void
  onHover?: (data: TData) => void
}

function BoardTableDataRowInner<TData extends RowData>({
  row,
  index,
  measureRef,
  rowId,
  selected,
  onActivate,
  onHover
}: BoardTableDataRowProps<TData>) {
  const selection = useBoardSelection()
  const checked = rowId != null && selection?.checkedIds.has(rowId) === true
  const activate = () => onActivate(row.original)

  return (
    <TableRow
      variant="board"
      data-index={index}
      ref={measureRef}
      data-state={selected ? 'selected' : undefined}
      data-checked={checked ? true : undefined}
      aria-selected={selected}
      tabIndex={0}
      onClick={activate}
      onPointerEnter={onHover ? () => onHover(row.original) : undefined}
      onFocus={onHover ? () => onHover(row.original) : undefined}
      onKeyDown={(event) => {
        if (event.key !== 'Enter' && event.key !== ' ') return
        const target = event.target
        if (
          target instanceof Element &&
          target.closest('[data-slot="checkbox"],button,a,input,textarea,select')
        ) {
          return
        }
        event.preventDefault()
        activate()
      }}
    >
      {row.getVisibleCells().map((cell, cellIndex) => {
        const isPinnedStart = cell.column.getIsPinned() === 'start'
        const isPinEdge = isPinnedStart && cell.column.getIsLastColumn('start')
        const isSelection = cell.column.id === '__selection__' || cell.column.id === 'selection'
        const isMono = !isSelection && isBoardIdColumn(cell.column.id)
        return (
          <TableCell
            key={cell.id}
            variant="board"
            data-col-idx={cellIndex}
            data-pinned={isPinnedStart ? 'start' : undefined}
            data-pin-edge={isPinEdge ? 'true' : undefined}
            data-flush={isSelection ? 'true' : undefined}
            data-mono={isMono ? 'true' : undefined}
            style={isPinnedStart ? { left: cell.column.getStart('start') } : undefined}
            className={cn('max-w-0 text-start', !isPinnedStart && 'overflow-hidden')}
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

export const BoardTableDataRow = memo(BoardTableDataRowInner) as <TData extends RowData>(
  props: BoardTableDataRowProps<TData>
) => ReactElement
