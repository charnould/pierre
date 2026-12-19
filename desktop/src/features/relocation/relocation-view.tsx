import {
  effectiveRelocationBuckets,
  type RelocationRotation,
  resolveRelocationBucket
} from '@pierre/shared/relocation'
import { ArrowRightLeft } from 'lucide-react'
import { useCallback, useEffect, useMemo, useState } from 'react'

import { useRegisterNavigationHandlers } from '@/contexts/navigation-history-context'
import { useResolvedUiSettings } from '@/contexts/ui-settings-context'
import type { NotificationsApi } from '@/features/activity/hooks/use-notifications'
import { useActivityRailContextTarget } from '@/features/activity/lib/activity-rail-context'
import { serverApi } from '@/shared/api'
import {
  BoardSelectionProvider,
  useBoardRowSelection
} from '@/shared/components/board/board-selection'
import {
  BoardCanvas,
  BoardSelectionDock,
  BoardStatusLine,
  type BoardTabItem,
  BoardToolbarActions
} from '@/shared/components/board/board-surface'
import {
  type CaseBulkAction,
  CaseBulkActionDialog
} from '@/shared/components/board/case-bulk-action-dialog'
import { BoardTable } from '@/shared/components/table/board-table'
import { BoardTableSkeleton } from '@/shared/components/table/board-table-skeleton'
import {
  Empty,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle
} from '@/shared/components/ui/empty'
import { useCaseBulkActions } from '@/shared/hooks/use-case-bulk-actions'
import { useOrgUsersVersion } from '@/shared/hooks/use-user-avatar'
import { applyTagOperation, toastBulkResult } from '@/shared/lib/board-bulk'
import { relocationSetup, useCustomizationStatus } from '@/shared/lib/instance-customization'
import { resolveRelocationSettings } from '@/shared/lib/ui-settings/schema'
import { cn } from '@/shared/lib/utils'

import { buildRelocationColumns } from './components/relocation-columns'
import { RelocationLotDrawer } from './components/relocation-lot-drawer'
import {
  extractRelocationExtraColumns,
  filterRelocationRows,
  RELOCATION_DEFAULT_COLUMNS,
  useRelocationTablePreferences
} from './hooks/use-relocation-table-preferences'
import { formatEuros } from './lib/relocation-format'

const SKELETON_COLUMN_IDS = ['selection', ...RELOCATION_DEFAULT_COLUMNS] as const
const RELOCATION_MISSION_PROMPTS = {
  reponse: 'Rédige une proposition de message adaptée à la situation du lot. Ne l’envoie pas.',
  synthese:
    'Rédige une synthèse opérationnelle interne de la rotation pour le chargé de relocation.'
} as const
const getRelocationRowId = (row: RelocationRotation) => row.id_dossier

type RelocationViewProps = {
  hidden: boolean
  url: string | undefined
  userLogin: string
  notifications: NotificationsApi
}

