import type { ColumnSizingState, ColumnVisibilityState, SortingState } from '@tanstack/react-table'
import { useState } from 'react'

import { readStoredPrefs, writeStoredPrefs } from '@/shared/lib/table-preferences'
import {
  type ColumnFilters,
  type ColumnValuesConfig,
  parseColumnValues
} from '@/shared/lib/ui-settings/tickets-table'

export type BoardTableScopePrefs = {
  columnOrder?: string[]
  columnSizing?: ColumnSizingState
  columnVisibility?: ColumnVisibilityState
  pinnedColumns?: string[]
  columnFilters?: ColumnFilters
  columnSorting?: SortingState
}

type StoredBoardPrefs = BoardTableScopePrefs & {
  version?: number
  columnValues?: ColumnValuesConfig
  scopes?: Record<string, BoardTableScopePrefs>
}

export function extractExtraColumns(rows: readonly Record<string, unknown>[]): string[] {
  const extras = new Set<string>()
  for (const row of rows) {
    for (const key of Object.keys(row)) {
      if (key.startsWith('extra_')) extras.add(key)
    }
  }
  return [...extras].toSorted()
}

export function defaultFilterValuesForRow(
  row: Record<string, unknown>,
  columnId: string
): string[] {
  const raw = row[columnId]
  if (Array.isArray(raw)) {
    const items = raw.map((item) => String(item)).filter(Boolean)
    return items.length > 0 ? items : ['']
  }
  if (typeof raw === 'boolean') return [raw ? 'Oui' : 'Non']
  if (typeof raw === 'string' || typeof raw === 'number') return [String(raw)]
  return ['']
}

export function filterBoardRows<RowItem>(
  rows: readonly RowItem[],
  filters: ColumnFilters,
  getValues: (row: RowItem, columnId: string) => string[]
): RowItem[] {
  const active = Object.entries(filters)
    .filter(([, values]) => values.length > 0)
    .map(([columnId, selected]) => [columnId, new Set(selected)] as const)
  if (active.length === 0) return [...rows]
  return rows.filter((row) =>
    active.every(([columnId, selectedSet]) =>
      getValues(row, columnId).some((value) => selectedSet.has(value))
    )
  )
}

export function collectBoardFacetValues<RowItem>(
  rows: readonly RowItem[],
  columnId: string,
  getValues: (row: RowItem, columnId: string) => string[]
): string[] {
  const set = new Set<string>()
  for (const row of rows) {
    for (const value of getValues(row, columnId)) set.add(value)
  }
  return [...set].toSorted((a, b) => a.localeCompare(b, 'fr'))
}

function omitKeys<T>(
  record: Record<string, T> | undefined,
  retired: ReadonlySet<string>
): Record<string, T> | undefined {
  if (!record || typeof record !== 'object' || Array.isArray(record)) return undefined
  const out: Record<string, T> = {}
  for (const [k, v] of Object.entries(record)) {
    if (!retired.has(k)) out[k] = v
  }
  return out
}

function sanitizeScope(
  raw: BoardTableScopePrefs | undefined,
  retired: ReadonlySet<string>
): BoardTableScopePrefs {
  if (!raw || typeof raw !== 'object') return {}
  return {
    columnOrder: Array.isArray(raw.columnOrder)
      ? raw.columnOrder.filter((id) => !retired.has(id))
      : undefined,
    columnSizing: omitKeys(raw.columnSizing, retired),
    columnVisibility: omitKeys(raw.columnVisibility, retired),
    pinnedColumns: Array.isArray(raw.pinnedColumns)
      ? raw.pinnedColumns.filter((id) => !retired.has(id))
      : undefined,
    columnFilters: raw.columnFilters,
    columnSorting: Array.isArray(raw.columnSorting) ? raw.columnSorting : undefined
  }
}

