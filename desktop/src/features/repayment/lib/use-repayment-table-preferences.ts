import type {
  ColumnSizingState,
  ColumnVisibilityState,
  OnChangeFn,
  SortingState
} from '@tanstack/react-table'
import { useCallback, useMemo, useState } from 'react'

import {
  clearAllColumnFilters,
  type ColumnFilters,
  type ColumnValuesConfig,
  hasActiveColumnFilters,
  parseColumnValues
} from '@/shared/lib/ui-settings/tickets-table'

import type { RepaymentBucketId } from './repayment-bucket'
import { sanitizeRepaymentColumnFilters } from './repayment-column-filters'
import { sanitizeColumnSorting } from './repayment-column-sort'
import {
  defaultRepaymentColumnSizing,
  isRepaymentColumnId,
  isRepaymentUiColumnId,
  pinLockedRepaymentColumns,
  type RepaymentColumnId,
  resolveRepaymentTableColumnIds
} from './repayment-table-columns'

const STORAGE_KEY = 'pierre.repayment-table-prefs'
const STORAGE_VERSION = 10 as const

type TableLayoutPrefs = {
  columnOrder: RepaymentColumnId[]
  columnSizing: ColumnSizingState
  columnVisibility: ColumnVisibilityState
}

type BucketTablePrefs = {
  table?: Partial<TableLayoutPrefs>
  columnFilters?: ColumnFilters
  columnSorting?: SortingState
}

type StoredPrefs = {
  version: typeof STORAGE_VERSION
  columnValues?: ColumnValuesConfig
  buckets?: Partial<Record<RepaymentBucketId, BucketTablePrefs>>
}

export type ColumnValuesUpdater =
  ColumnValuesConfig | ((prev: ColumnValuesConfig | undefined) => ColumnValuesConfig)

const DEFAULT_VISIBLE_LEDGER_COLUMNS = new Set([
  'id_locataire',
  'id_client',
  'solde_locataire',
  'ratio_dette_loyer',
  'email_status',
  'telephone_status',
  'gestionnaire'
])

const ledgerColumnIdsFromActive = (activeColumnIds: readonly string[]) =>
  activeColumnIds.filter((id) => !isRepaymentUiColumnId(id))

function sanitizeOrder(
  order: string[] | undefined,
  activeColumnIds: readonly string[]
): RepaymentColumnId[] {
  const ledgerIds = ledgerColumnIdsFromActive(activeColumnIds)
  const activeSet = new Set(activeColumnIds)
  if (!order?.length) return pinLockedRepaymentColumns(activeColumnIds, activeColumnIds)

  const valid = order.filter(
    (id): id is RepaymentColumnId => isRepaymentColumnId(id, ledgerIds) && activeSet.has(id)
  )
  const missing = activeColumnIds.filter((id) => !valid.includes(id))
  return pinLockedRepaymentColumns([...valid, ...missing], activeColumnIds)
}

function defaultColumnVisibility(ledgerColumnIds: readonly string[] = []): ColumnVisibilityState {
  const visibility: ColumnVisibilityState = {
    selection: true,
    alertes: true,
    derniere_action_realisee: true,
    date_derniere_action_realisee: false
  }
  for (const id of ledgerColumnIds) visibility[id] = DEFAULT_VISIBLE_LEDGER_COLUMNS.has(id)
  return visibility
}

function sanitizeVisibility(
  visibility: ColumnVisibilityState | undefined,
  activeColumnIds: RepaymentColumnId[],
  ledgerColumnIds: readonly string[]
): ColumnVisibilityState {
  const defaults = defaultColumnVisibility(ledgerColumnIds)
  if (!visibility) return defaults

  const activeSet = new Set(activeColumnIds)
  const next: ColumnVisibilityState = { ...defaults }
  for (const id of activeColumnIds) {
    if (id in visibility) next[id] = visibility[id]
  }
  next.selection = true
  next.alertes = true
  for (const key of Object.keys(next)) {
    if (!activeSet.has(key as RepaymentColumnId)) delete next[key]
  }
  return next
}

