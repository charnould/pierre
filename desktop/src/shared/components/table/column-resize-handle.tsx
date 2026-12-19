import type { PointerEvent } from 'react'

import { cn } from '@/shared/lib/utils'

import type { AnyPierreHeader } from './column-header-popover'

type ColumnResizeHandleProps = {
  header: AnyPierreHeader
  onResizeStart?: (event: PointerEvent<HTMLDivElement>) => void
}

export function ColumnResizeHandle({ header, onResizeStart }: ColumnResizeHandleProps) {
  if (!header.column.getCanResize()) return null

  return (
    <div
      role="separator"
      aria-orientation="vertical"
      aria-label="Redimensionner la colonne"
      onPointerDown={(event) => {
        if (event.button !== 0) return
        event.stopPropagation()
        event.preventDefault()
        if (onResizeStart) onResizeStart(event)
        else header.getResizeHandler()(event)
      }}
      onClick={(event) => event.stopPropagation()}
      className={cn(
        'absolute inset-y-0 -right-1 z-30 w-2 cursor-col-resize touch-none select-none',
        'before:absolute before:inset-y-0 before:left-1/2 before:w-0.5 before:-translate-x-1/2 before:bg-transparent before:transition-colors',
        'hover:before:bg-primary/60 active:before:bg-primary data-[resizing=true]:before:bg-primary',
        header.column.getIsResizing() && 'before:bg-primary'
      )}
    />
  )
}
