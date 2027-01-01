import {
  type InsuranceCaseRow,
  insuranceTabForStatus,
  type InsuranceTabId
} from '@pierre/shared/insurance'
import { useState } from 'react'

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
  BoardToolbarActions
} from '@/shared/components/board/board-surface'
import {
  type CaseBulkAction,
  CaseBulkActionDialog
} from '@/shared/components/board/case-bulk-action-dialog'
import { BoardTable } from '@/shared/components/table/board-table'
import { BoardTableSkeleton } from '@/shared/components/table/board-table-skeleton'
import { useBoardQuery } from '@/shared/hooks/use-board-query'
import { extractExtraColumns } from '@/shared/hooks/use-board-table-preferences'
import { useCaseBulkActions } from '@/shared/hooks/use-case-bulk-actions'
import { useUnreadCaseIds } from '@/shared/hooks/use-unread-case-ids'
import { useOrgUsersVersion } from '@/shared/hooks/use-user-avatar'
import { applyTagOperation, toastBulkResult } from '@/shared/lib/board-bulk'
import { insuranceSetup, useCustomizationStatus } from '@/shared/lib/instance-customization'
import { resolveInsuranceSettings } from '@/shared/lib/ui-settings/insurance'
import { cn } from '@/shared/lib/utils'

import { InsuranceCaseDrawer } from './components/insurance-case-drawer'
import { buildInsuranceColumns } from './components/insurance-columns'
import {
  filterInsuranceRows,
  INSURANCE_DEFAULT_COLUMNS,
  useInsuranceTablePreferences
} from './hooks/use-insurance-table-preferences'

const SKELETON_COLS = ['selection', ...INSURANCE_DEFAULT_COLUMNS] as const
const EMPTY: InsuranceCaseRow[] = []
const PROMPTS = {
  reponse:
    'Rédige une proposition de relance ou de réponse adaptée à la situation d’assurance du bail. Ne l’envoie pas.',
  synthese:
    'Rédige une synthèse opérationnelle interne du dossier d’assurance habitation pour le gestionnaire.'
} as const
const TABS: readonly { id: InsuranceTabId; label: string }[] = [
  { id: 'anomalies', label: 'Anomalies' },
  { id: 'en_cours', label: 'Workflow automatique en cours' },
  { id: 'renouvele', label: 'Récemment renouvelé' }
]
function getId(r: InsuranceCaseRow) {
  return r.id_bail
}
function tabOf(r: InsuranceCaseRow) {
  return insuranceTabForStatus(r.statut)
}
function isTab(v: string): v is InsuranceTabId {
  return v === 'anomalies' || v === 'en_cours' || v === 'renouvele'
}

