import { useMemo, useState } from 'react'

import { OrgUserListItem } from '@/shared/components/OrgUserListItem'
import {
  type AnyPierreColumn,
  type AnyPierreTable
} from '@/shared/components/table/column-header-options-menu'
import { ColumnFilterMenu } from '@/shared/components/table/ColumnFilterMenu'
import { useOrgUsers } from '@/shared/hooks/useOrgUsers'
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
  type ColumnValuesConfig,
  normalizeColumnValueKey
} from '@/shared/lib/ui-settings/tickets-table'

import type { TenantRepaymentRow } from '../lib/classify-tenants'
import {
  collectFilterFacets,
  formatRepaymentFacetLabel,
  isRepaymentColorizableColumn,
  type RepaymentColumnFilterGetters
} from '../lib/repayment-column-filters'
import type { RepaymentColumnId } from '../lib/repayment-table-columns'

interface Props {
  column: AnyPierreColumn
  table: AnyPierreTable
  columnId: RepaymentColumnId
  columnLabel: string
  selected: string[]
  onChange: (values: string[]) => void
  allRows: TenantRepaymentRow[]
  getters?: RepaymentColumnFilterGetters
  columnValues?: ColumnValuesConfig
  onColumnValuesChange?: (
    updater: ColumnValuesConfig | ((prev: ColumnValuesConfig | undefined) => ColumnValuesConfig)
  ) => void
  compact?: boolean
  lockedColumnIds?: ReadonlySet<string>
  /** When false, menu still shows layout actions but no facet body. */
  enableFacets?: boolean
}

export function RepaymentColumnFilter({
  column,
  table,
  columnId,
  columnLabel,
  selected,
  onChange,
  allRows,
  getters,
  columnValues,
  onColumnValuesChange,
  compact = true,
  lockedColumnIds,
  enableFacets = true
}: Props) {
  const [open, setOpen] = useState(false)
  const { users: orgUsers } = useOrgUsers(undefined, columnId === 'gestionnaire' && open)
  const [search, setSearch] = useState('')
  const [colorizing, setColorizing] = useState(false)

  const allValues = useMemo(
    () => (enableFacets && open ? collectFilterFacets(columnId, allRows, getters) : []),
    [enableFacets, open, columnId, allRows, getters]
  )

  const displayedValues = useMemo(() => {
    const q = search.trim()
    if (!q) return allValues
    if (columnId === 'gestionnaire') {
      return filterCollaboratorFacetValues(allValues, q, orgUsers)
    }
    const lower = q.toLowerCase()
    return allValues.filter((value) =>
      formatRepaymentFacetLabel(columnId, value).toLowerCase().startsWith(lower)
    )
  }, [allValues, search, columnId, orgUsers])

  const selectedSet = useMemo(() => new Set(selected), [selected])
  const enableColorize =
    enableFacets && isRepaymentColorizableColumn(columnId) && Boolean(onColumnValuesChange)
  const hasExistingStyles = useMemo(
    () => hasColumnValueStyles(columnValues, columnId),
    [columnValues, columnId]
  )

  if (!open && search) setSearch('')

  const handleColorize = () => {
    if (!enableColorize || !onColumnValuesChange || allValues.length === 0 || colorizing) return
    setColorizing(true)
    try {
      const generated = generateColumnValueStyles(
        allValues.map((value) => formatRepaymentFacetLabel(columnId, value))
      )
      onColumnValuesChange((prev) => ({
        ...prev,
        [normalizeColumnValueKey(columnId)]: generated
      }))
    } finally {
      setColorizing(false)
    }
  }

  const handleDecolorize = () => {
    if (!enableColorize || !onColumnValuesChange || !hasExistingStyles) return
    onColumnValuesChange((prev) => clearColumnValueStyles(prev, columnId))
  }

  return (
    <ColumnFilterMenu
      open={open}
      onOpenChange={setOpen}
      column={column}
      table={table}
      columnLabel={columnLabel}
      menuLabel={columnLabel || 'Options colonne'}
      compact={compact}
      highlighted={selected.length > 0 || Boolean(column.getIsSorted())}
      badgeCount={selected.length}
      lockedColumnIds={lockedColumnIds}
      enableFacets={enableFacets}
      search={search}
      onSearchChange={setSearch}
      inputClassName="h-8"
      showColorize={enableColorize && allValues.length > 0}
      colorizeLabel={columnColorizeButtonLabel(hasExistingStyles)}
      colorizing={colorizing}
      onColorize={handleColorize}
      onDecolorize={hasExistingStyles ? handleDecolorize : undefined}
      showValueList={enableFacets && (allValues.length > 0 || search.trim().length > 0)}
      displayedValues={displayedValues}
      selectedSet={selectedSet}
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
      renderValueLabel={(value) =>
        columnId === 'gestionnaire' && value ? (
          <OrgUserListItem {...resolveOrgUserListFields(value, orgUsers)} />
        ) : (
          formatRepaymentFacetLabel(columnId, value)
        )
      }
    />
  )
}
