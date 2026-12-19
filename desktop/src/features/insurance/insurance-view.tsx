import {
  type InsuranceCaseRow,
  insuranceTabForStatus,
  type InsuranceTabId
} from '@pierre/shared/insurance'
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
import { useCaseBulkActions } from '@/shared/hooks/use-case-bulk-actions'
import { useOrgUsersVersion } from '@/shared/hooks/use-user-avatar'
import { applyTagOperation, toastBulkResult } from '@/shared/lib/board-bulk'
import { insuranceSetup, useCustomizationStatus } from '@/shared/lib/instance-customization'
import { resolveInsuranceSettings } from '@/shared/lib/ui-settings/schema'
import { cn } from '@/shared/lib/utils'

import { InsuranceCaseDrawer } from './components/insurance-case-drawer'
import { buildInsuranceColumns } from './components/insurance-columns'
import {
  extractInsuranceExtraColumns,
  filterInsuranceRows,
  INSURANCE_DEFAULT_COLUMNS,
  useInsuranceTablePreferences
} from './hooks/use-insurance-table-preferences'

const SKELETON_COLUMN_IDS = ['selection', ...INSURANCE_DEFAULT_COLUMNS] as const
const INSURANCE_MISSION_PROMPTS = {
  reponse:
    'Rédige une proposition de relance ou de réponse adaptée à la situation d’assurance du bail. Ne l’envoie pas.',
  synthese:
    'Rédige une synthèse opérationnelle interne du dossier d’assurance habitation pour le gestionnaire.'
} as const
const INSURANCE_TABS: readonly { id: InsuranceTabId; label: string }[] = [
  { id: 'anomalies', label: 'Anomalies' },
  { id: 'en_cours', label: 'Workflow automatique en cours' },
  { id: 'renouvele', label: 'Récemment renouvelé' }
]
const getInsuranceRowId = (row: InsuranceCaseRow) => row.id_bail

type InsuranceViewProps = {
  hidden: boolean
  url: string | undefined
  userLogin: string
  notifications: NotificationsApi
}

