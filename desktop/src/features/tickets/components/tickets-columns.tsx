import type { ColumnDef } from '@tanstack/react-table'

import {
  BoardSelectionCell,
  BoardSelectionHeaderCell
} from '@/shared/components/board/board-selection'
import { isBoardIdColumn } from '@/shared/components/table/board-table-data-row'
import type {
  AnyPierreColumn,
  AnyPierreTable
} from '@/shared/components/table/column-header-popover'
import type { PierreTableFeatures } from '@/shared/components/table/table-features'
import { getTicketCell, getTicketId } from '@/shared/lib/ticket-row'
import type { UiSettings } from '@/shared/lib/ui-settings/schema'
import type { ColumnFilters } from '@/shared/lib/ui-settings/tickets-table'
import {
  TICKET_TABLE_SELECTION_COLUMN_ID,
  TICKET_TABLE_SELECTION_COLUMN_WIDTH
} from '@/shared/lib/ui-settings/tickets-table'
import type { TicketRow, TicketsColumnMeta } from '@/shared/types/tickets'

import { TicketCellValue } from './ticket-cell-value'
import { TicketsColumnHeader } from './tickets-column-header'

/** SQLite type affinity used for tabular alignment (not identifiers). */
export function isSqlNumericType(type: string): boolean {
  const t = type.toUpperCase()
  return (
    t.includes('INT') ||
    t.includes('REAL') ||
    t.includes('FLOA') ||
    t.includes('DOUB') ||
    t.includes('NUM') ||
    t.includes('DEC')
  )
}

function isTicketsDateColumn(name: string): boolean {
  return name === 'date' || name.startsWith('date_')
}

export function isTicketsNumericColumn(columnId: string, columns: TicketsColumnMeta[]): boolean {
  const column = columns.find((entry) => entry.name === columnId)
  if (!column || isBoardIdColumn(column.name) || isTicketsDateColumn(column.name)) return false
  return isSqlNumericType(column.type)
}

export type BuildTicketsColumnsOptions = {
  settings?: UiSettings
  columnFilters?: ColumnFilters
  url?: string
  onColumnFiltersChange?: (filters: ColumnFilters) => void
  hasUnread?: (row: TicketRow) => boolean
  visibleRowIds?: readonly string[]
}

function buildSelectionColumn(
  hasUnread: NonNullable<BuildTicketsColumnsOptions['hasUnread']>,
  visibleRowIds: readonly string[]
): ColumnDef<PierreTableFeatures, TicketRow> {
  return {
    id: TICKET_TABLE_SELECTION_COLUMN_ID,
    enableHiding: false,
    enableSorting: false,
    enableResizing: false,
    enablePinning: false,
    minSize: TICKET_TABLE_SELECTION_COLUMN_WIDTH,
    maxSize: TICKET_TABLE_SELECTION_COLUMN_WIDTH,
    size: TICKET_TABLE_SELECTION_COLUMN_WIDTH,
    header: () => <BoardSelectionHeaderCell visibleIds={visibleRowIds} />,
    cell: ({ row }) => {
      const id = getTicketId(row.original)
      if (!id) return null
      return (
        <BoardSelectionCell
          id={id}
          label={`Sélectionner la réclamation ${id}`}
          unread={hasUnread(row.original)}
        />
      )
    }
  }
}

export function buildTicketsColumns(
  columns: TicketsColumnMeta[],
  options: BuildTicketsColumnsOptions = {}
): ColumnDef<PierreTableFeatures, TicketRow>[] {
  const dataColumns: ColumnDef<PierreTableFeatures, TicketRow>[] = columns.map(({ name }) => {
    const numeric = isTicketsNumericColumn(name, columns)
    const date = isTicketsDateColumn(name)
    const tabular = numeric || date || isBoardIdColumn(name)

    return {
      accessorKey: name,
      id: name,
      enableHiding: true,
      enablePinning: true,
      header: ({ column, table }) => (
        <TicketsColumnHeader
          column={column as AnyPierreColumn}
          table={table as AnyPierreTable}
          columnName={name}
          url={options.url}
          columnFilters={options.columnFilters}
          onColumnFiltersChange={options.onColumnFiltersChange}
        />
      ),
      cell: ({ row }) => {
        const value = getTicketCell(row.original, name)
        return (
          <TicketCellValue
            column={name}
            value={value}
            columnValues={options.settings?.tickets?.table?.columnValues}
            numeric={tabular}
          />
        )
      }
    }
  })

  return [
    buildSelectionColumn(options.hasUnread ?? (() => false), options.visibleRowIds ?? []),
    ...dataColumns
  ]
}
