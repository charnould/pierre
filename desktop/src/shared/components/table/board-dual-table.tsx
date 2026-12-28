import {
  flexRender,
  type Header,
  type HeaderGroup,
  type Row,
  type RowData
} from '@tanstack/react-table'
import { type PointerEvent, type ReactNode, type RefObject, useRef } from 'react'

import { TableHead, TableHeader, TableRow } from '@/shared/components/ui/table'
import { cn } from '@/shared/lib/utils'

import { useSyncedHorizontalScroll } from '../../hooks/use-synced-horizontal-scroll'
import { ColumnResizeHandle } from './column-resize-handle'
import type { PierreTableFeatures } from './table-features'
import { VirtualizedTableBody } from './virtualized-table-body'

export const BOARD_TABLE_CLASS_NAME = 'min-w-full table-fixed caption-bottom font-sans tabular-nums'
export const BOARD_DATA_COLUMN_MIN_WIDTH = 72
const BOARD_DATA_COLUMN_MAX_WIDTH = 800
const BOARD_ROW_HEIGHT = 36

export function BoardDualTable<TableRowData extends RowData>(p: {
  headerGroups: HeaderGroup<PierreTableFeatures, TableRowData>[]
  leafHeaders: Header<PierreTableFeatures, TableRowData>[]
  rows: Row<PierreTableFeatures, TableRowData>[]
  scrollRef?: RefObject<HTMLElement | null>
  emptyMessage: string
  renderRow: (
    row: Row<PierreTableFeatures, TableRowData>,
    meta: { index: number; measureRef: (node: Element | null) => void }
  ) => ReactNode
  onCommitColumnSize?: (columnId: string, size: number) => void
}) {
  const { headerScrollRef, bodyScrollRef, scrolledX, onHeaderScroll, onBodyScroll } =
    useSyncedHorizontalScroll()
  const rootRef = useRef<HTMLDivElement>(null)
  const headerTableRef = useRef<HTMLTableElement>(null)
  const bodyTableRef = useRef<HTMLTableElement>(null)
  const tableWidth = p.leafHeaders.reduce((sum, h) => sum + h.getSize(), 0)
  const colgroup = (
    <colgroup>
      {p.leafHeaders.map((h, idx) => (
        <col key={h.id} data-col-idx={idx} style={{ width: h.getSize() }} />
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
        <table
          ref={headerTableRef}
          className={BOARD_TABLE_CLASS_NAME}
          style={{ width: tableWidth }}
        >
          {colgroup}
          <TableHeader>
            {p.headerGroups.map((hg) => (
              <TableRow key={hg.id}>
                {hg.headers.map((header, colIndex) => {
                  const isPinned = header.column.getIsPinned() === 'start'
                  const isSelection =
                    header.column.id === '__selection__' || header.column.id === 'selection'
                  return (
                    <TableHead
                      key={header.id}
                      variant="board"
                      data-col-idx={colIndex}
                      data-pinned={isPinned ? 'start' : undefined}
                      data-pin-edge={
                        isPinned && header.column.getIsLastColumn('start') ? 'true' : undefined
                      }
                      data-flush={isSelection ? 'true' : undefined}
                      style={isPinned ? { left: header.column.getStart('start') } : undefined}
                      className={cn('max-w-0 text-start', !isPinned && 'relative')}
                    >
                      {!header.isPlaceholder &&
                        flexRender(header.column.columnDef.header, header.getContext())}
                      <ColumnResizeHandle
                        header={header}
                        onResizeStart={
                          p.onCommitColumnSize
                            ? (e) =>
                                beginDirectResize(
                                  e,
                                  header,
                                  colIndex,
                                  rootRef.current,
                                  [headerTableRef.current, bodyTableRef.current],
                                  p.leafHeaders,
                                  tableWidth,
                                  p.onCommitColumnSize
                                )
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
        <table ref={bodyTableRef} className={BOARD_TABLE_CLASS_NAME} style={{ width: tableWidth }}>
          {colgroup}
          <VirtualizedTableBody
            rows={p.rows}
            scrollRef={bodyScrollRef}
            columnCount={p.leafHeaders.length + 1}
            estimateSize={BOARD_ROW_HEIGHT}
            emptyMessage={p.emptyMessage}
            renderRow={p.renderRow}
          />
        </table>
      </div>
    </div>
  )
}

function beginDirectResize<TableRowData extends RowData>(
  event: PointerEvent<HTMLDivElement>,
  header: Header<PierreTableFeatures, TableRowData>,
  colIndex: number,
  root: HTMLDivElement | null,
  tables: readonly (HTMLTableElement | null)[],
  leafHeaders: Header<PierreTableFeatures, TableRowData>[],
  tableWidth: number,
  onCommit?: (columnId: string, size: number) => void
) {
  if (!root || tables.some((t) => !t)) return
  const handleEl = event.currentTarget
  const [startX, startSize] = [event.clientX, header.getSize()]
  const minSize = header.column.columnDef.minSize ?? BOARD_DATA_COLUMN_MIN_WIDTH
  const maxSize = header.column.columnDef.maxSize ?? BOARD_DATA_COLUMN_MAX_WIDTH
  const cols = [...root.querySelectorAll<HTMLElement>(`col[data-col-idx="${colIndex}"]`)]
  const followers: Array<{ left: number; els: NodeListOf<HTMLElement> }> = []
  if (header.column.getIsPinned() === 'start') {
    for (let i = colIndex + 1; i < leafHeaders.length; i += 1) {
      const f = leafHeaders[i]
      if (f?.column.getIsPinned() === 'start') {
        followers.push({
          left: f.column.getStart('start'),
          els: root.querySelectorAll<HTMLElement>(`[data-pinned="start"][data-col-idx="${i}"]`)
        })
      }
    }
  }

  let [latestSize, rafId] = [startSize, 0]
  let pending: number | null = null
  function apply(rawDelta: number) {
    latestSize = Math.round(Math.min(maxSize, Math.max(minSize, startSize + rawDelta)))
    const delta = latestSize - startSize
    for (const t of tables) if (t) t.style.width = `${tableWidth + delta}px`
    for (const col of cols) col.style.width = `${latestSize}px`
    for (const f of followers) for (const el of f.els) el.style.left = `${f.left + delta}px`
  }

  handleEl.dataset['resizing'] = 'true'
  const prevCursor = document.body.style.cursor
  document.body.style.cursor = 'col-resize'
  const ac = new AbortController()
  const opts = { signal: ac.signal }
  function cleanup() {
    if (rafId) window.cancelAnimationFrame(rafId)
    delete handleEl.dataset['resizing']
    document.body.style.cursor = prevCursor
    ac.abort()
  }
  function onCancel() {
    return (apply(0), cleanup())
  }

  window.addEventListener('pointercancel', onCancel, opts)
  window.addEventListener(
    'keydown',
    (e) => e.key === 'Escape' && (e.preventDefault(), onCancel()),
    opts
  )
  window.addEventListener(
    'pointermove',
    (e) => {
      pending = e.clientX - startX
      rafId ||= window.requestAnimationFrame(() => {
        rafId = 0
        if (pending !== null) {
          apply(pending)
          pending = null
        }
      })
    },
    opts
  )
  window.addEventListener(
    'pointerup',
    (e) => {
      apply(e.clientX - startX)
      const committed = latestSize
      cleanup()
      if (committed !== startSize) onCommit?.(header.column.id, committed)
    },
    opts
  )
}