export function InsuranceView({ hidden, url, userLogin, notifications }: InsuranceViewProps) {
  useCustomizationStatus()
  const { config } = insuranceSetup()
  const uiSettings = resolveInsuranceSettings(useResolvedUiSettings().insurance)
  const { contextTarget } = useActivityRailContextTarget()
  const orgUsersVersion = useOrgUsersVersion()

  const [cases, setCases] = useState<InsuranceCaseRow[]>([])
  const [loaded, setLoaded] = useState(false)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [activeTab, setActiveTab] = useState<InsuranceTabId>('anomalies')
  const [selectedBailId, setSelectedBailId] = useState<string | null>(null)
  const [drawerOpen, setDrawerOpen] = useState(false)
  const [sheetOpenToken, setSheetOpenToken] = useState(0)
  const [highlightActivityId, setHighlightActivityId] = useState<number | undefined>(undefined)
  const [bulkDialog, setBulkDialog] = useState<{ open: boolean; kind: CaseBulkAction['kind'] }>({
    open: false,
    kind: 'tag'
  })

  const reload = useCallback(async () => {
    if (!url || !serverApi.getInsurance) return
    setLoading(true)
    setError(null)
    try {
      const response = await serverApi.getInsurance({ url })
      if (!response?.data) {
        setError('Impossible de charger les dossiers d’assurance.')
        return
      }
      setCases(response.data.cases)
      setLoaded(true)
    } catch {
      setError('Impossible de charger les dossiers d’assurance.')
    } finally {
      setLoading(false)
    }
  }, [url])

  useEffect(() => {
    if (hidden || !url || !serverApi.getInsurance) return
    let cancelled = false
    void serverApi
      .getInsurance({ url })
      .then((response) => {
        if (cancelled) return
        if (!response?.data) {
          setError('Impossible de charger les dossiers d’assurance.')
          return
        }
        setError(null)
        setCases(response.data.cases)
        setLoaded(true)
      })
      .catch(() => {
        if (!cancelled) setError('Impossible de charger les dossiers d’assurance.')
      })
    return () => {
      cancelled = true
    }
  }, [hidden, url])

  const effectiveDrawerOpen = drawerOpen && contextTarget == null

  const extraCols = useMemo(() => extractInsuranceExtraColumns(cases), [cases])
  const prefs = useInsuranceTablePreferences(extraCols)

  const tabRows = useMemo(
    () => cases.filter((row) => insuranceTabForStatus(row.statut) === activeTab),
    [activeTab, cases]
  )
  const filteredAll = useMemo(
    () => filterInsuranceRows(cases, prefs.columnFilters),
    [cases, prefs.columnFilters]
  )
  const countsByTab = useMemo(() => {
    const counts: Record<InsuranceTabId, number> = {
      anomalies: 0,
      en_cours: 0,
      renouvele: 0
    }
    for (const row of filteredAll) {
      counts[insuranceTabForStatus(row.statut)] += 1
    }
    return counts
  }, [filteredAll])

  const visibleRows = useMemo(
    () => filteredAll.filter((row) => insuranceTabForStatus(row.statut) === activeTab),
    [activeTab, filteredAll]
  )

  const unreadCaseIds = useMemo(() => {
    const set = new Set<string>()
    for (const row of notifications.rows) {
      if (row.module === 'assurances' && !row.read && row.targetRef) {
        set.add(row.targetRef)
      }
    }
    return set
  }, [notifications.rows])

  const bulk = useCaseBulkActions<InsuranceCaseRow>({
    url,
    module: 'assurances',
    skill: 'insurance',
    missionPrompts: INSURANCE_MISSION_PROMPTS,
    getId: getInsuranceRowId,
    pierrePayload: (row, _id, context) => ({ id_bail: row.id_bail, context }),
    applyPhase: () => Promise.resolve(false),
    applyTag: (row, id, operation, tag, write) =>
      write({
        module: 'assurances',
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

  const allIds = useMemo(() => cases.map(getInsuranceRowId), [cases])
  const visibleRowIds = useMemo(() => visibleRows.map(getInsuranceRowId), [visibleRows])
  const { checkedIds, selection, clear, replace } = useBoardRowSelection({
    allIds,
    visibleIds: visibleRowIds,
    disabled: bulk.running
  })

  const selectedCase = useMemo(
    () => cases.find((row) => row.id_bail === selectedBailId) ?? null,
    [cases, selectedBailId]
  )

  const handleRowClick = useCallback((row: InsuranceCaseRow) => {
    setSelectedBailId(row.id_bail)
    setHighlightActivityId(undefined)
    setSheetOpenToken((n) => n + 1)
    setDrawerOpen(true)
  }, [])

  const handleAdvanceAfterDecision = useCallback(
    (decidedBailId: string) => {
      const nextPending = visibleRows.find(
        (row) => row.statut === 'a_valider' && row.id_bail !== decidedBailId
      )
      if (!nextPending) return
      setSelectedBailId(nextPending.id_bail)
      setHighlightActivityId(undefined)
      setSheetOpenToken((n) => n + 1)
    },
    [visibleRows]
  )

  const handleNavigateCase = useCallback(
    (direction: 'next' | 'prev') => {
      if (visibleRows.length === 0) return
      const currentIdx = visibleRows.findIndex((row) => row.id_bail === selectedBailId)
      if (currentIdx === -1) {
        const first = visibleRows[0]
        if (first) setSelectedBailId(first.id_bail)
        return
      }
      const nextIdx =
        direction === 'next'
          ? Math.min(visibleRows.length - 1, currentIdx + 1)
          : Math.max(0, currentIdx - 1)
      const target = visibleRows[nextIdx]
      if (target && target.id_bail !== selectedBailId) {
        setSelectedBailId(target.id_bail)
        setHighlightActivityId(undefined)
      }
    },
    [selectedBailId, visibleRows]
  )

  useRegisterNavigationHandlers('insurance', {
    getSnapshot: () => ({
      activityTarget:
        drawerOpen && selectedCase
          ? {
              view: 'insurance',
              id_bail: selectedCase.id_bail,
              activityId: highlightActivityId
            }
          : undefined
    }),
    applySnapshot: (snapshot) => {
      const target = snapshot.activityTarget
      if (target?.view !== 'insurance') return
      const match = cases.find((row) => row.id_bail === target.id_bail)
      if (!match) return
      setActiveTab(insuranceTabForStatus(match.statut))
      setSelectedBailId(match.id_bail)
      setHighlightActivityId(target.activityId)
      setSheetOpenToken((n) => n + 1)
      setDrawerOpen(true)
    }
  })

  const handleBulkSubmit = useCallback(
    async (action: CaseBulkAction) => {
      const byId = new Map(cases.map((row) => [row.id_bail, row]))
      const rows = [...checkedIds]
        .map((id) => byId.get(id))
        .filter((row): row is InsuranceCaseRow => row != null)
      const result = await bulk.run(rows, action)
      setBulkDialog((prev) => ({ ...prev, open: false }))
      replace(result.failed)
      toastBulkResult(result, { singular: 'dossier', plural: 'dossiers' })
    },
    [bulk, cases, checkedIds, replace]
  )

  const columns = useMemo(() => {
    if (orgUsersVersion < 0) return []
    return buildInsuranceColumns({
      allRows: tabRows,
      allDataColumnIds: prefs.allDataColumnIds,
      visibleRowIds,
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
    uiSettings,
    unreadCaseIds,
    visibleRowIds
  ])

  const tabs = useMemo<BoardTabItem[]>(
    () =>
      INSURANCE_TABS.map((tab) => ({
        id: tab.id,
        label: tab.label,
        count: countsByTab[tab.id]
      })),
    [countsByTab]
  )

  const countText =
    tabRows.length === 0
      ? null
      : visibleRows.length !== tabRows.length
        ? `${visibleRows.length} / ${tabRows.length} baux`
        : `${tabRows.length} ${tabRows.length === 1 ? 'bail' : 'baux'}`

  const showSkeleton = !loaded && !error

  const actions = (
    <BoardToolbarActions
      summary={
        countText ? (
          <span className="text-muted-foreground pe-1 text-xs tabular-nums">{countText}</span>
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
      {error && cases.length === 0 ? (
        <BoardCanvas actions={actions}>
          {() => <BoardStatusLine alert>{error}</BoardStatusLine>}
        </BoardCanvas>
      ) : (
        <BoardSelectionProvider value={selection}>
          <BoardCanvas
            tabs={tabs}
            activeTab={activeTab}
            onTabChange={(next) => {
              if (next === 'anomalies' || next === 'en_cours' || next === 'renouvele') {
                setActiveTab(next)
              }
            }}
            actions={actions}
            selectionDock={
              checkedIds.size > 0 ? (
                <BoardSelectionDock
                  count={checkedIds.size}
                  noun="dossier"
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
                  label="Chargement des dossiers d’assurance"
                />
              ) : (
                <BoardTable
                  rows={visibleRows}
                  columns={columns}
                  getRowId={getInsuranceRowId}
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
                  selectedId={selectedBailId}
                  onRowClick={handleRowClick}
                  emptyMessage={
                    prefs.hasActiveColumnFilters
                      ? 'Aucun dossier ne correspond aux filtres actifs.'
                      : 'Aucun bail dans cet onglet.'
                  }
                  scrollRef={scrollRef}
                />
              )
            }
          </BoardCanvas>
        </BoardSelectionProvider>
      )}

      <InsuranceCaseDrawer
        url={url}
        userLogin={userLogin}
        open={effectiveDrawerOpen}
        onOpenChange={setDrawerOpen}
        sheetOpenToken={sheetOpenToken}
        caseRow={selectedCase}
        highlightActivityId={highlightActivityId}
        onMutated={() => void reload()}
        onAdvanceAfterDecision={handleAdvanceAfterDecision}
        onNavigateCase={handleNavigateCase}
      />

      <CaseBulkActionDialog
        open={bulkDialog.open}
        initialKind={bulkDialog.kind}
        countLabel={`${checkedIds.size} dossier${checkedIds.size > 1 ? 's' : ''}`}
        description="Appliquer une action en lot sur les dossiers d’assurance sélectionnés."
        phaseChoiceLabel=""
        phaseFieldLabel=""
        phasePlaceholder=""
        phases={[]}
        tags={config.tags}
        progress={bulk.progress}
        progressLabel={(p) => `Traitement ${p.index} / ${p.total}…`}
        pierreHint="Pierre analyse chaque bail via sa chronologie et publie un brouillon dans l’historique."
        onClose={() => setBulkDialog((prev) => ({ ...prev, open: false }))}
        onStop={bulk.stop}
        onSubmit={handleBulkSubmit}
      />
    </div>
  )
}
