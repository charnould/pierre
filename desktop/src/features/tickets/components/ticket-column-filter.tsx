import { useEffect, useMemo, useState } from 'react'

import { useUiSettings } from '@/contexts/ui-settings-context'
import { serverApi } from '@/shared/api'
import {
  type AnyPierreColumn,
  type AnyPierreTable,
  ColumnHeaderPopover
} from '@/shared/components/table/column-header-popover'
import {
  clearColumnValueStyles,
  columnColorizeButtonLabel,
  generateColumnValueStyles,
  hasColumnValueStyles
} from '@/shared/lib/ui-settings/column-value-palette'
import {
  facetFilterUnavailableMessage,
  formatFacetLabel,
  normalizeColumnValueKey
} from '@/shared/lib/ui-settings/tickets-table'

const FACET_SEARCH_DEBOUNCE_MS = 300
const EMPTY_FACET_VALUES: string[] = []

type TicketColumnFilterProps = {
  column?: AnyPierreColumn
  table?: AnyPierreTable
  url: string | undefined
  columnName: string
  selected: string[]
  onChange: (values: string[]) => void
  enableColorize?: boolean
  enableFacets?: boolean
  lockedColumnIds?: ReadonlySet<string>
}

export function filterFacetValues(values: string[], search: string): string[] {
  const q = search.trim().toLowerCase()
  if (!q) return values
  return values.filter((value) => formatFacetLabel(value).toLowerCase().startsWith(q))
}

export function shouldFetchFacetsWithQuery(filterable: boolean | null, search: string): boolean {
  return filterable === false && search.trim().length > 0
}

export function canShowFacetValueList(
  filterable: boolean | null,
  search: string,
  loading: boolean
): boolean {
  if (filterable === false) return search.trim().length > 0 && !loading
  return !loading
}

export function TicketColumnFilter({
  column,
  table,
  url,
  columnName,
  selected,
  onChange,
  enableColorize = false,
  enableFacets = true,
  lockedColumnIds
}: TicketColumnFilterProps) {
  const { settings, patchTicketsTable } = useUiSettings()
  const columnValues = settings.tickets?.table?.columnValues

  const [open, setOpen] = useState(false)
  const [colorizing, setColorizing] = useState(false)
  const [search, setSearch] = useState('')
  const [facetSnapshot, setFacetSnapshot] = useState<{
    key: string
    values: string[]
    filterable: boolean | null
    totalDistinct: number
  }>({ key: '', values: [], filterable: null, totalDistinct: 0 })

  const facetKey = open && enableFacets && url ? `${url}\0${columnName}` : ''
  const allValues = facetSnapshot.key === facetKey ? facetSnapshot.values : EMPTY_FACET_VALUES
  const filterable = facetSnapshot.key === facetKey ? facetSnapshot.filterable : null
  const totalDistinct = facetSnapshot.key === facetKey ? facetSnapshot.totalDistinct : 0
  const loading = Boolean(facetKey) && facetSnapshot.key !== facetKey

  useEffect(() => {
    if (!open || !enableFacets || !url || !serverApi.getTicketFacets) return
    const capturedKey = `${url}\0${columnName}`
    let cancelled = false
    void serverApi.getTicketFacets({ url, column: columnName }).then((res) => {
      if (cancelled) return
      setFacetSnapshot({
        key: capturedKey,
        values: res?.values ?? [],
        filterable: res?.filterable ?? true,
        totalDistinct: res?.total ?? res?.values?.length ?? 0
      })
    })
    return () => {
      cancelled = true
    }
  }, [open, enableFacets, url, columnName])

  useEffect(() => {
    if (!open || !enableFacets || !url || !serverApi.getTicketFacets) return
    if (filterable !== false) return
    const q = search.trim()
    if (!q) return
    const capturedKey = `${url}\0${columnName}`
    const timer = window.setTimeout(() => {
      void serverApi.getTicketFacets({ url, column: columnName, q }).then((res) => {
        setFacetSnapshot({
          key: capturedKey,
          values: res?.values ?? [],
          filterable: res?.filterable ?? true,
          totalDistinct: res?.total ?? res?.values?.length ?? 0
        })
      })
    }, FACET_SEARCH_DEBOUNCE_MS)
    return () => window.clearTimeout(timer)
  }, [open, enableFacets, filterable, search, url, columnName])

  if (!open && search) setSearch('')
  if (!open && facetSnapshot.key !== '') {
    setFacetSnapshot({ key: '', values: [], filterable: null, totalDistinct: 0 })
  }

  const displayedValues = useMemo(
    () => (filterable === false ? allValues : filterFacetValues(allValues, search)),
    [allValues, search, filterable]
  )
  const selectedSet = useMemo(() => new Set(selected), [selected])
  const hasExistingStyles = useMemo(
    () => hasColumnValueStyles(columnValues, columnName),
    [columnValues, columnName]
  )

  const handleColorize = async () => {
    if (!enableColorize || filterable !== true || allValues.length === 0 || colorizing) return
    setColorizing(true)
    try {
      const existing = settings.tickets?.table?.columnValues ?? {}
      await patchTicketsTable({
        columnValues: {
          ...existing,
          [normalizeColumnValueKey(columnName)]: generateColumnValueStyles(allValues)
        }
      })
    } finally {
      setColorizing(false)
    }
  }

  const handleDecolorize = async () => {
    if (!enableColorize || filterable !== true || !hasExistingStyles) return
    await patchTicketsTable({
      columnValues: clearColumnValueStyles(settings.tickets?.table?.columnValues ?? {}, columnName)
    })
  }

  const searchHint =
    enableFacets &&
    filterable === false &&
    !loading &&
    search.trim().length === 0 &&
    totalDistinct > 0
      ? facetFilterUnavailableMessage(totalDistinct)
      : null

  return (
    <ColumnHeaderPopover
      open={open}
      onOpenChange={setOpen}
      column={column}
      table={table}
      columnLabel={columnName}
      lockedColumnIds={lockedColumnIds}
      badgeCount={selected.length}
      enableFacets={enableFacets}
      search={search}
      onSearchChange={setSearch}
      searchHint={searchHint}
      showColorize={
        enableFacets && enableColorize && filterable === true && allValues.length > 0 && !loading
      }
      colorizeLabel={columnColorizeButtonLabel(hasExistingStyles)}
      colorizing={colorizing}
      onColorize={() => void handleColorize()}
      onDecolorize={hasExistingStyles ? () => void handleDecolorize() : undefined}
      loading={loading}
      showValueList={enableFacets && canShowFacetValueList(filterable, search, loading)}
      displayedValues={displayedValues}
      selectedSet={selectedSet}
      emptyListMessage={searchHint ?? 'Aucune valeur'}
      onSelectAll={() => onChange([...displayedValues])}
      onClear={() => {
        onChange([])
        setOpen(false)
      }}
      onToggleValue={(value) =>
        onChange(
          selectedSet.has(value) ? selected.filter((v) => v !== value) : [...selected, value]
        )
      }
      renderValueLabel={formatFacetLabel}
    />
  )
}