function tablePrefsFromStored(
  stored: Partial<TableLayoutPrefs> | undefined,
  activeColumnIds: RepaymentColumnId[]
): TableLayoutPrefs {
  const ledgerIds = ledgerColumnIdsFromActive(activeColumnIds)
  const defaults: TableLayoutPrefs = {
    columnOrder: sanitizeOrder(undefined, activeColumnIds),
    columnSizing: defaultRepaymentColumnSizing(ledgerIds),
    columnVisibility: defaultColumnVisibility(ledgerIds)
  }
  if (!stored) return defaults
  return {
    columnOrder: sanitizeOrder(stored.columnOrder, activeColumnIds),
    columnSizing: { ...defaults.columnSizing, ...stored.columnSizing },
    columnVisibility: sanitizeVisibility(stored.columnVisibility, activeColumnIds, ledgerIds)
  }
}

function readStoredPrefs(): StoredPrefs {
  try {
    const raw = localStorage.getItem(STORAGE_KEY)
    if (!raw) return { version: STORAGE_VERSION }
    const parsed = JSON.parse(raw) as StoredPrefs
    if (parsed.version !== STORAGE_VERSION) return { version: STORAGE_VERSION }
    return {
      version: STORAGE_VERSION,
      columnValues: parseColumnValues(parsed.columnValues),
      buckets: parsed.buckets
    }
  } catch {
    return { version: STORAGE_VERSION }
  }
}

function writeStoredPrefs(prefs: StoredPrefs): void {
  localStorage.setItem(STORAGE_KEY, JSON.stringify(prefs))
}

function readBucketPrefs(bucket: RepaymentBucketId): BucketTablePrefs {
  return readStoredPrefs().buckets?.[bucket] ?? {}
}

function updateBucketPrefs(bucket: RepaymentBucketId, patch: BucketTablePrefs): BucketTablePrefs {
  const stored = readStoredPrefs()
  const nextBucketPrefs: BucketTablePrefs = { ...stored.buckets?.[bucket], ...patch }

  if (nextBucketPrefs.table && Object.keys(nextBucketPrefs.table).length === 0) {
    delete nextBucketPrefs.table
  }
  if (!hasActiveColumnFilters(nextBucketPrefs.columnFilters)) delete nextBucketPrefs.columnFilters
  if (!nextBucketPrefs.columnSorting?.length) delete nextBucketPrefs.columnSorting

  const buckets = { ...stored.buckets, [bucket]: nextBucketPrefs }
  if (Object.keys(nextBucketPrefs).length === 0) delete buckets[bucket]

  writeStoredPrefs({
    version: STORAGE_VERSION,
    ...(stored.columnValues ? { columnValues: stored.columnValues } : {}),
    ...(Object.keys(buckets).length ? { buckets } : {})
  })
  return nextBucketPrefs
}

function updateTablePrefs(
  bucket: RepaymentBucketId,
  patch: Partial<TableLayoutPrefs>,
  activeColumnIds: RepaymentColumnId[]
): TableLayoutPrefs {
  const next = {
    ...tablePrefsFromStored(readBucketPrefs(bucket).table, activeColumnIds),
    ...patch
  }
  updateBucketPrefs(bucket, { table: next })
  return next
}

export function resolveTablePrefs(
  stored: Partial<TableLayoutPrefs> | undefined,
  ledgerColumnIds: readonly string[] = []
): TableLayoutPrefs {
  return tablePrefsFromStored(stored, resolveRepaymentTableColumnIds(ledgerColumnIds))
}

export function useRepaymentColumnValues() {
  const [columnValues, setColumnValuesState] = useState<ColumnValuesConfig | undefined>(() =>
    parseColumnValues(readStoredPrefs().columnValues)
  )

  const setColumnValues = useCallback((updater: ColumnValuesUpdater) => {
    setColumnValuesState((prev) => {
      const nextValues = typeof updater === 'function' ? updater(prev) : updater
      const sanitized = parseColumnValues(nextValues) ?? nextValues
      const stored = readStoredPrefs()
      writeStoredPrefs({
        version: STORAGE_VERSION,
        ...(stored.buckets ? { buckets: stored.buckets } : {}),
        ...(sanitized ? { columnValues: sanitized } : {})
      })
      return sanitized
    })
  }, [])

  return { columnValues, setColumnValues }
}

