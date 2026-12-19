import type { ReactNode } from 'react'

type DataColumnHeaderProps = {
  title: string
  popover?: ReactNode
}

export function DataColumnHeader({ title, popover }: DataColumnHeaderProps) {
  if (popover) return popover
  return (
    <span className="block min-w-0 truncate" title={title || undefined}>
      {title}
    </span>
  )
}
