import {
  flexRender,
  type Header,
  type HeaderGroup,
  type Row,
  type RowData
} from '@tanstack/react-table'
import { type PointerEvent, type ReactNode, type RefObject, useCallback, useRef } from 'react'

import { TableHead, TableHeader, TableRow } from '@/shared/components/ui/table'
import { cn } from '@/shared/lib/utils'

import { useSyncedHorizontalScroll } from '../../hooks/use-synced-horizontal-scroll'
import type { AnyPierreHeader } from './column-header-popover'
import { ColumnResizeHandle } from './column-resize-handle'
import type { PierreTableFeatures } from './table-features'
import { VirtualizedTableBody } from './virtualized-table-body'

type RowMeta = {
  index: number
  measureRef: (node: Element | null) => void
}

type BoardDualTableProps<TData extends RowData> = {
  headerGroups: HeaderGroup<PierreTableFeatures, TData>[]
  leafHeaders: Header<PierreTableFeatures, TData, unknown>[]
  rows: Row<PierreTableFeatures, TData>[]
  scrollRef?: RefObject<HTMLElement | null>
  emptyMessage: string
  renderRow: (row: Row<PierreTableFeatures, TData>, meta: RowMeta) => ReactNode
  onCommitColumnSize?: (columnId: string, size: number) => void
}

export const boardTableClassName = 'min-w-full table-fixed caption-bottom font-sans tabular-nums'
export const BOARD_DATA_COLUMN_MIN_WIDTH = 72
const BOARD_DATA_COLUMN_MAX_WIDTH = 800
const BOARD_ROW_HEIGHT = 36