export function useRepaymentTableFilters(bucket: RepaymentBucketId) {
  const [columnFilters, setColumnFiltersState] = useState<ColumnFilters>(
    () => readBucketPrefs(bucket).columnFilters ?? {}
  )
  const [columnSorting, setColumnSortingState] = useState<SortingState>(
    () => readBucketPrefs(bucket).columnSorting ?? []
  )
  const [seenBucket, setSeenBucket] = useState(bucket)
  if (bucket !== seenBucket) {
    setSeenBucket(bucket)
    const prefs = readBucketPrefs(bucket)
    setColumnFiltersState(prefs.columnFilters ?? {})
    setColumnSortingState(prefs.columnSorting ?? [])
  }

  const setColumnFilters = useCallback(
    (updater: ColumnFilters | ((prev: ColumnFilters) => ColumnFilters)) => {
      setColumnFiltersState((prev) => {
        const nextRaw = typeof updater === 'function' ? updater(prev) : updater
        const next = hasActiveColumnFilters(nextRaw)
          ? sanitizeRepaymentColumnFilters(nextRaw)
          : clearAllColumnFilters()
        updateBucketPrefs(bucket, {
          columnFilters: hasActiveColumnFilters(next) ? next : undefined
        })
        return next
      })
    },
    [bucket]
  )

  const setColumnSorting: OnChangeFn<SortingState> = useCallback(
    (updater) => {
      setColumnSortingState((prev) => {
        const columnSorting = sanitizeColumnSorting(
          typeof updater === 'function' ? updater(prev) : updater
        )
        updateBucketPrefs(bucket, {
          columnSorting: columnSorting.length ? columnSorting : undefined
        })
        return columnSorting
      })
    },
    [bucket]
  )

  const clearColumnFilters = useCallback(
    () => setColumnFilters(clearAllColumnFilters()),
    [setColumnFilters]
  )
  const clearColumnSorting = useCallback(() => setColumnSorting([]), [setColumnSorting])

  return {
    columnFilters,
    setColumnFilters,
    columnSorting,
    setColumnSorting,
    hasActiveColumnFilters: hasActiveColumnFilters(columnFilters),
    hasActiveColumnSorting: columnSorting.length > 0,
    clearColumnFilters,
    clearColumnSorting
  }
}

export function useRepaymentTablePreferences(
  ledgerColumnIds: readonly string[],
  bucket: RepaymentBucketId
) {
  const activeColumnIds = useMemo(
    () => resolveRepaymentTableColumnIds(ledgerColumnIds),
    [ledgerColumnIds]
  )
  const [prefs, setPrefs] = useState<TableLayoutPrefs>(() =>
    tablePrefsFromStored(readBucketPrefs(bucket).table, activeColumnIds)
  )
  const layoutKey = `${bucket}:${activeColumnIds.join('\0')}`
  const [seenLayoutKey, setSeenLayoutKey] = useState(layoutKey)
  if (layoutKey !== seenLayoutKey) {
    setSeenLayoutKey(layoutKey)
    setPrefs(tablePrefsFromStored(readBucketPrefs(bucket).table, activeColumnIds))
  }

  const setColumnOrder: OnChangeFn<string[]> = useCallback(
    (updater) => {
      setPrefs((prev) => {
        const columnOrder = sanitizeOrder(
          typeof updater === 'function' ? updater(prev.columnOrder) : updater,
          activeColumnIds
        )
        return updateTablePrefs(bucket, { columnOrder }, activeColumnIds)
      })
    },
    [activeColumnIds, bucket]
  )

  const setColumnSizing: OnChangeFn<ColumnSizingState> = useCallback(
    (updater) => {
      setPrefs((prev) => {
        const columnSizing = typeof updater === 'function' ? updater(prev.columnSizing) : updater
        return updateTablePrefs(bucket, { columnSizing }, activeColumnIds)
      })
    },
    [activeColumnIds, bucket]
  )

  const setColumnVisibility: OnChangeFn<ColumnVisibilityState> = useCallback(
    (updater) => {
      setPrefs((prev) => {
        const columnVisibility = sanitizeVisibility(
          typeof updater === 'function' ? updater(prev.columnVisibility) : updater,
          activeColumnIds,
          ledgerColumnIdsFromActive(activeColumnIds)
        )
        return updateTablePrefs(bucket, { columnVisibility }, activeColumnIds)
      })
    },
    [activeColumnIds, bucket]
  )

  const toggleColumnVisibility = useCallback(
    (columnId: RepaymentColumnId, visible: boolean) => {
      if (columnId === 'alertes' || columnId === 'selection') return
      setColumnVisibility((prev) => ({ ...prev, [columnId]: visible }))
    },
    [setColumnVisibility]
  )

  return {
    activeColumnIds,
    columnOrder: prefs.columnOrder,
    setColumnOrder,
    columnSizing: prefs.columnSizing,
    setColumnSizing,
    columnVisibility: prefs.columnVisibility,
    setColumnVisibility,
    toggleColumnVisibility
  }
}
