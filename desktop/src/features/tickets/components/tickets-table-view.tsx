import {
  type ColumnPinningState,
  type ColumnSizingState,
  type SortingState,
  type Updater,
  useTable
} from '@tanstack/react-table'
import { ChevronLeft, ChevronRight } from 'lucide-react'
import {
  memo,
  type ReactNode,
  useCallback,
  useEffect,
  useMemo,
  useReducer,
  useRef,
  useState
} from 'react'

import { useTickets } from '@/features/tickets/hooks/use-tickets'
import { BoardSelectionProvider } from '@/shared/components/board/board-selection'
import {
  BoardCanvas,
  BoardStatusLine,
  type BoardTabItem,
  BoardToolbarActions
} from '@/shared/components/board/board-surface'
import {
  BOARD_DATA_COLUMN_MIN_WIDTH,
  BoardDualTable
} from '@/shared/components/table/board-dual-table'
import { BoardTableDataRow } from '@/shared/components/table/board-table-data-row'
import { BoardTableSkeleton } from '@/shared/components/table/board-table-skeleton'
import { pierreTableFeatures } from '@/shared/components/table/table-features'
import { Button } from '@/shared/components/ui/button'
import { useDebouncedTablePatch } from '@/shared/hooks/use-debounced-table-patch'
import type { CaseBucketOption } from '@/shared/lib/activities/case-workflow-config'
import { getTicketId } from '@/shared/lib/ticket-row'
import type { TicketsTableSettings } from '@/shared/lib/ui-settings/schema'
import type { ColumnVisibilityState } from '@/shared/lib/ui-settings/tickets-table'
import {
  areColumnFiltersEqual,
  clearAllColumnFilters,
  type ColumnFilters,
  hasActiveColumnFilters,
  hiddenColumnsToColumnVisibility,
  resolveColumnOrder,
  resolvePinnedColumns,
  resolveVisibleColumnNames,
  sanitizeColumnFilters,
  stripTicketTableSystemColumns,
  TICKET_TABLE_SELECTION_COLUMN_ID,
  ticketServerSort,
  ticketTableSystemColumnSizing
} from '@/shared/lib/ui-settings/tickets-table'
import {
  buildHiddenColumnsPatch,
  patchForVisibilityChange,
  ticketsTablePreferencesReducer
} from '@/shared/lib/ui-settings/tickets-table-preferences'
import type { TicketRow } from '@/shared/types/tickets'

import { useUiSettings } from '../../../contexts/ui-settings-context'
import { buildTicketsColumns } from './tickets-columns'
import { SKELETON_TICKET_COLUMNS } from './tickets-table-skeleton-columns'

const SKELETON_TICKET_COLUMN_IDS = SKELETON_TICKET_COLUMNS.map((col) => col.name)

type TicketsTableViewProps = {
  hidden: boolean
  url: string | undefined
  buckets: readonly CaseBucketOption[]
  activeBucket: string
  onBucketChange: (bucket: string) => void
  refreshNonce?: number
  onRefresh: () => void
  hasUnread: (row: TicketRow) => boolean
  selectedId?: string
  checkedIds: ReadonlySet<string>
  selectionDisabled: boolean
  onSelectionChange: (id: string, checked: boolean, row: TicketRow | null) => void
  onSelectionToggleMany: (rows: readonly TicketRow[], checked: boolean) => void
  onRowClick: (row: TicketRow) => void
  selectionDock?: ReactNode
}

function applyUpdater<T>(updater: Updater<T>, previous: T): T {
  return typeof updater === 'function' ? (updater as (old: T) => T)(previous) : updater
}

function preferencesFromSettings(
  tableSettings: TicketsTableSettings | undefined
): ReturnType<typeof ticketsTablePreferencesReducer> {
  return ticketsTablePreferencesReducer(
    {
      columnOrder: [],
      columnFilters: {},
      hiddenColumns: [],
      pinnedColumns: undefined,
      columnWidths: {}
    },
    { type: 'sync_from_settings', settings: tableSettings }
  )
}