export function useBoardTablePreferences(config: {
  storageKey: string
  version?: number
  scopeKey?: string
  persistFiltersAndSorting?: boolean
  defaultColumns: readonly string[]
  optionalColumns: readonly string[]
  dynamicColumns?: readonly string[]
  retiredColumns?: ReadonlySet<string>
  defaultSizing: Record<string, number>
  defaultPinned: readonly string[]
}) {
  const {
    storageKey,
    version,
    scopeKey,
    persistFiltersAndSorting = false,
    defaultColumns,
    optionalColumns,
    dynamicColumns = [],
    retiredColumns = new Set<string>(),
    defaultSizing,
    defaultPinned
  } = config

  const allDataColumnIds = [...defaultColumns, ...optionalColumns, ...dynamicColumns]

  const [stored, setStored] = useState<StoredBoardPrefs>(() =>
    readStoredPrefs<StoredBoardPrefs>(
      storageKey,
      (parsed) => {
        const rec = parsed as StoredBoardPrefs
        if (version !== undefined && rec.version !== version) {
          return { version, columnValues: parseColumnValues(rec.columnValues) }
        }
        const scopes: Record<string, BoardTableScopePrefs> = {}
        if (rec.scopes && typeof rec.scopes === 'object') {
          for (const [k, v] of Object.entries(rec.scopes))
            scopes[k] = sanitizeScope(v, retiredColumns)
        }
        return {
          ...sanitizeScope(rec, retiredColumns),
          ...(version !== undefined ? { version } : {}),
          columnValues: parseColumnValues(rec.columnValues),
          ...(Object.keys(scopes).length > 0 ? { scopes } : {})
        }
      },
      version !== undefined ? { version } : {}
    )
  )

  const [ephemeralFilters, setEphemeralFilters] = useState<ColumnFilters>({})
  const [ephemeralSorting, setEphemeralSorting] = useState<SortingState>([])

  const activeScope: BoardTableScopePrefs = scopeKey ? (stored.scopes?.[scopeKey] ?? {}) : stored

  function persist(updater: (prev: StoredBoardPrefs) => StoredBoardPrefs) {
    setStored((prev) => {
      const next = updater(prev)
      writeStoredPrefs(storageKey, next)
      return next
    })
  }

  function persistScope(updater: (prev: BoardTableScopePrefs) => BoardTableScopePrefs) {
    persist((prev) => {
      if (!scopeKey) return { ...prev, ...updater(prev) }
      const current = prev.scopes?.[scopeKey] ?? {}
      return {
        ...prev,
        scopes: { ...prev.scopes, [scopeKey]: updater(current) }
      }
    })
  }

  const baseOrder = ['selection', ...allDataColumnIds]
  const validSet = new Set(baseOrder)
  const columnOrder = activeScope.columnOrder?.length
    ? [
        'selection',
        ...activeScope.columnOrder.filter((id) => id !== 'selection' && validSet.has(id)),
        ...baseOrder.filter((id) => id !== 'selection' && !activeScope.columnOrder!.includes(id))
      ]
    : baseOrder

  const defaultVisibility: ColumnVisibilityState = {}
  for (const col of optionalColumns) defaultVisibility[col] = false
  for (const col of dynamicColumns) defaultVisibility[col] = false
  const columnVisibility: ColumnVisibilityState = {
    ...defaultVisibility,
    ...activeScope.columnVisibility,
    selection: true
  }

  const columnSizing: ColumnSizingState = {
    ...defaultSizing,
    ...activeScope.columnSizing
  }
  const pinnedColumns = (activeScope.pinnedColumns ?? [...defaultPinned]).filter(
    (id) => id !== 'selection' && columnVisibility[id] !== false
  )
  const columnValues = stored.columnValues
  const columnFilters = persistFiltersAndSorting
    ? (activeScope.columnFilters ?? {})
    : ephemeralFilters
  const columnSorting = persistFiltersAndSorting
    ? (activeScope.columnSorting ?? [])
    : ephemeralSorting

  function applyUp<T>(updater: T | ((prev: T) => T), current: T): T {
    return typeof updater === 'function' ? (updater as (prev: T) => T)(current) : updater
  }

  return {
    allDataColumnIds,
    columnOrder,
    setColumnOrder: (updater: string[] | ((prev: string[]) => string[])) =>
      persistScope((prev) => ({
        ...prev,
        columnOrder: applyUp(updater, columnOrder)
      })),
    columnVisibility,
    setColumnVisibility: (
      updater: ColumnVisibilityState | ((prev: ColumnVisibilityState) => ColumnVisibilityState)
    ) =>
      persistScope((prev) => {
        const nextVis: ColumnVisibilityState = {
          ...applyUp(updater, columnVisibility),
          selection: true
        }
        const currentPinned = prev.pinnedColumns ?? [...defaultPinned]
        const nextPinned = currentPinned.filter((id) => nextVis[id] !== false)
        return {
          ...prev,
          columnVisibility: nextVis,
          ...(prev.pinnedColumns !== undefined || nextPinned.length !== currentPinned.length
            ? { pinnedColumns: nextPinned }
            : {})
        }
      }),
    toggleColumnVisibility: (columnId: string, visible: boolean) => {
      if (columnId === 'selection') return
      persistScope((prev) => {
        const nextVis: ColumnVisibilityState = {
          ...columnVisibility,
          [columnId]: visible,
          selection: true
        }
        const currentPinned = prev.pinnedColumns ?? [...defaultPinned]
        const nextPinned = currentPinned.filter((id) => nextVis[id] !== false)
        return {
          ...prev,
          columnVisibility: nextVis,
          ...(prev.pinnedColumns !== undefined || nextPinned.length !== currentPinned.length
            ? { pinnedColumns: nextPinned }
            : {})
        }
      })
    },
    columnSizing,
    setColumnSizing: (
      updater: ColumnSizingState | ((prev: ColumnSizingState) => ColumnSizingState)
    ) =>
      persistScope((prev) => ({
        ...prev,
        columnSizing: applyUp(updater, columnSizing)
      })),
    pinnedColumns,
    setPinnedColumns: (updater: string[] | ((prev: string[]) => string[])) =>
      persistScope((prev) => ({
        ...prev,
        pinnedColumns: applyUp(updater, pinnedColumns)
      })),
    columnValues,
    setColumnValues: (
      updater: ColumnValuesConfig | ((prev: ColumnValuesConfig | undefined) => ColumnValuesConfig)
    ) =>
      persist((prev) => {
        const nextRaw = applyUp(updater, prev.columnValues)
        return { ...prev, columnValues: parseColumnValues(nextRaw) ?? nextRaw }
      }),
    columnFilters,
    setColumnFilters: (updater: ColumnFilters | ((prev: ColumnFilters) => ColumnFilters)) => {
      const next = applyUp(updater, columnFilters)
      if (persistFiltersAndSorting) persistScope((prev) => ({ ...prev, columnFilters: next }))
      else setEphemeralFilters(next)
    },
    hasActiveColumnFilters: Object.values(columnFilters).some((v) => v.length > 0),
    clearColumnFilters: () => {
      if (persistFiltersAndSorting) persistScope((prev) => ({ ...prev, columnFilters: {} }))
      else setEphemeralFilters({})
    },
    columnSorting,
    setColumnSorting: (updater: SortingState | ((prev: SortingState) => SortingState)) => {
      const next = applyUp(updater, columnSorting)
      if (persistFiltersAndSorting) persistScope((prev) => ({ ...prev, columnSorting: next }))
      else setEphemeralSorting(next)
    },
    hasActiveColumnSorting: columnSorting.length > 0,
    clearColumnSorting: () => {
      if (persistFiltersAndSorting) persistScope((prev) => ({ ...prev, columnSorting: [] }))
      else setEphemeralSorting([])
    }
  }
}
