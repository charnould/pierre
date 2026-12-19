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

export function CaseBucketBadge({
  bucket,
  columnValues,
  icon,
  className
}: {
  bucket: CaseBucketOption
  columnValues?: ColumnValuesConfig
  icon?: ReactNode
  className?: string
}) {
  const columnStyle = findColumnValueStyle(
    columnValues,
    'bucket',
    normalizeColumnValueKey(bucket.label)
  )

  if (columnStyle) {
    return (
      <TableCellValue
        display={{
          text: bucket.label,
          badgeStyle: columnValueStyleToBadge(columnStyle, resolveColumnValueBadgeDefaults())
        }}
        icon={icon}
        className={className}
      />
    )
  }

  return (
    <Badge variant="secondary" className={cn('max-w-full min-w-0', className)}>
      {icon}
      <span className="truncate">{bucket.label}</span>
    </Badge>
  )
}