export const TicketsTableView = memo(function TicketsTableView({
  hidden,
  url,
  buckets,
  activeBucket,
  onBucketChange,
  refreshNonce,
  onRefresh,
  hasUnread,
  selectedId,
  checkedIds,
  selectionDisabled,
  onSelectionChange,
  onSelectionToggleMany,
  onRowClick,
  selectionDock
}: TicketsTableViewProps) {
  const { settings, settingsEpoch } = useUiSettings()
  const tableSettings = settings.tickets?.table
  const isDirtyRef = useRef(false)
  const lastEpochRef = useRef(settingsEpoch)

  const [prefs, dispatch] = useReducer(
    ticketsTablePreferencesReducer,
    tableSettings,
    preferencesFromSettings
  )

  const [sorting, setSorting] = useState<SortingState>([])
  const lastClickedIdRef = useRef<string | null>(null)

  const debouncedPatch = useDebouncedTablePatch({
    delayMs: 400,
    onDirty: () => {
      isDirtyRef.current = true
    },
    onPersisted: () => {
      isDirtyRef.current = false
    }
  })

  useEffect(() => {
    const epochChanged = settingsEpoch !== lastEpochRef.current
    if (epochChanged) {
      lastEpochRef.current = settingsEpoch
      isDirtyRef.current = false
      dispatch({ type: 'sync_from_settings', settings: tableSettings })
      return
    }
    if (!isDirtyRef.current) {
      dispatch({ type: 'sync_from_settings', settings: tableSettings })
    }
  }, [tableSettings, settingsEpoch])

  const { columnOrder, columnFilters, hiddenColumns, pinnedColumns, columnWidths } = prefs

  const {
    data,
    columns,
    meta,
    loading,
    error,
    offset,
    prevPage,
    nextPage,
    canPrevPage,
    canNextPage
  } = useTickets(url, hidden, {
    bucket: activeBucket,
    columnFilters,
    refreshNonce,
    sort: ticketServerSort(sorting[0])
  })

  const showSkeleton = (loading && data.length === 0) || !!error || columns.length === 0
  const menuColumns = showSkeleton ? SKELETON_TICKET_COLUMNS : columns
  const schemaNames = useMemo(() => columns.map((c) => c.name), [columns])

  useEffect(() => {
    if (showSkeleton || schemaNames.length === 0) return
    const sanitized = sanitizeColumnFilters(columnFilters, schemaNames)
    if (areColumnFiltersEqual(sanitized, columnFilters)) return
    dispatch({ type: 'set_filters', columnFilters: sanitized })
    debouncedPatch({
      columnFilters: hasActiveColumnFilters(sanitized) ? sanitized : {}
    })
  }, [columnFilters, schemaNames, debouncedPatch, showSkeleton])

  const columnVisibility = useMemo(
    () => hiddenColumnsToColumnVisibility(schemaNames, hiddenColumns),
    [schemaNames, hiddenColumns]
  )

  const tableColumnOrder = useMemo(
    () => [
      TICKET_TABLE_SELECTION_COLUMN_ID,
      ...resolveColumnOrder(schemaNames, columnOrder.length > 0 ? columnOrder : undefined)
    ],
    [schemaNames, columnOrder]
  )

  const visibleNames = useMemo(
    () =>
      resolveVisibleColumnNames(schemaNames, {
        columnOrder: columnOrder.length > 0 ? columnOrder : undefined,
        hiddenColumns
      }),
    [schemaNames, columnOrder, hiddenColumns]
  )

  const effectivePinned = useMemo(
    () => resolvePinnedColumns(visibleNames, pinnedColumns),
    [visibleNames, pinnedColumns]
  )

  const columnPinning = useMemo<ColumnPinningState>(
    () => ({
      start: [TICKET_TABLE_SELECTION_COLUMN_ID, ...effectivePinned],
      end: []
    }),
    [effectivePinned]
  )

  const handleFiltersChange = useCallback(
    (next: ColumnFilters) => {
      const active = hasActiveColumnFilters(next)
      const normalized = active ? next : clearAllColumnFilters()
      dispatch({ type: 'set_filters', columnFilters: normalized })
      debouncedPatch({ columnFilters: active ? next : {} })
    },
    [debouncedPatch]
  )

  const handleClearAllFilters = useCallback(() => {
    handleFiltersChange(clearAllColumnFilters())
  }, [handleFiltersChange])

  const handleToggleColumn = useCallback(
    (name: string, visible: boolean) => {
      const nextHidden = new Set(hiddenColumns)
      if (visible) nextHidden.delete(name)
      else nextHidden.add(name)
      const nextList = Array.from(nextHidden)
      dispatch({ type: 'set_hidden', hiddenColumns: nextList })
      debouncedPatch(buildHiddenColumnsPatch(nextList, pinnedColumns))
    },
    [debouncedPatch, hiddenColumns, pinnedColumns]
  )

  const handleColumnVisibilityChange = useCallback(
    (updater: Updater<ColumnVisibilityState>) => {
      const prevVisibility = hiddenColumnsToColumnVisibility(schemaNames, hiddenColumns)
      const nextVisibility = applyUpdater(updater, prevVisibility)
      const { patch } = patchForVisibilityChange(prefs, schemaNames, nextVisibility)
      dispatch({
        type: 'set_visibility',
        schemaNames,
        visibility: nextVisibility
      })
      debouncedPatch(patch)
    },
    [debouncedPatch, hiddenColumns, prefs, schemaNames]
  )

  const handleColumnOrderChange = useCallback(
    (updater: Updater<string[]>) => {
      const next = stripTicketTableSystemColumns(applyUpdater(updater, tableColumnOrder))
      dispatch({ type: 'set_column_order', columnOrder: next })
      debouncedPatch({ columnOrder: next })
    },
    [debouncedPatch, tableColumnOrder]
  )

  const handleColumnPinningChange = useCallback(
    (updater: Updater<ColumnPinningState>) => {
      const nextState = applyUpdater(updater, columnPinning)
      const nextPinned = stripTicketTableSystemColumns(nextState.start ?? [])
      dispatch({ type: 'set_pinned', pinnedColumns: nextPinned })
      debouncedPatch({ pinnedColumns: nextPinned })
    },
    [columnPinning, debouncedPatch]
  )

  const persistedSizing = useMemo<ColumnSizingState>(
    () => ({
      ...ticketTableSystemColumnSizing(),
      ...columnWidths
    }),
    [columnWidths]
  )

  const handleCommitColumnSize = useCallback(
    (columnId: string, size: number) => {
      if (columnId === TICKET_TABLE_SELECTION_COLUMN_ID) return
      const nextWidths = { ...columnWidths, [columnId]: size }
      dispatch({ type: 'set_widths', columnWidths: nextWidths })
      debouncedPatch({ columnWidths: nextWidths })
    },
    [columnWidths, debouncedPatch]
  )

  const visibleRowIds = useMemo(
    () =>
      data
        .map((row) => getTicketId(row))
        .filter((id): id is string => typeof id === 'string' && id.length > 0),
    [data]
  )

  const tableColumns = useMemo(
    () =>
      buildTicketsColumns(columns, {
        settings,
        columnFilters,
        url,
        onColumnFiltersChange: showSkeleton ? undefined : handleFiltersChange,
        hasUnread,
        visibleRowIds
      }),
    [
      columns,
      settings,
      columnFilters,
      url,
      handleFiltersChange,
      showSkeleton,
      hasUnread,
      visibleRowIds
    ]
  )

  const tableOptions = useMemo(
    () => ({
      features: pierreTableFeatures,
      data,
      columns: tableColumns,
      getRowId: (row: TicketRow) => getTicketId(row) ?? String(row.id_reclamation ?? ''),
      defaultColumn: { minSize: BOARD_DATA_COLUMN_MIN_WIDTH },
      enableColumnResizing: true,
      enableColumnPinning: true,
      manualSorting: ticketServerSort(sorting[0]) != null,
      onSortingChange: setSorting,
      onColumnVisibilityChange: handleColumnVisibilityChange,
      onColumnOrderChange: handleColumnOrderChange,
      onColumnPinningChange: handleColumnPinningChange,
      state: {
        sorting,
        columnVisibility,
        columnOrder: tableColumnOrder,
        columnPinning,
        columnSizing: persistedSizing
      }
    }),
    [
      data,
      tableColumns,
      sorting,
      columnVisibility,
      tableColumnOrder,
      columnPinning,
      persistedSizing,
      handleColumnVisibilityChange,
      handleColumnOrderChange,
      handleColumnPinningChange
    ]
  )

  const dataTable = useTable(tableOptions)
  const tableRows = dataTable.getRowModel().rows
  const headerGroups = dataTable.getHeaderGroups()
  const leafHeaders = headerGroups[0]?.headers ?? []

  const total = meta?.total ?? 0
  const rangeStart = total === 0 ? 0 : offset + 1
  const rangeEnd = offset + data.length
  const paginationLabel = `${rangeStart}–${rangeEnd} / ${total}`
  const hasActiveFilters = hasActiveColumnFilters(columnFilters)
  const hiddenSet = useMemo(() => new Set(hiddenColumns), [hiddenColumns])

  const selection = useMemo(
    () => ({
      checkedIds,
      disabled: selectionDisabled,
      onCheckedChange: (id: string, checked: boolean, options?: { shiftKey?: boolean }) => {
        if (options?.shiftKey && lastClickedIdRef.current) {
          const from = visibleRowIds.indexOf(lastClickedIdRef.current)
          const to = visibleRowIds.indexOf(id)
          if (from !== -1 && to !== -1) {
            const [start, end] = from < to ? [from, to] : [to, from]
            const rangeIds = new Set(visibleRowIds.slice(start, end + 1))
            const matchingRows = data.filter((entry) => {
              const entryId = getTicketId(entry)
              return entryId != null && rangeIds.has(entryId)
            })
            onSelectionToggleMany(matchingRows, checked)
            lastClickedIdRef.current = id
            return
          }
        }
        lastClickedIdRef.current = id
        const row = data.find((entry) => getTicketId(entry) === id) ?? null
        onSelectionChange(id, checked, checked ? row : null)
      },
      onToggleMany: (ids: readonly string[], checked: boolean) => {
        const idSet = new Set(ids)
        const matchingRows = data.filter((entry) => {
          const id = getTicketId(entry)
          return id != null && idSet.has(id)
        })
        onSelectionToggleMany(matchingRows, checked)
      }
    }),
    [checkedIds, data, onSelectionChange, onSelectionToggleMany, selectionDisabled, visibleRowIds]
  )

  const tabs = useMemo<BoardTabItem[]>(
    () =>
      buckets.map((bucket) => ({
        id: bucket.id,
        label: bucket.label,
        count: meta?.bucket_counts?.[bucket.id]
      })),
    [buckets, meta?.bucket_counts]
  )

  if (hidden) return null

  const filteredEmpty = !showSkeleton && !error && total === 0 && hasActiveFilters
  const phaseEmpty = !showSkeleton && !error && total === 0 && !hasActiveFilters

  const actions = (
    <BoardToolbarActions
      summary={
        !showSkeleton && (canPrevPage || canNextPage) ? (
          <div className="flex items-center gap-1">
            <span className="text-muted-foreground pe-1 text-xs tabular-nums">
              {paginationLabel}
            </span>
            <Button
              type="button"
              variant="outline"
              size="icon-sm"
              aria-label="Page précédente"
              onClick={prevPage}
              disabled={!canPrevPage}
            >
              <ChevronLeft />
            </Button>
            <Button
              type="button"
              variant="outline"
              size="icon-sm"
              aria-label="Page suivante"
              onClick={nextPage}
              disabled={!canNextPage}
            >
              <ChevronRight />
            </Button>
          </div>
        ) : null
      }
      hasActiveFilters={hasActiveFilters && !showSkeleton}
      onClearFilters={handleClearAllFilters}
      hasActiveSorting={sorting.length > 0 && !showSkeleton}
      onClearSorting={() => setSorting([])}
      columnIds={menuColumns.map((col) => col.name)}
      isColumnVisible={(name) => !hiddenSet.has(name)}
      onToggleColumn={handleToggleColumn}
      loading={loading}
      onRefresh={onRefresh}
    />
  )

  return (
    <BoardSelectionProvider value={selection}>
      <BoardCanvas
        tabs={tabs}
        activeTab={activeBucket}
        onTabChange={onBucketChange}
        actions={actions}
        selectionDock={selectionDock}
      >
        {(scrollRef) =>
          error ? (
            <BoardStatusLine alert>{error}</BoardStatusLine>
          ) : filteredEmpty ? (
            <BoardStatusLine>Aucune réclamation ne correspond aux filtres.</BoardStatusLine>
          ) : phaseEmpty ? (
            <BoardStatusLine>Aucune réclamation dans ce panier.</BoardStatusLine>
          ) : showSkeleton ? (
            <BoardTableSkeleton
              columnIds={SKELETON_TICKET_COLUMN_IDS}
              label="Chargement des réclamations"
            />
          ) : (
            <BoardDualTable
              headerGroups={headerGroups}
              leafHeaders={leafHeaders}
              rows={tableRows}
              scrollRef={scrollRef}
              emptyMessage="Aucune réclamation importée."
              onCommitColumnSize={handleCommitColumnSize}
              renderRow={(row, { index, measureRef }) => (
                <BoardTableDataRow
                  row={row}
                  index={index}
                  measureRef={measureRef}
                  rowId={getTicketId(row.original) ?? row.id}
                  selected={row.id === selectedId}
                  onActivate={onRowClick}
                />
              )}
            />
          )
        }
      </BoardCanvas>
    </BoardSelectionProvider>
  )
})