export function BoardDualTable<TData extends RowData>({
  headerGroups,
  leafHeaders,
  rows,
  emptyMessage,
  renderRow,
  onCommitColumnSize
}: BoardDualTableProps<TData>) {
  const { headerScrollRef, bodyScrollRef, scrolledX, onHeaderScroll, onBodyScroll } =
    useSyncedHorizontalScroll()
  const rootRef = useRef<HTMLDivElement>(null)
  const headerTableRef = useRef<HTMLTableElement>(null)
  const bodyTableRef = useRef<HTMLTableElement>(null)

  const tableWidth = leafHeaders.reduce((sum, header) => sum + header.getSize(), 0)

  const startDirectResize = useCallback(
    (
      event: PointerEvent<HTMLDivElement>,
      header: Header<PierreTableFeatures, TData, unknown>,
      colIndex: number
    ) => {
      const root = rootRef.current
      const headerTable = headerTableRef.current
      const bodyTable = bodyTableRef.current
      if (!root || !headerTable || !bodyTable) return

      const handleEl = event.currentTarget
      const startX = event.clientX
      const startSize = header.getSize()
      const minSize = header.column.columnDef.minSize ?? BOARD_DATA_COLUMN_MIN_WIDTH
      const maxSize = header.column.columnDef.maxSize ?? BOARD_DATA_COLUMN_MAX_WIDTH
      const startTableWidth = tableWidth
      const cols = [...root.querySelectorAll<HTMLElement>(`col[data-col-idx="${colIndex}"]`)]

      const pinnedFollowers: Array<{ initialLeft: number; els: HTMLElement[] }> = []
      if (header.column.getIsPinned() === 'start') {
        for (let idx = colIndex + 1; idx < leafHeaders.length; idx += 1) {
          const follower = leafHeaders[idx]
          if (!follower || follower.column.getIsPinned() !== 'start') continue
          pinnedFollowers.push({
            initialLeft: follower.column.getStart('start'),
            els: [
              ...root.querySelectorAll<HTMLElement>(`[data-pinned="start"][data-col-idx="${idx}"]`)
            ]
          })
        }
      }

      let latestSize = startSize
      let pendingDelta: number | null = null
      let rafId = 0

      const applyDelta = (rawDelta: number) => {
        const nextSize = Math.round(Math.min(maxSize, Math.max(minSize, startSize + rawDelta)))
        const delta = nextSize - startSize
        latestSize = nextSize
        const nextTableWidth = `${startTableWidth + delta}px`
        headerTable.style.width = nextTableWidth
        bodyTable.style.width = nextTableWidth
        for (const col of cols) col.style.width = `${nextSize}px`
        for (const follower of pinnedFollowers) {
          const nextLeft = `${follower.initialLeft + delta}px`
          for (const el of follower.els) el.style.left = nextLeft
        }
      }

      handleEl.dataset.resizing = 'true'
      const prevCursor = document.body.style.cursor
      document.body.style.cursor = 'col-resize'

      const cleanup = () => {
        if (rafId) {
          window.cancelAnimationFrame(rafId)
          rafId = 0
        }
        delete handleEl.dataset.resizing
        document.body.style.cursor = prevCursor
        window.removeEventListener('pointermove', onPointerMove)
        window.removeEventListener('pointerup', onPointerUp)
        window.removeEventListener('pointercancel', onCancel)
        window.removeEventListener('keydown', onKeyDown)
      }

      const onPointerMove = (moveEvent: globalThis.PointerEvent) => {
        pendingDelta = moveEvent.clientX - startX
        if (rafId) return
        rafId = window.requestAnimationFrame(() => {
          rafId = 0
          if (pendingDelta !== null) {
            applyDelta(pendingDelta)
            pendingDelta = null
          }
        })
      }

      const onCancel = () => {
        applyDelta(0)
        cleanup()
      }

      const onKeyDown = (keyEvent: globalThis.KeyboardEvent) => {
        if (keyEvent.key !== 'Escape') return
        keyEvent.preventDefault()
        onCancel()
      }

      const onPointerUp = (upEvent: globalThis.PointerEvent) => {
        applyDelta(upEvent.clientX - startX)
        const committed = latestSize
        cleanup()
        if (committed !== startSize) {
          onCommitColumnSize?.(header.column.id, committed)
        }
      }

      window.addEventListener('pointermove', onPointerMove)
      window.addEventListener('pointerup', onPointerUp)
      window.addEventListener('pointercancel', onCancel)
      window.addEventListener('keydown', onKeyDown)
    },
    [leafHeaders, onCommitColumnSize, tableWidth]
  )

  const colgroup = (
    <colgroup>
      {leafHeaders.map((header, idx) => (
        <col key={header.id} data-col-idx={idx} style={{ width: header.getSize() }} />
      ))}
      <col data-col-filler="" aria-hidden />
    </colgroup>
  )

  return (
    <div
      ref={rootRef}
      data-board-table=""
      data-scrolled-x={scrolledX ? 'true' : undefined}
      className="relative flex min-h-0 w-full min-w-0 flex-1 flex-col"
    >
      <div
        ref={headerScrollRef}
        onScroll={onHeaderScroll}
        className="bg-background border-border z-20 w-full min-w-0 shrink-0 scrollbar-none overflow-x-auto border-b"
      >
        <table ref={headerTableRef} className={boardTableClassName} style={{ width: tableWidth }}>
          {colgroup}
          <TableHeader>
            {headerGroups.map((headerGroup) => (
              <TableRow key={headerGroup.id}>
                {headerGroup.headers.map((header, colIndex) => {
                  const isPinnedStart = header.column.getIsPinned() === 'start'
                  const isPinEdge = isPinnedStart && header.column.getIsLastColumn('start')
                  const isSelection =
                    header.column.id === '__selection__' || header.column.id === 'selection'
                  return (
                    <TableHead
                      key={header.id}
                      variant="board"
                      data-col-idx={colIndex}
                      data-pinned={isPinnedStart ? 'start' : undefined}
                      data-pin-edge={isPinEdge ? 'true' : undefined}
                      data-flush={isSelection ? 'true' : undefined}
                      style={isPinnedStart ? { left: header.column.getStart('start') } : undefined}
                      className={cn('max-w-0 text-start', !isPinnedStart && 'relative')}
                    >
                      {header.isPlaceholder
                        ? null
                        : flexRender(header.column.columnDef.header, header.getContext())}
                      <ColumnResizeHandle
                        header={header as AnyPierreHeader}
                        onResizeStart={
                          onCommitColumnSize
                            ? (event) => startDirectResize(event, header, colIndex)
                            : undefined
                        }
                      />
                    </TableHead>
                  )
                })}
                <TableHead variant="board" data-flush="true" data-col-filler="" aria-hidden />
              </TableRow>
            ))}
          </TableHeader>
        </table>
      </div>

      <div
        ref={bodyScrollRef}
        data-board-body=""
        onScroll={onBodyScroll}
        className="relative z-0 min-h-0 w-full min-w-0 flex-1 overflow-auto overscroll-contain"
      >
        <table ref={bodyTableRef} className={boardTableClassName} style={{ width: tableWidth }}>
          {colgroup}
          <VirtualizedTableBody
            rows={rows}
            scrollRef={bodyScrollRef}
            columnCount={leafHeaders.length + 1}
            estimateSize={BOARD_ROW_HEIGHT}
            emptyMessage={emptyMessage}
            renderRow={renderRow}
          />
        </table>
      </div>
    </div>
  )
}
