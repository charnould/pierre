import type {
  AnyPierreColumn,
  AnyPierreTable
} from '@/shared/components/table/column-header-popover'
import { DataColumnHeader } from '@/shared/components/table/data-column-header'
import {
  type ColumnFilters,
  TICKET_TABLE_SELECTION_COLUMN_ID
} from '@/shared/lib/ui-settings/tickets-table'

import { TicketColumnFilter } from './ticket-column-filter'

type TicketsColumnHeaderProps = {
  column: AnyPierreColumn
  table: AnyPierreTable
  columnName: string
  url?: string
  columnFilters?: ColumnFilters
  onColumnFiltersChange?: (filters: ColumnFilters) => void
}

const lockedIds = new Set<string>([TICKET_TABLE_SELECTION_COLUMN_ID])

export function TicketsColumnHeader({
  column,
  table,
  columnName,
  url,
  columnFilters,
  onColumnFiltersChange
}: TicketsColumnHeaderProps) {
  const selectedFilters = columnFilters?.[columnName] ?? []
  const canFilter = Boolean(url && onColumnFiltersChange)

  return (
    <DataColumnHeader
      title={columnName}
      popover={
        <TicketColumnFilter
          column={column}
          table={table}
          url={url}
          columnName={columnName}
          selected={selectedFilters}
          enableColorize
          enableFacets={canFilter}
          lockedColumnIds={lockedIds}
          onChange={(values) => {
            if (!onColumnFiltersChange) return
            const next = { ...columnFilters }
            if (values.length === 0) delete next[columnName]
            else next[columnName] = values
            onColumnFiltersChange(next)
          }}
        />
      }
    />
  )
}
