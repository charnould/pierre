import type { ColumnSizingState, ColumnVisibilityState, SortingState } from '@tanstack/react-table'
import { useState } from 'react'

import { useBoardTablePreferences } from '@/shared/hooks/use-board-table-preferences'
import { readStoredPrefs, writeStoredPrefs } from '@/shared/lib/table-preferences'
import {
  clearAllColumnFilters,
  type ColumnFilters,
  type ColumnValuesConfig,
  hasActiveColumnFilters,
  parseColumnValues
} from '@/shared/lib/ui-settings/tickets-table'

import type { RepaymentBucketId } from '../lib/repayment-bucket'
import {
  ALWAYS_HIDDEN_REPAYMENT_COLUMN_IDS,
  CORE_REPAYMENT_LEDGER_COLUMN_IDS,
  DEFAULT_REPAYMENT_PINNED_COLUMNS,
  defaultRepaymentColumnSizing,
  isRepaymentColumnId,
  isRepaymentUiColumnId,
  pinLockedRepaymentColumns,
  type RepaymentColumnId,
  resolveRepaymentTableColumnIds,
  sanitizeColumnSorting,
  sanitizeRepaymentColumnFilters,
  togglableRepaymentColumnIds
} from '../lib/repayment-table-columns'

const KEY = 'pierre.repayment-table-prefs'
const VER = 12 as const
const CORE = new Set<string>(CORE_REPAYMENT_LEDGER_COLUMN_IDS)
function readStore() {
  return readStoredPrefs<Record<string, unknown>>(
    KEY,
    (p) => (p['version'] === VER ? p : { version: VER }),
    {
      version: VER
    }
  )
}

export type ColumnValuesUpdater =
  ColumnValuesConfig | ((prev: ColumnValuesConfig | undefined) => ColumnValuesConfig)
type LayoutPrefs = {
  columnOrder: RepaymentColumnId[]
  columnSizing: ColumnSizingState
  columnVisibility: ColumnVisibilityState
  pinnedColumns: string[]
}

export function resolveTablePrefs(
  stored: Partial<LayoutPrefs> | undefined,
  ledgerCols: readonly string[] = []
): LayoutPrefs {
  const active = resolveRepaymentTableColumnIds(ledgerCols)
  const set = new Set(active)
  const ledger = active.filter((id) => !isRepaymentUiColumnId(id))
  const vis: ColumnVisibilityState = {
    selection: true,
    derniere_action_realisee: true,
    date_derniere_action_realisee: false
  }
  for (const id of ledger) vis[id] = CORE.has(id)
  if (stored?.columnVisibility)
    for (const id of active) {
      const value = stored.columnVisibility[id]
      if (value !== undefined) vis[id] = value
    }
  vis['selection'] = true
  const valid = (stored?.columnOrder ?? []).filter(
    (id): id is RepaymentColumnId => isRepaymentColumnId(id, ledger) && set.has(id)
  )
  return {
    columnOrder: pinLockedRepaymentColumns(
      [...valid, ...active.filter((id) => !valid.includes(id))],
      active
    ),
    columnSizing: {
      ...defaultRepaymentColumnSizing(ledger),
      ...stored?.columnSizing
    },
    columnVisibility: vis,
    pinnedColumns: [
      ...new Set(stored?.pinnedColumns ?? [...DEFAULT_REPAYMENT_PINNED_COLUMNS])
    ].filter((id) => id !== 'selection' && set.has(id) && vis[id] !== false)
  }
}

export function useRepaymentColumnValues() {
  const [columnValues, setState] = useState<ColumnValuesConfig | undefined>(() =>
    parseColumnValues(readStore()['columnValues'])
  )
  return {
    columnValues,
    setColumnValues: (u: ColumnValuesUpdater) =>
      setState((prev) => {
        const next = typeof u === 'function' ? u(prev) : u
        const sanitized = parseColumnValues(next) ?? next
        writeStoredPrefs(KEY, {
          ...readStore(),
          version: VER,
          ...(sanitized ? { columnValues: sanitized } : {})
        })
        return sanitized
      })
  }
}

export function useRepaymentTablePreferences(
  ledgerCols: readonly string[],
  bucket: RepaymentBucketId
) {
  const activeColumnIds = resolveRepaymentTableColumnIds(ledgerCols)
  const dataCols = activeColumnIds.filter((id) => id !== 'selection')
  const prefs = useBoardTablePreferences({
    storageKey: KEY,
    version: VER,
    scopeKey: bucket,
    persistFiltersAndSorting: true,
    defaultColumns: dataCols.filter((id) => id === 'derniere_action_realisee' || CORE.has(id)),
    optionalColumns: dataCols.filter((id) => id !== 'derniere_action_realisee' && !CORE.has(id)),
    retiredColumns: ALWAYS_HIDDEN_REPAYMENT_COLUMN_IDS,
    defaultSizing: defaultRepaymentColumnSizing(ledgerCols),
    defaultPinned: DEFAULT_REPAYMENT_PINNED_COLUMNS
  })
  function setColumnFilters(u: ColumnFilters | ((prev: ColumnFilters) => ColumnFilters)) {
    return prefs.setColumnFilters((prev) => {
      const raw = typeof u === 'function' ? u(prev) : u
      return hasActiveColumnFilters(raw)
        ? sanitizeRepaymentColumnFilters(raw)
        : clearAllColumnFilters()
    })
  }
  function setColumnSorting(u: SortingState | ((prev: SortingState) => SortingState)) {
    return prefs.setColumnSorting((prev) =>
      sanitizeColumnSorting(typeof u === 'function' ? u(prev) : u)
    )
  }

  return {
    ...prefs,
    activeColumnIds,
    setColumnFilters,
    setColumnSorting,
    tableProps: {
      columnOrder: prefs.columnOrder,
      onColumnOrderChange: prefs.setColumnOrder,
      columnSizing: prefs.columnSizing,
      onColumnSizingChange: prefs.setColumnSizing,
      columnVisibility: prefs.columnVisibility,
      onColumnVisibilityChange: prefs.setColumnVisibility,
      pinnedColumns: prefs.pinnedColumns,
      onPinnedColumnsChange: prefs.setPinnedColumns,
      columnSorting: prefs.columnSorting,
      onColumnSortingChange: setColumnSorting
    },
    toolbarProps: {
      hasActiveFilters: prefs.hasActiveColumnFilters,
      onClearFilters: prefs.clearColumnFilters,
      hasActiveSorting: prefs.hasActiveColumnSorting,
      onClearSorting: prefs.clearColumnSorting,
      columnIds: togglableRepaymentColumnIds(activeColumnIds),
      isColumnVisible: (id: string) => prefs.columnVisibility[id] !== false,
      onToggleColumn: prefs.toggleColumnVisibility
    }
  }
}
