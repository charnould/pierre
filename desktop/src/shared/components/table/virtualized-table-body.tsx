import { useVirtualizer } from '@tanstack/react-virtual'
import { Fragment, type ReactNode, type RefObject, useLayoutEffect, useRef, useState } from 'react'

import { TableBody, TableCell, TableRow } from '@/shared/components/ui/table'

export function listOffsetInScroller(tbody: HTMLElement, scrollEl: HTMLElement) {
  return (
    tbody.getBoundingClientRect().top - scrollEl.getBoundingClientRect().top + scrollEl.scrollTop
  )
}

export function VirtualizedTableBody<Row>(p: {
  rows: Row[]
  scrollRef: RefObject<HTMLElement | null>
  columnCount: number
  estimateSize?: number
  overscan?: number
  emptyMessage?: string
  renderRow: (
    row: Row,
    meta: { index: number; measureRef: (node: Element | null) => void }
  ) => ReactNode
}) {
  'use no memo'
  const tbodyRef = useRef<HTMLTableSectionElement | null>(null)
  const [tbodyEl, setTbodyEl] = useState<HTMLTableSectionElement | null>(null)
  const [scrollMargin, setScrollMargin] = useState(0)

  // TanStack Virtual is incompatible with React Compiler (useVirtualizer).
  // eslint-disable-next-line react-hooks/incompatible-library -- virtualizer owns its own subscriptions
  const virtualizer = useVirtualizer({
    count: p.rows.length,
    getScrollElement: () => p.scrollRef.current,
    estimateSize: () => p.estimateSize ?? 40,
    overscan: p.overscan ?? 8,
    scrollMargin,
    initialRect: { width: 1200, height: 600 }
  })

  useLayoutEffect(() => {
    const scrollEl = p.scrollRef.current
    if (!tbodyEl || !scrollEl) return
    function update() {
      if (!tbodyRef.current?.isConnected || !p.scrollRef.current) return
      const next = listOffsetInScroller(tbodyRef.current, p.scrollRef.current)
      if (Number.isFinite(next))
        setScrollMargin((prev) => (Math.abs(prev - next) < 1 ? prev : next))
    }
    let frame = 0
    const ro = new ResizeObserver(() => {
      frame ||= requestAnimationFrame(() => ((frame = 0), update()))
    })
    update()
    const section = tbodyEl.closest('section')
    for (const el of new Set([
      tbodyEl,
      scrollEl,
      section,
      section?.parentElement,
      scrollEl.firstElementChild
    ])) {
      if (el) ro.observe(el)
    }
    return () => {
      if (frame) cancelAnimationFrame(frame)
      ro.disconnect()
    }
  }, [tbodyEl, p.rows.length, p.scrollRef])

  if (p.rows.length === 0) {
    return (
      <TableBody>
        <TableRow>
          <TableCell colSpan={p.columnCount} className="text-center">
            {p.emptyMessage ?? 'Aucune donnée.'}
          </TableCell>
        </TableRow>
      </TableBody>
    )
  }

  const virtualRows = virtualizer.getVirtualItems()
  const first = virtualRows[0]
  const last = virtualRows[virtualRows.length - 1]
  function spacer(height: number) {
    return height > 0 ? (
      <TableRow aria-hidden>
        <TableCell colSpan={p.columnCount} flush style={{ height }} />
      </TableRow>
    ) : null
  }

  return (
    <TableBody
      ref={(node) => {
        tbodyRef.current = node
        setTbodyEl((prev) => (prev === node ? prev : node))
      }}
    >
      {spacer(first ? Math.max(0, first.start - scrollMargin) : 0)}
      {virtualRows.map((vr) => {
        const row = p.rows[vr.index]
        return row ? (
          <Fragment key={vr.key}>
            {p.renderRow(row, {
              index: vr.index,
              measureRef: (node) => node && virtualizer.measureElement(node)
            })}
          </Fragment>
        ) : null
      })}
      {spacer(last ? Math.max(0, virtualizer.getTotalSize() + scrollMargin - last.end) : 0)}
    </TableBody>
  )
}
