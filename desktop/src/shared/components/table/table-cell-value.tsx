import type { CSSProperties, ReactNode } from 'react'

import { Badge } from '@/shared/components/ui/badge'
import type { TicketValueDisplay } from '@/shared/lib/ui-settings/tickets-table'
import { cn } from '@/shared/lib/utils'

export type TableCellDisplay = TicketValueDisplay

export function TableCellValue(p: {
  display: TableCellDisplay
  numeric?: boolean
  icon?: ReactNode
  children?: ReactNode
  className?: string
}) {
  const content = p.children ?? p.display.text
  if (!p.display.badgeStyle) {
    return (
      <span className={cn('truncate', p.numeric && 'tabular-nums', p.className)}>{content}</span>
    )
  }
  const style = {
    '--cell-bg': p.display.badgeStyle.background,
    '--cell-fg': p.display.badgeStyle.color
  } as CSSProperties
  return (
    <Badge
      variant="secondary"
      tabular={p.numeric}
      data-cell-badge=""
      style={style}
      className={cn('max-w-full min-w-0', p.className)}
    >
      {p.icon}
      <span className="truncate">{content}</span>
    </Badge>
  )
}
