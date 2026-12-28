import type { ReactNode } from 'react'

export function DataColumnHeader({ title, popover }: { title: string; popover?: ReactNode }) {
  return (
    popover ?? (
      <span className="block min-w-0 truncate" title={title || undefined}>
        {title}
      </span>
    )
  )
}
