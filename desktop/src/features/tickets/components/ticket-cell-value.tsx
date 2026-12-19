import type { LucideIcon } from 'lucide-react'

import { useUiSettings } from '@/contexts/ui-settings-context'
import { TableCellValue } from '@/shared/components/table/table-cell-value'
import { carlFieldIcon, isCarlField } from '@/shared/lib/carl-format'
import {
  type ColumnValuesConfig,
  resolveTicketValueDisplay
} from '@/shared/lib/ui-settings/tickets-table'

function CarlInlineIcon({ icon: Icon }: { icon: LucideIcon }) {
  return <Icon data-icon="inline-start" aria-hidden />
}

type TicketCellValueProps = {
  column: string
  value: unknown
  columnValues?: ColumnValuesConfig
  numeric?: boolean
  className?: string
}

export function TicketCellValue({
  column,
  value,
  columnValues,
  numeric,
  className
}: TicketCellValueProps) {
  const { settings } = useUiSettings()
  const tableSettings = settings.tickets?.table
  const resolvedColumnValues = columnValues ?? tableSettings?.columnValues
  const display = resolveTicketValueDisplay(
    column,
    value,
    resolvedColumnValues,
    tableSettings?.columnValueBadge
  )
  const icon =
    display.badgeStyle && isCarlField(column) ? (
      <CarlInlineIcon
        icon={carlFieldIcon(
          column,
          typeof value === 'string' || typeof value === 'number' ? String(value) : ''
        )}
      />
    ) : undefined

  return <TableCellValue display={display} numeric={numeric} icon={icon} className={className} />
}
