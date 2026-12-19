import type { CSSProperties, ReactNode } from 'react'

import { Badge } from '@/shared/components/ui/badge'
import type { TicketValueDisplay } from '@/shared/lib/ui-settings/tickets-table'
import { cn } from '@/shared/lib/utils'

export type TableCellDisplay = TicketValueDisplay

type TableCellValueProps = {
  display: TableCellDisplay
  numeric?: boolean
  icon?: ReactNode
  children?: ReactNode
  className?: string
}

export function TableCellValue({
  display,
  numeric = false,
  icon,
  children,
  className
}: TableCellValueProps) {
  const content = children ?? display.text

  if (display.badgeStyle) {
    const vars = {
      '--cell-bg': display.badgeStyle.background,
      '--cell-fg': display.badgeStyle.color
    } as CSSProperties

    return (
      <Badge
        variant="secondary"
        data-cell-badge=""
        style={vars}
        className={cn('max-w-full min-w-0', numeric && 'tabular-nums', className)}
      >
        {icon}
        <span className="truncate">{content}</span>
      </Badge>
    )
  }

  return <span className={cn('truncate', numeric && 'tabular-nums', className)}>{content}</span>
}
