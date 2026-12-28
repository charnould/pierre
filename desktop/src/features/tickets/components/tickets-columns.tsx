import type { TicketRow, TicketsColumnMeta } from '@pierre/shared/tickets'
import type { ColumnDef } from '@tanstack/react-table'
import type { LucideIcon } from 'lucide-react'
import { useEffect, useState } from 'react'

import { useUiSettings } from '@/contexts/ui-settings-context'
import { serverApi } from '@/shared/api'
import * as boardSel from '@/shared/components/board/board-selection'
import { isBoardIdColumn } from '@/shared/components/table/board-table-data-row'
import * as colPop from '@/shared/components/table/column-header-popover'
import { DataColumnHeader } from '@/shared/components/table/data-column-header'
import { TableCellValue } from '@/shared/components/table/table-cell-value'
import type { PierreTableFeatures } from '@/shared/components/table/table-features'
import { carlFieldIcon, formatCarlValue, isCarlField } from '@/shared/lib/carl-format'
import { getTicketId } from '@/shared/lib/ticket-row'
import * as palette from '@/shared/lib/ui-settings/column-value-palette'
import type { UiSettings } from '@/shared/lib/ui-settings/schema'
import * as ticketTable from '@/shared/lib/ui-settings/tickets-table'

type FacetState = {
  key: string
  values: string[]
  filterable: boolean | null
  total: number
}
const EMPTY_FACET: FacetState = {
  key: '',
  values: [],
  filterable: null,
  total: 0
}
const LOCKED = new Set<string>([ticketTable.TICKET_TABLE_SELECTION_COLUMN_ID])
function isDate(n: string) {
  return n === 'date' || n.startsWith('date_')
}

export function isSqlNumericType(t: string): boolean {
  return /INT|REAL|FLOA|DOUB|NUM|DEC/i.test(t)
}
export function isTicketsNumericColumn(id: string, cols: TicketsColumnMeta[]): boolean {
  return cols.some(
    (c) => c.name === id && !isBoardIdColumn(c.name) && !isDate(c.name) && isSqlNumericType(c.type)
  )
}
export function filterFacetValues(values: string[], search: string): string[] {
  const q = search.trim().toLowerCase()
  return q
    ? values.filter((v) => ticketTable.formatFacetLabel(v).toLowerCase().startsWith(q))
    : values
}
export function shouldFetchFacetsWithQuery(f: boolean | null, s: string): boolean {
  return f === false && s.trim().length > 0
}
export function canShowFacetValueList(f: boolean | null, s: string, loading: boolean): boolean {
  return f === false ? s.trim().length > 0 && !loading : !loading
}

export function CarlInlineIcon({ icon: Icon }: { icon: LucideIcon }) {
  return <Icon data-icon="inline-start" aria-hidden />
}

export function TicketCellValue(p: {
  column: string
  value: unknown
  columnValues?: ticketTable.ColumnValuesConfig
  numeric?: boolean
  className?: string
}) {
  const ts = useUiSettings().settings.tickets?.table
  const columnValues = p.columnValues ?? ts?.columnValues
  const carlColumn = isCarlField(p.column) ? p.column : null

  if (Array.isArray(p.value)) {
    const items = p.value
      .map((entry) => (typeof entry === 'string' ? entry.trim() : ''))
      .filter(Boolean)
    if (items.length === 0) {
      return <TableCellValue display={{ text: '—' }} numeric={p.numeric} className={p.className} />
    }
    if (palette.hasColumnValueStyles(columnValues, p.column)) {
      return (
        <div className="flex min-w-0 items-center gap-1 overflow-hidden">
          {items.map((item) => {
            const d = ticketTable.resolveTicketValueDisplay(
              p.column,
              item,
              columnValues,
              ts?.columnValueBadge
            )
            const icon =
              d.badgeStyle && carlColumn ? (
                <CarlInlineIcon icon={carlFieldIcon(carlColumn, item)} />
              ) : undefined
            return (
              <TableCellValue
                key={item}
                display={carlColumn ? { ...d, text: formatCarlValue(item) } : d}
                numeric={p.numeric}
                icon={icon}
                className={p.className}
              />
            )
          })}
        </div>
      )
    }
    const text = items.map((item) => (carlColumn ? formatCarlValue(item) : item)).join(', ')
    return <TableCellValue display={{ text }} numeric={p.numeric} className={p.className} />
  }

  const d = ticketTable.resolveTicketValueDisplay(
    p.column,
    p.value,
    columnValues,
    ts?.columnValueBadge
  )
  const raw = typeof p.value === 'string' || typeof p.value === 'number' ? String(p.value) : ''
  const icon =
    d.badgeStyle && carlColumn ? (
      <CarlInlineIcon icon={carlFieldIcon(carlColumn, raw)} />
    ) : undefined
  return <TableCellValue display={d} numeric={p.numeric} icon={icon} className={p.className} />
}