export function RelocationView({ hidden, url, userLogin, notifications }: RelocationViewProps) {
  useCustomizationStatus()
  const { config } = relocationSetup()
  const uiSettings = resolveRelocationSettings(useResolvedUiSettings().relocation)
  const { contextTarget } = useActivityRailContextTarget()
  const orgUsersVersion = useOrgUsersVersion()

  const [today, setToday] = useState('')
  const [missingTables, setMissingTables] = useState<Array<'patrimoine' | 'baux'>>([])
  const [rotations, setRotations] = useState<RelocationRotation[]>([])
  const [loaded, setLoaded] = useState(false)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [requestedBucket, setRequestedBucket] = useState<string | null>(null)
  const [selectedDossierId, setSelectedDossierId] = useState<string | null>(null)
  const [drawerOpen, setDrawerOpen] = useState(false)
  const [sheetOpenToken, setSheetOpenToken] = useState(0)
  const [highlightActivityId, setHighlightActivityId] = useState<number | undefined>(undefined)
  const [bulkDialog, setBulkDialog] = useState<{ open: boolean; kind: CaseBulkAction['kind'] }>({
    open: false,
    kind: 'phase'
  })

  const reload = useCallback(async () => {
    if (!url || !serverApi.getRelocation) return
    setLoading(true)
    setError(null)
    try {
      const response = await serverApi.getRelocation({ url })
      if (!response?.data) {
        setError('Impossible de charger les données de relocation.')
        return
      }
      setToday(response.data.today)
      setMissingTables(response.data.missingTables)
      setRotations(response.data.rotations)
      setLoaded(true)
    } catch {
      setError('Impossible de charger les données de relocation.')
    } finally {
      setLoading(false)
    }
  }, [url])

  useEffect(() => {
    if (hidden || !url || !serverApi.getRelocation) return
    let cancelled = false
    void serverApi
      .getRelocation({ url })
      .then((response) => {
        if (cancelled) return
        if (!response?.data) {
          setError('Impossible de charger les données de relocation.')
          return
        }
        setError(null)
        setToday(response.data.today)
        setMissingTables(response.data.missingTables)
        setRotations(response.data.rotations)
        setLoaded(true)
      })
      .catch(() => {
        if (!cancelled) setError('Impossible de charger les données de relocation.')
      })
    return () => {
      cancelled = true
    }
  }, [hidden, url])

  const effectiveDrawerOpen = drawerOpen && contextTarget == null

  const extraCols = useMemo(() => extractRelocationExtraColumns(rotations), [rotations])
  const prefs = useRelocationTablePreferences(extraCols)

  const allBuckets = useMemo(() => effectiveRelocationBuckets(config.buckets), [config.buckets])
  const canSwitchBucket = allBuckets.length > 1
  const activeBucket = useMemo(
    () => resolveRelocationBucket(requestedBucket, allBuckets),
    [allBuckets, requestedBucket]
  )

  const tabRows = useMemo(
    () =>
      rotations.filter((row) => resolveRelocationBucket(row.etape, allBuckets) === activeBucket),
    [activeBucket, allBuckets, rotations]
  )
  const statusTotalCount = tabRows.length

  const filteredAll = useMemo(
    () => filterRelocationRows(rotations, prefs.columnFilters),
    [prefs.columnFilters, rotations]
  )

  const countsByBucket = useMemo(() => {
    const counts: Record<string, number> = {}
    for (const bucket of allBuckets) counts[bucket] = 0
    for (const row of filteredAll) {
      const resolved = resolveRelocationBucket(row.etape, allBuckets)
      counts[resolved] = (counts[resolved] ?? 0) + 1
    }
    return counts
  }, [allBuckets, filteredAll])

  const visibleRows = useMemo(
    () =>
      filteredAll.filter((row) => resolveRelocationBucket(row.etape, allBuckets) === activeBucket),
    [activeBucket, allBuckets, filteredAll]
  )

  const totalVacancyLoss = useMemo(
    () => visibleRows.reduce((sum, row) => sum + (row.perte_vacance_en_euros ?? 0), 0),
    [visibleRows]
  )

  const unreadCaseIds = useMemo(() => {
    const set = new Set<string>()
    for (const row of notifications.rows) {
      if (row.module === 'relocation' && !row.read && row.targetRef) {
        set.add(row.targetRef)
      }
    }
    return set
  }, [notifications.rows])

  const bulk = useCaseBulkActions<RelocationRotation>({
    url,
    module: 'relocation',
    skill: 'relocation',
    missionPrompts: RELOCATION_MISSION_PROMPTS,
    getId: getRelocationRowId,
    pierrePayload: (row, _id, context) => ({ id_lot: row.id_lot, context }),
    applyPhase: (_row, id, phase, write) =>
      write({
        module: 'relocation',
        targetRef: id,
        type: 'changement',
        field: 'etape',
        after: phase
      }),
    applyTag: (row, id, operation, tag, write) =>
      write({
        module: 'relocation',
        targetRef: id,
        type: 'changement',
        field: 'etiquettes',
        after: applyTagOperation(row.etiquettes, operation, tag)
      }),
    onSucceeded: async () => {
      await reload()
      await notifications.refresh()
    }
  })

  const allIds = useMemo(() => rotations.map(getRelocationRowId), [rotations])
  const visibleRowIds = useMemo(() => visibleRows.map(getRelocationRowId), [visibleRows])
  const { checkedIds, selection, clear, replace } = useBoardRowSelection({
    allIds,
    visibleIds: visibleRowIds,
    disabled: bulk.running
  })

  const selectedRotation = useMemo(
    () => rotations.find((r) => r.id_dossier === selectedDossierId) ?? null,
    [rotations, selectedDossierId]
  )

  const handleRowClick = useCallback((row: RelocationRotation) => {
    setSelectedDossierId(row.id_dossier)
    setHighlightActivityId(undefined)
    setSheetOpenToken((n) => n + 1)
    setDrawerOpen(true)
  }, [])

  useRegisterNavigationHandlers('relocation', {
    getSnapshot: () => ({
      activityTarget:
        drawerOpen && selectedRotation
          ? {
              view: 'relocation',
              id_lot: selectedRotation.id_lot,
              rotationId: selectedRotation.id_dossier,
              activityId: highlightActivityId
            }
          : undefined
    }),
    applySnapshot: (snapshot) => {
      const target = snapshot.activityTarget
      if (target?.view !== 'relocation') return
      const match =
        (target.rotationId
          ? rotations.find((r) => r.id_dossier === target.rotationId)
          : undefined) ?? rotations.find((r) => r.id_lot === target.id_lot)
      if (!match) return
      setRequestedBucket(resolveRelocationBucket(match.etape, allBuckets))
      setSelectedDossierId(match.id_dossier)
      setHighlightActivityId(target.activityId)
      setSheetOpenToken((n) => n + 1)
      setDrawerOpen(true)
    }
  })

  const bulkPhases = useMemo(
    () => (canSwitchBucket ? allBuckets.map((bucket) => ({ id: bucket, label: bucket })) : []),
    [allBuckets, canSwitchBucket]
  )

  const handleBulkSubmit = useCallback(
    async (action: CaseBulkAction) => {
      const byId = new Map(rotations.map((r) => [r.id_dossier, r]))
      const rows = [...checkedIds]
        .map((id) => byId.get(id))
        .filter((row): row is RelocationRotation => row != null)
      const result = await bulk.run(rows, action)
      setBulkDialog((prev) => ({ ...prev, open: false }))
      replace(result.failed)
      toastBulkResult(result, { singular: 'lot', plural: 'lots' })
    },
    [bulk, checkedIds, replace, rotations]
  )

  const columns = useMemo(() => {
    if (orgUsersVersion < 0) return []
    return buildRelocationColumns({
      allRows: tabRows,
      allDataColumnIds: prefs.allDataColumnIds,
      visibleRowIds,
      today,
      uiSettings,
      unreadCaseIds,
      columnFilters: prefs.columnFilters,
      onColumnFiltersChange: prefs.setColumnFilters,
      columnValues: prefs.columnValues,
      onColumnValuesChange: prefs.setColumnValues
    })
  }, [
    orgUsersVersion,
    prefs.allDataColumnIds,
    prefs.columnFilters,
    prefs.columnValues,
    prefs.setColumnFilters,
    prefs.setColumnValues,
    tabRows,
    today,
    uiSettings,
    unreadCaseIds,
    visibleRowIds
  ])

  const tabs = useMemo<BoardTabItem[]>(
    () =>
      allBuckets.map((bucket) => ({
        id: bucket,
        label: bucket,
        count: countsByBucket[bucket] ?? 0
      })),
    [allBuckets, countsByBucket]
  )

  const countText =
    statusTotalCount === 0
      ? null
      : visibleRows.length !== statusTotalCount
        ? `${visibleRows.length} / ${statusTotalCount} lot${statusTotalCount === 1 ? '' : 's'}`
        : `${statusTotalCount} lot${statusTotalCount === 1 ? '' : 's'}`

  const metaSummary = [countText, totalVacancyLoss > 0 ? formatEuros(totalVacancyLoss) : null]
    .filter(Boolean)
    .join(' · ')

  const showSkeleton = !loaded && !error

  const actions = (
    <BoardToolbarActions
      summary={
        metaSummary ? (
          <span className="text-muted-foreground pe-1 text-xs tabular-nums">{metaSummary}</span>
        ) : null
      }
      hasActiveFilters={prefs.hasActiveColumnFilters}
      onClearFilters={prefs.clearColumnFilters}
      hasActiveSorting={prefs.hasActiveColumnSorting}
      onClearSorting={prefs.clearColumnSorting}
      columnIds={prefs.allDataColumnIds}
      isColumnVisible={(columnId) => prefs.columnVisibility[columnId] !== false}
      onToggleColumn={prefs.toggleColumnVisibility}
      loading={loading}
      onRefresh={() => void reload()}
    />
  )

  return (
    <div
      data-tab-panel
      className={cn(
        'bg-background relative min-h-0 min-w-0 flex-1 flex-col overflow-hidden',
        hidden ? 'hidden' : 'flex'
      )}
    >
      {missingTables.length > 0 ? (
        <Empty>
          <EmptyHeader>
            <EmptyMedia variant="icon">
              <ArrowRightLeft />
            </EmptyMedia>
            <EmptyTitle>Données Core Data HLM manquantes</EmptyTitle>
            <EmptyDescription>
              Importez les tables {missingTables.join(' et ')} depuis l’Encyclopédie pour piloter la
              relocation.
            </EmptyDescription>
          </EmptyHeader>
        </Empty>
      ) : error && rotations.length === 0 ? (
        <BoardCanvas actions={actions}>
          {() => <BoardStatusLine alert>{error}</BoardStatusLine>}
        </BoardCanvas>
      ) : (
        <BoardSelectionProvider value={selection}>
          <BoardCanvas
            tabs={tabs}
            activeTab={activeBucket}
            onTabChange={(next) => setRequestedBucket(next)}
            actions={actions}
            selectionDock={
              checkedIds.size > 0 ? (
                <BoardSelectionDock
                  count={checkedIds.size}
                  noun="lot"
                  phaseLabel={canSwitchBucket ? 'Panier' : undefined}
                  disabled={bulk.running}
                  onClear={clear}
                  onSelectAction={(kind) => setBulkDialog({ open: true, kind })}
                />
              ) : undefined
            }
          >
            {(scrollRef) =>
              showSkeleton ? (
                <BoardTableSkeleton
                  columnIds={SKELETON_COLUMN_IDS}
                  label="Chargement des rotations"
                />
              ) : (
                <BoardTable
                  rows={visibleRows}
                  columns={columns}
                  getRowId={getRelocationRowId}
                  columnOrder={prefs.columnOrder}
                  onColumnOrderChange={prefs.setColumnOrder}
                  columnSizing={prefs.columnSizing}
                  onColumnSizingChange={prefs.setColumnSizing}
                  columnVisibility={prefs.columnVisibility}
                  onColumnVisibilityChange={prefs.setColumnVisibility}
                  pinnedColumns={prefs.pinnedColumns}
                  onPinnedColumnsChange={prefs.setPinnedColumns}
                  columnSorting={prefs.columnSorting}
                  onColumnSortingChange={prefs.setColumnSorting}
                  selectedId={selectedDossierId}
                  onRowClick={handleRowClick}
                  emptyMessage={
                    prefs.hasActiveColumnFilters
                      ? 'Aucun lot ne correspond aux filtres actifs.'
                      : 'Aucun lot dans ce panier.'
                  }
                  scrollRef={scrollRef}
                />
              )
            }
          </BoardCanvas>
        </BoardSelectionProvider>
      )}

      <RelocationLotDrawer
        url={url}
        userLogin={userLogin}
        today={today}
        open={effectiveDrawerOpen}
        onOpenChange={setDrawerOpen}
        sheetOpenToken={sheetOpenToken}
        rotation={selectedRotation}
        highlightActivityId={highlightActivityId}
        onMutated={() => void reload()}
      />

      <CaseBulkActionDialog
        open={bulkDialog.open}
        initialKind={bulkDialog.kind}
        countLabel={`${checkedIds.size} lot${checkedIds.size > 1 ? 's' : ''}`}
        description="Appliquer une action en lot sur les rotations sélectionnées."
        phaseChoiceLabel="Changer de panier"
        phaseFieldLabel="Panier"
        phasePlaceholder="Choisir un panier"
        phases={bulkPhases}
        tags={config.tags}
        progress={bulk.progress}
        progressLabel={(p) => `Traitement ${p.index} / ${p.total}…`}
        pierreHint="Pierre analyse chaque lot via sa chronologie et publie un brouillon dans l’historique."
        onClose={() => setBulkDialog((prev) => ({ ...prev, open: false }))}
        onStop={bulk.stop}
        onSubmit={handleBulkSubmit}
      />
    </div>
  )
}
