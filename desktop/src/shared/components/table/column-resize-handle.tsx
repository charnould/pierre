import type { PointerEvent } from 'react'

import { cn } from '@/shared/lib/utils'

import type { PierreTableHeader } from './column-header-popover'

export function ColumnResizeHandle(p: {
  header: PierreTableHeader
  onResizeStart?: (event: PointerEvent<HTMLDivElement>) => void
}) {
  if (!p.header.column.getCanResize()) return null
  return (
    <div
      role="separator"
      aria-orientation="vertical"
      aria-label="Redimensionner la colonne"
      onPointerDown={(e) => {
        if (e.button !== 0) return
        e.stopPropagation()
        e.preventDefault()
        ;(p.onResizeStart ?? p.header.getResizeHandler())(e)
      }}
      onClick={(e) => e.stopPropagation()}
      className={cn(
        'absolute inset-y-0 -right-1 z-30 w-2 cursor-col-resize touch-none select-none',
        'before:absolute before:inset-y-0 before:left-1/2 before:w-0.5 before:-translate-x-1/2 before:bg-transparent before:transition-colors',
        'hover:before:bg-primary/60 active:before:bg-primary data-[resizing=true]:before:bg-primary',
        p.header.column.getIsResizing() && 'before:bg-primary'
      )}
    />
  )
}
