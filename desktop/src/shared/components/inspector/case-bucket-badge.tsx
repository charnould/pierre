import type { ReactNode } from 'react'

import { TableCellValue } from '@/shared/components/table/table-cell-value'
import { Badge } from '@/shared/components/ui/badge'
import type { CaseBucketOption } from '@/shared/lib/activities/case-workflow-config'
import {
  type ColumnValuesConfig,
  columnValueStyleToBadge,
  findColumnValueStyle,
  normalizeColumnValueKey,
  resolveColumnValueBadgeDefaults
} from '@/shared/lib/ui-settings/tickets-table'
import { cn } from '@/shared/lib/utils'

export function CaseBucketBadge(p: {
  bucket: CaseBucketOption
  columnValues?: ColumnValuesConfig
  icon?: ReactNode
  className?: string
}) {
  const style = findColumnValueStyle(
    p.columnValues,
    'bucket',
    normalizeColumnValueKey(p.bucket.label)
  )
  if (style) {
    return (
      <TableCellValue
        display={{
          text: p.bucket.label,
          badgeStyle: columnValueStyleToBadge(style, resolveColumnValueBadgeDefaults())
        }}
        icon={p.icon}
        className={p.className}
      />
    )
  }
  return (
    <Badge variant="secondary" className={cn('max-w-full min-w-0', p.className)}>
      {p.icon}
      <span className="truncate">{p.bucket.label}</span>
    </Badge>
  )
}
