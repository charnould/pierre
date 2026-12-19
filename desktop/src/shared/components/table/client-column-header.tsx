import { useMemo, useState } from 'react'

import { OrgUserListItem } from '@/shared/components/org-user-list-item'
import {
  type AnyPierreColumn,
  type AnyPierreTable,
  ColumnHeaderPopover
} from '@/shared/components/table/column-header-popover'
import { DataColumnHeader } from '@/shared/components/table/data-column-header'
import { useOrgUsers } from '@/shared/hooks/use-org-users'
import {
  filterCollaboratorFacetValues,
  resolveOrgUserListFields
} from '@/shared/lib/org-user-list-item'
import {
  clearColumnValueStyles,
  columnColorizeButtonLabel,
  generateColumnValueStyles,
  hasColumnValueStyles
} from '@/shared/lib/ui-settings/column-value-palette'
import {
  type ColumnFilters,
  type ColumnValuesConfig,
  normalizeColumnValueKey
} from '@/shared/lib/ui-settings/tickets-table'

const EMPTY_SELECTED: string[] = []

export function ClientColumnHeader({
  column,
  table,
  columnId,
  title = columnId,
  lockedColumnIds,
  columnFilters,
  onColumnFiltersChange,
  enableFacets = true,
  collectFacets,
  formatFacetLabel = (value) => value || '(vide)',
  isCollaborator = false,
  enableColorize = false,
  columnValues,
  onColumnValuesChange
}: {
  column: AnyPierreColumn
  table: AnyPierreTable
  columnId: string
  title?: string
  lockedColumnIds?: ReadonlySet<string>
  columnFilters?: ColumnFilters
  onColumnFiltersChange?: (filters: ColumnFilters) => void
  enableFacets?: boolean
  collectFacets: () => string[]
  formatFacetLabel?: (value: string) => string
  isCollaborator?: boolean
  enableColorize?: boolean
  columnValues?: ColumnValuesConfig
  onColumnValuesChange?: (
    updater: ColumnValuesConfig | ((prev: ColumnValuesConfig | undefined) => ColumnValuesConfig)
  ) => void
}) {
  const [open, setOpen] = useState(false)
  const [search, setSearch] = useState('')
  const [colorizing, setColorizing] = useState(false)
  const { users: orgUsers } = useOrgUsers(undefined, isCollaborator && open)

  const selected = columnFilters?.[columnId] ?? EMPTY_SELECTED
  const selectedSet = useMemo(() => new Set(selected), [selected])
  const facetsEnabled = enableFacets && Boolean(onColumnFiltersChange)
  const allValues = useMemo(
    () => (facetsEnabled && open ? collectFacets() : []),
    [collectFacets, facetsEnabled, open]
  )

  const displayedValues = useMemo(() => {
    const q = search.trim()
    if (!q) return allValues
    if (isCollaborator) return filterCollaboratorFacetValues(allValues, q, orgUsers)
    const lower = q.toLowerCase()
    return allValues.filter((value) => formatFacetLabel(value).toLowerCase().includes(lower))
  }, [allValues, formatFacetLabel, isCollaborator, orgUsers, search])

  const canColorize = facetsEnabled && enableColorize && Boolean(onColumnValuesChange)
  const hasExistingStyles = useMemo(
    () => hasColumnValueStyles(columnValues, columnId),
    [columnId, columnValues]
  )

  const commit = (nextValues: string[]) => {
    if (!onColumnFiltersChange) return
    const next = { ...columnFilters }
    if (nextValues.length === 0) delete next[columnId]
    else next[columnId] = nextValues
    onColumnFiltersChange(next)
  }

  const handleColorize = () => {
    if (!canColorize || !onColumnValuesChange || allValues.length === 0 || colorizing) return
    setColorizing(true)
    try {
      const labels = allValues.filter(Boolean).map(formatFacetLabel)
      const generated = generateColumnValueStyles(labels)
      onColumnValuesChange((prev) => ({
        ...prev,
        [normalizeColumnValueKey(columnId)]: generated
      }))
    } finally {
      setColorizing(false)
    }
  }

  const handleDecolorize = () => {
    if (!canColorize || !onColumnValuesChange || !hasExistingStyles) return
    onColumnValuesChange((prev) => clearColumnValueStyles(prev, columnId))
  }

  return (
    <DataColumnHeader
      title={title}
      popover={
        <ColumnHeaderPopover
          open={open}
          onOpenChange={(nextOpen) => {
            setOpen(nextOpen)
            if (!nextOpen) setSearch('')
          }}
          column={column}
          table={table}
          columnLabel={title}
          lockedColumnIds={lockedColumnIds}
          badgeCount={selected.length}
          enableFacets={facetsEnabled}
          search={search}
          onSearchChange={setSearch}
          showColorize={canColorize && allValues.some(Boolean)}
          colorizeLabel={columnColorizeButtonLabel(hasExistingStyles)}
          colorizing={colorizing}
          onColorize={handleColorize}
          onDecolorize={hasExistingStyles ? handleDecolorize : undefined}
          showValueList={facetsEnabled && (allValues.length > 0 || search.trim().length > 0)}
          displayedValues={displayedValues}
          selectedSet={selectedSet}
          onSelectAll={() => commit([...new Set([...selected, ...displayedValues])])}
          onClear={() => {
            commit([])
            setOpen(false)
          }}
          onToggleValue={(value) =>
            commit(
              selectedSet.has(value) ? selected.filter((v) => v !== value) : [...selected, value]
            )
          }
          renderValueLabel={(value) =>
            isCollaborator && value ? (
              <OrgUserListItem {...resolveOrgUserListFields(value, orgUsers)} />
            ) : (
              formatFacetLabel(value)
            )
          }
        />
      }
    />
  )
}