function TicketColumnHeader(p: {
  column: colPop.PierreTableColumn
  table: colPop.PierreTableInstance
  url: string | undefined
  columnName: string
  selected: string[]
  onChange?: (values: string[]) => void
}) {
  const { url, columnName, onChange } = p
  const enableFacets = Boolean(url && onChange)
  const { settings, patchTicketsTable } = useUiSettings()
  const colValues = settings.tickets?.table?.columnValues
  const [open, setOpen] = useState(false)
  const [colorizing, setColorizing] = useState(false)
  const [search, setSearch] = useState('')
  const [facet, setFacet] = useState<FacetState>(EMPTY_FACET)
  const facetKey = open && enableFacets && url ? `${url}\0${columnName}` : ''
  const active = facet.key === facetKey ? facet : EMPTY_FACET
  const loading = Boolean(facetKey) && facet.key !== facetKey
  useEffect(() => {
    if (!facetKey || !url || !serverApi.getTicketFacets) return
    const q = active.filterable === false ? search.trim() : undefined
    if (active.filterable === false ? !q : facet.key === facetKey) return
    let cancelled = false
    const targetUrl = url
    function run() {
      return void serverApi
        .getTicketFacets({
          url: targetUrl,
          column: columnName,
          ...(q ? { q } : {})
        })
        .then((r) => {
          if (!cancelled)
            setFacet({
              key: facetKey,
              values: r?.values ?? [],
              filterable: r?.filterable ?? true,
              total: r?.total ?? r?.values?.length ?? 0
            })
        })
    }
    const timer = q ? window.setTimeout(run, 300) : (run(), 0)
    return () => {
      cancelled = true
      if (timer) window.clearTimeout(timer)
    }
  }, [active.filterable, columnName, facet.key, facetKey, search, url])
  if (!open && (search || facet.key)) {
    setSearch('')
    setFacet(EMPTY_FACET)
  }
  const { values, filterable, total } = active
  const displayed = filterable === false ? values : filterFacetValues(values, search)
  const selectedSet = new Set(p.selected)
  const hasStyles = palette.hasColumnValueStyles(colValues, columnName)
  const hint =
    enableFacets && filterable === false && !loading && !search.trim() && total > 0
      ? ticketTable.facetFilterUnavailableMessage(total)
      : null
  function colorize() {
    if (filterable !== true || !values.length || colorizing) return
    setColorizing(true)
    const columnValues = {
      ...colValues,
      [ticketTable.normalizeColumnValueKey(columnName)]: palette.generateColumnValueStyles(values)
    }
    void patchTicketsTable({ columnValues }).finally(() => setColorizing(false))
  }
  function decolorize() {
    return void patchTicketsTable({
      columnValues: palette.clearColumnValueStyles(colValues ?? {}, columnName)
    })
  }
  function onClear() {
    onChange?.([])
    setOpen(false)
  }
  function onToggle(v: string) {
    return onChange?.(selectedSet.has(v) ? p.selected.filter((x) => x !== v) : [...p.selected, v])
  }
  return (
    <DataColumnHeader
      title={columnName}
      popover={
        <colPop.ColumnHeaderPopover
          open={open}
          onOpenChange={setOpen}
          column={p.column}
          table={p.table}
          columnLabel={columnName}
          lockedColumnIds={LOCKED}
          badgeCount={p.selected.length}
          enableFacets={enableFacets}
          search={search}
          onSearchChange={setSearch}
          searchHint={hint}
          showColorize={enableFacets && filterable === true && values.length > 0 && !loading}
          colorizeLabel={palette.columnColorizeButtonLabel(hasStyles)}
          colorizing={colorizing}
          onColorize={colorize}
          onDecolorize={hasStyles ? decolorize : undefined}
          loading={loading}
          showValueList={enableFacets && canShowFacetValueList(filterable, search, loading)}
          displayedValues={displayed}
          selectedSet={selectedSet}
          emptyListMessage={hint ?? 'Aucune valeur'}
          onSelectAll={() => onChange?.([...displayed])}
          onClear={onClear}
          onToggleValue={onToggle}
          renderValueLabel={ticketTable.formatFacetLabel}
        />
      }
    />
  )
}

export function buildTicketsColumns(
  columns: TicketsColumnMeta[],
  opts: {
    settings?: UiSettings
    columnFilters?: ticketTable.ColumnFilters
    url?: string
    onColumnFiltersChange?: (filters: ticketTable.ColumnFilters) => void
    hasUnread?: (row: TicketRow) => boolean
    visibleRowIds?: readonly string[]
  } = {}
): ColumnDef<PierreTableFeatures, TicketRow>[] {
  const colValues = opts.settings?.tickets?.table?.columnValues
  const onFilter = opts.onColumnFiltersChange
  const w = ticketTable.TICKET_TABLE_SELECTION_COLUMN_WIDTH
  function setColFilter(name: string) {
    return onFilter
      ? (values: string[]) => {
          const next = { ...opts.columnFilters }
          values.length ? (next[name] = values) : delete next[name]
          onFilter(next)
        }
      : undefined
  }
  return [
    {
      id: ticketTable.TICKET_TABLE_SELECTION_COLUMN_ID,
      enableHiding: false,
      enableSorting: false,
      enableResizing: false,
      enablePinning: false,
      minSize: w,
      maxSize: w,
      size: w,
      header: () => <boardSel.BoardSelectionHeaderCell visibleIds={opts.visibleRowIds ?? []} />,
      cell: ({ row }) => {
        const id = getTicketId(row.original)
        return id ? (
          <boardSel.BoardSelectionCell
            id={id}
            label={`Sélectionner la réclamation ${id}`}
            unread={opts.hasUnread?.(row.original) ?? false}
          />
        ) : null
      }
    },
    ...columns.map(({ name }): ColumnDef<PierreTableFeatures, TicketRow> => {
      const numeric = isTicketsNumericColumn(name, columns) || isDate(name) || isBoardIdColumn(name)
      return {
        accessorKey: name,
        id: name,
        enableHiding: true,
        enablePinning: true,
        header: ({ column, table }) => (
          <TicketColumnHeader
            column={column}
            table={table}
            url={opts.url}
            columnName={name}
            selected={opts.columnFilters?.[name] ?? []}
            onChange={setColFilter(name)}
          />
        ),
        cell: ({ row }) => (
          <TicketCellValue
            column={name}
            value={row.original[name]}
            columnValues={colValues}
            numeric={numeric}
          />
        )
      }
    })
  ]
}