export function InsuranceView(p: {
  hidden: boolean
  url: string | undefined
  userLogin: string
  notifications: NotificationsApi
}) {
  useCustomizationStatus()
  const { config } = insuranceSetup()
  const uiSettings = resolveInsuranceSettings(useResolvedUiSettings().insurance)
  const { contextTarget } = useActivityRailContextTarget()
  const orgUsersVersion = useOrgUsersVersion()

  const { data, loaded, loading, error, reload } = useBoardQuery({
    enabled: !p.hidden,
    key: p.url,
    fetcher: async () =>
      p.url && serverApi.getInsurance
        ? ((await serverApi.getInsurance({ url: p.url }))?.data?.cases ?? null)
        : null,
    errorMessage: 'Impossible de charger les dossiers d’assurance.'
  })
  const cases = data ?? EMPTY

  const [activeTab, setActiveTab] = useState<InsuranceTabId>('anomalies')
  const [drawer, setDrawer] = useState({
    id: null as string | null,
    open: false,
    token: 0
  })
  const [bulkKind, setBulkKind] = useState<CaseBulkAction['kind'] | null>(null)

  const prefs = useInsuranceTablePreferences(extractExtraColumns(cases))
  const tabRows = cases.filter((r) => tabOf(r) === activeTab)
  const filtered = filterInsuranceRows(cases, prefs.columnFilters)
  const visibleRows = filtered.filter((r) => tabOf(r) === activeTab)
  const counts: Record<InsuranceTabId, number> = {
    anomalies: 0,
    en_cours: 0,
    renouvele: 0
  }
  for (const r of filtered) counts[tabOf(r)] += 1

  const unreadIds = useUnreadCaseIds(p.notifications.rows, 'assurances')
  const bulk = useCaseBulkActions<InsuranceCaseRow>({
    url: p.url,
    module: 'assurances',
    skill: 'insurance',
    missionPrompts: PROMPTS,
    getId,
    pierrePayload: (r, _id, context) => ({ id_bail: r.id_bail, context }),
    applyPhase: () => Promise.resolve(false),
    applyTag: (r, id, op, tag, write) =>
      write({
        module: 'assurances',
        targetRef: id,
        type: 'changement',
        field: 'etiquettes',
        after: applyTagOperation(r.etiquettes, op, tag)
      }),
    onSucceeded: async () => {
      await reload()
      await p.notifications.refresh()
    }
  })

  const visibleIds = visibleRows.map(getId)
  const { checkedIds, selection, clear, replace } = useBoardRowSelection({
    allIds: cases.map(getId),
    visibleIds,
    disabled: bulk.running
  })

  const columns =
    orgUsersVersion < 0
      ? []
      : buildInsuranceColumns({
          allRows: tabRows,
          allDataColumnIds: prefs.allDataColumnIds,
          visibleRowIds: visibleIds,
          uiSettings,
          unreadCaseIds: unreadIds,
          columnFilters: prefs.columnFilters,
          onColumnFiltersChange: prefs.setColumnFilters,
          columnValues: prefs.columnValues,
          onColumnValuesChange: prefs.setColumnValues
        })

  const countText = !tabRows.length
    ? null
    : visibleRows.length !== tabRows.length
      ? `${visibleRows.length} / ${tabRows.length} baux`
      : `${tabRows.length} ${tabRows.length === 1 ? 'bail' : 'baux'}`

  const actions = (
    <BoardToolbarActions
      summary={
        countText && (
          <span className="text-muted-foreground pe-1 text-xs tabular-nums">{countText}</span>
        )
      }
      hasActiveFilters={prefs.hasActiveColumnFilters}
      onClearFilters={prefs.clearColumnFilters}
      hasActiveSorting={prefs.hasActiveColumnSorting}
      onClearSorting={prefs.clearColumnSorting}
      columnIds={prefs.allDataColumnIds}
      isColumnVisible={(id) => prefs.columnVisibility[id] !== false}
      onToggleColumn={prefs.toggleColumnVisibility}
      loading={loading}
      onRefresh={() => void reload()}
    />
  )

  async function runBulk(action: CaseBulkAction) {
    const byId = new Map(cases.map((r) => [r.id_bail, r]))
    const rows = [...checkedIds]
      .map((id) => byId.get(id))
      .filter((r): r is InsuranceCaseRow => r != null)
    const res = await bulk.run(rows, action)
    setBulkKind(null)
    replace(res.failed)
    toastBulkResult(res, { singular: 'dossier', plural: 'dossiers' })
  }

  return (
    <div
      data-tab-panel
      className={cn(
        'bg-background relative min-h-0 min-w-0 flex-1 flex-col overflow-hidden',
        p.hidden ? 'hidden' : 'flex'
      )}
    >
      {!p.hidden &&
        (error && !cases.length ? (
          <BoardCanvas actions={actions}>
            {() => <BoardStatusLine alert>{error}</BoardStatusLine>}
          </BoardCanvas>
        ) : (
          <BoardSelectionProvider value={selection}>
            <BoardCanvas
              tabs={TABS.map((t) => ({ ...t, count: counts[t.id] }))}
              activeTab={activeTab}
              onTabChange={(next) => isTab(next) && setActiveTab(next)}
              actions={actions}
              selectionDock={
                checkedIds.size > 0 ? (
                  <BoardSelectionDock
                    count={checkedIds.size}
                    noun="dossier"
                    disabled={bulk.running}
                    onClear={clear}
                    onSelectAction={setBulkKind}
                  />
                ) : undefined
              }
            >
              {(scrollRef) =>
                !loaded && !error ? (
                  <BoardTableSkeleton
                    columnIds={SKELETON_COLS}
                    label="Chargement des dossiers d’assurance"
                  />
                ) : (
                  <BoardTable
                    rows={visibleRows}
                    columns={columns}
                    getRowId={getId}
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
                    selectedId={drawer.id}
                    onRowClick={(r) =>
                      setDrawer((d) => ({
                        id: r.id_bail,
                        open: true,
                        token: d.token + 1
                      }))
                    }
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
        ))}

      <InsuranceCaseDrawer
        url={p.url}
        userLogin={p.userLogin}
        open={drawer.open && contextTarget == null}
        onOpenChange={(open) => setDrawer((d) => ({ ...d, open }))}
        sheetOpenToken={drawer.token}
        caseRow={cases.find((r) => r.id_bail === drawer.id) ?? null}
        onMutated={() => void reload()}
        onAdvanceAfterDecision={(decidedId) => {
          const next = visibleRows.find((r) => r.statut === 'a_valider' && r.id_bail !== decidedId)
          if (next) setDrawer((d) => ({ ...d, id: next.id_bail, token: d.token + 1 }))
        }}
        onNavigateCase={(dir) => {
          if (!visibleRows.length) return
          const i = visibleRows.findIndex((r) => r.id_bail === drawer.id)
          const target =
            visibleRows[
              i === -1
                ? 0
                : dir === 'next'
                  ? Math.min(visibleRows.length - 1, i + 1)
                  : Math.max(0, i - 1)
            ]
          if (target && target.id_bail !== drawer.id)
            setDrawer((d) => ({ ...d, id: target.id_bail }))
        }}
      />

      <CaseBulkActionDialog
        open={bulkKind != null}
        initialKind={bulkKind ?? 'tag'}
        countLabel={`${checkedIds.size} dossier${checkedIds.size > 1 ? 's' : ''}`}
        description="Appliquer une action en lot sur les dossiers d’assurance sélectionnés."
        phaseChoiceLabel=""
        phaseFieldLabel=""
        phasePlaceholder=""
        phases={[]}
        tags={config.tags}
        progress={bulk.progress}
        progressLabel={(pr) => `Traitement ${pr.index} / ${pr.total}…`}
        pierreHint="Pierre analyse chaque bail via sa chronologie et publie un brouillon dans l’historique."
        onClose={() => setBulkKind(null)}
        onStop={bulk.stop}
        onSubmit={runBulk}
      />
    </div>
  )
}
