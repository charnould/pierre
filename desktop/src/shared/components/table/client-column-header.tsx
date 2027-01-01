import { useState } from 'react'

import { OrgUserListItem } from '@/shared/components/org-user-list-item'
import {
  ColumnHeaderPopover,
  type PierreTableColumn,
  type PierreTableInstance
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

export function ClientColumnHeader(p: {
  column: PierreTableColumn
  table: PierreTableInstance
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
  const { users: orgUsers } = useOrgUsers(undefined, Boolean(p.isCollaborator) && open)

  const title = p.title ?? p.columnId
  const formatLabel = p.formatFacetLabel ?? ((value: string) => value || '(vide)')
  const selected = p.columnFilters?.[p.columnId] ?? []
  const selectedSet = new Set(selected)
  const facetsEnabled = (p.enableFacets ?? true) && Boolean(p.onColumnFiltersChange)
  const allValues = facetsEnabled && open ? p.collectFacets() : []
  const q = search.trim()
  const displayedValues = !q
    ? allValues
    : p.isCollaborator
      ? filterCollaboratorFacetValues(allValues, q, orgUsers)
      : allValues.filter((v) => formatLabel(v).toLowerCase().includes(q.toLowerCase()))

  const canColorize = facetsEnabled && Boolean(p.enableColorize && p.onColumnValuesChange)
  const hasStyles = hasColumnValueStyles(p.columnValues, p.columnId)

  function commit(nextValues: string[]) {
    if (!p.onColumnFiltersChange) return
    const next = { ...p.columnFilters }
    if (nextValues.length === 0) delete next[p.columnId]
    else next[p.columnId] = nextValues
    p.onColumnFiltersChange(next)
  }

  function handleColorize() {
    if (!canColorize || !p.onColumnValuesChange || allValues.length === 0 || colorizing) return
    setColorizing(true)
    try {
      const styles = generateColumnValueStyles(allValues.filter(Boolean).map(formatLabel))
      p.onColumnValuesChange((prev) => ({
        ...prev,
        [normalizeColumnValueKey(p.columnId)]: styles
      }))
    } finally {
      setColorizing(false)
    }
  }

  return (
    <DataColumnHeader
      title={title}
      popover={
        <ColumnHeaderPopover
          open={open}
          onOpenChange={(next) => {
            setOpen(next)
            if (!next) setSearch('')
          }}
          column={p.column}
          table={p.table}
          columnLabel={title}
          lockedColumnIds={p.lockedColumnIds}
          badgeCount={selected.length}
          enableFacets={facetsEnabled}
          search={search}
          onSearchChange={setSearch}
          showColorize={canColorize && allValues.some(Boolean)}
          colorizeLabel={columnColorizeButtonLabel(hasStyles)}
          colorizing={colorizing}
          onColorize={handleColorize}
          onDecolorize={
            hasStyles && canColorize
              ? () => p.onColumnValuesChange?.((prev) => clearColumnValueStyles(prev, p.columnId))
              : undefined
          }
          showValueList={facetsEnabled && (allValues.length > 0 || q.length > 0)}
          displayedValues={displayedValues}
          selectedSet={selectedSet}
          onSelectAll={() => commit([...new Set([...selected, ...displayedValues])])}
          onClear={() => {
            commit([])
            setOpen(false)
          }}
          onToggleValue={(v) =>
            commit(selectedSet.has(v) ? selected.filter((x) => x !== v) : [...selected, v])
          }
          renderValueLabel={(value) =>
            p.isCollaborator && value ? (
              <OrgUserListItem {...resolveOrgUserListFields(value, orgUsers)} />
            ) : (
              formatLabel(value)
            )
          }
        />
      }
    />
  )
}
