import {
  effectiveRelocationBuckets,
  type RelocationRotation,
  resolveRelocationBucket
} from '@pierre/shared/relocation'
import { ArrowRightLeft } from 'lucide-react'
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
import {
  Empty,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle
} from '@/shared/components/ui/empty'
import { useBoardQuery } from '@/shared/hooks/use-board-query'
import { extractExtraColumns } from '@/shared/hooks/use-board-table-preferences'
import { useCaseBulkActions } from '@/shared/hooks/use-case-bulk-actions'
import { useUnreadCaseIds } from '@/shared/hooks/use-unread-case-ids'
import { useOrgUsersVersion } from '@/shared/hooks/use-user-avatar'
import { applyTagOperation, toastBulkResult } from '@/shared/lib/board-bulk'
import { formatEuro } from '@/shared/lib/format-fr'
import { relocationSetup, useCustomizationStatus } from '@/shared/lib/instance-customization'
import { resolveRelocationSettings } from '@/shared/lib/ui-settings/relocation'
import { cn } from '@/shared/lib/utils'

import { buildRelocationColumns } from './components/relocation-columns'
import { RelocationLotDrawer } from './components/relocation-lot-drawer'
import {
  filterRelocationRows,
  RELOCATION_DEFAULT_COLUMNS,
  useRelocationTablePreferences
} from './hooks/use-relocation-table-preferences'

const SKELETON_COLS = ['selection', ...RELOCATION_DEFAULT_COLUMNS] as const
const EMPTY_ROTATIONS: RelocationRotation[] = []
const EMPTY_MISSING: Array<'patrimoine' | 'baux'> = []
const PROMPTS = {
  reponse: 'Rédige une proposition de message adaptée à la situation du lot. Ne l’envoie pas.',
  synthese:
    'Rédige une synthèse opérationnelle interne de la rotation pour le chargé de relocation.'
} as const
function getId(r: RelocationRotation) {
  return r.id_dossier
}

export function RelocationView(p: {
  hidden: boolean
  url: string | undefined
  userLogin: string
  notifications: NotificationsApi
}) {
  useCustomizationStatus()
  const { config } = relocationSetup()
  const uiSettings = resolveRelocationSettings(useResolvedUiSettings().relocation)
  const { contextTarget } = useActivityRailContextTarget()
  const orgUsersVersion = useOrgUsersVersion()

  const { data, loaded, loading, error, reload } = useBoardQuery({
    enabled: !p.hidden,
    key: p.url,
    fetcher: async () =>
      p.url && serverApi.getRelocation
        ? ((await serverApi.getRelocation({ url: p.url }))?.data ?? null)
        : null,
    errorMessage: 'Impossible de charger les données de relocation.'
  })
  const today = data?.today ?? ''
  const missingTables = data?.missingTables ?? EMPTY_MISSING
  const rotations = data?.rotations ?? EMPTY_ROTATIONS

  const [requestedBucket, setRequestedBucket] = useState<string | null>(null)
  const [drawer, setDrawer] = useState({
    id: null as string | null,
    open: false,
    token: 0
  })
  const [bulkKind, setBulkKind] = useState<CaseBulkAction['kind'] | null>(null)

  const prefs = useRelocationTablePreferences(extractExtraColumns(rotations))
  const allBuckets = effectiveRelocationBuckets(config.buckets)
  const canSwitch = allBuckets.length > 1
  const activeBucket = resolveRelocationBucket(requestedBucket, allBuckets)
  function bucketOf(r: RelocationRotation) {
    return resolveRelocationBucket(r.etape, allBuckets)
  }

  const tabRows = rotations.filter((r) => bucketOf(r) === activeBucket)
  const filtered = filterRelocationRows(rotations, prefs.columnFilters)
  const visibleRows = filtered.filter((r) => bucketOf(r) === activeBucket)
  const counts: Record<string, number> = {}
  for (const r of filtered) counts[bucketOf(r)] = (counts[bucketOf(r)] ?? 0) + 1

  const totalLoss = visibleRows.reduce((s, r) => s + (r.perte_vacance_en_euros ?? 0), 0)
  const unreadIds = useUnreadCaseIds(p.notifications.rows, 'relocation')

  const bulk = useCaseBulkActions<RelocationRotation>({
    url: p.url,
    module: 'relocation',
    skill: 'relocation',
    missionPrompts: PROMPTS,
    getId,
    pierrePayload: (r, _id, context) => ({ id_lot: r.id_lot, context }),
    applyPhase: (_r, id, phase, write) =>
      write({
        module: 'relocation',
        targetRef: id,
        type: 'changement',
        field: 'etape',
        after: phase
      }),
    applyTag: (r, id, op, tag, write) =>
      write({
        module: 'relocation',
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
    allIds: rotations.map(getId),
    visibleIds,
    disabled: bulk.running
  })

  const columns =
    orgUsersVersion < 0
      ? []
      : buildRelocationColumns({
          allRows: tabRows,
          allDataColumnIds: prefs.allDataColumnIds,
          visibleRowIds: visibleIds,
          today,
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
      ? `${visibleRows.length} / ${tabRows.length} lot${tabRows.length === 1 ? '' : 's'}`
      : `${tabRows.length} lot${tabRows.length === 1 ? '' : 's'}`
  const summary = [countText, totalLoss > 0 ? formatEuro(totalLoss) : null]
    .filter(Boolean)
    .join(' · ')

  const actions = (
    <BoardToolbarActions
      summary={
        summary && (
          <span className="text-muted-foreground pe-1 text-xs tabular-nums">{summary}</span>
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
    const byId = new Map(rotations.map((r) => [r.id_dossier, r]))
    const rows = [...checkedIds]
      .map((id) => byId.get(id))
      .filter((r): r is RelocationRotation => r != null)
    const res = await bulk.run(rows, action)
    setBulkKind(null)
    replace(res.failed)
    toastBulkResult(res, { singular: 'lot', plural: 'lots' })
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
        (missingTables.length > 0 ? (
          <Empty>
            <EmptyHeader>
              <EmptyMedia variant="icon">
                <ArrowRightLeft />
              </EmptyMedia>
              <EmptyTitle>Données Core Data HLM manquantes</EmptyTitle>
              <EmptyDescription>
                Importez les tables {missingTables.join(' et ')} depuis l’Encyclopédie pour piloter
                la relocation.
              </EmptyDescription>
            </EmptyHeader>
          </Empty>
        ) : error && !rotations.length ? (
          <BoardCanvas actions={actions}>
            {() => <BoardStatusLine alert>{error}</BoardStatusLine>}
          </BoardCanvas>
        ) : (
          <BoardSelectionProvider value={selection}>
            <BoardCanvas
              tabs={allBuckets.map((b) => ({
                id: b,
                label: b,
                count: counts[b] ?? 0
              }))}
              activeTab={activeBucket}
              onTabChange={setRequestedBucket}
              actions={actions}
              selectionDock={
                checkedIds.size > 0 ? (
                  <BoardSelectionDock
                    count={checkedIds.size}
                    noun="lot"
                    phaseLabel={canSwitch ? 'Panier' : undefined}
                    disabled={bulk.running}
                    onClear={clear}
                    onSelectAction={setBulkKind}
                  />
                ) : undefined
              }
            >
              {(scrollRef) =>
                !loaded && !error ? (
                  <BoardTableSkeleton columnIds={SKELETON_COLS} label="Chargement des rotations" />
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
                        id: r.id_dossier,
                        open: true,
                        token: d.token + 1
                      }))
                    }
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
        ))}

      <RelocationLotDrawer
        url={p.url}
        userLogin={p.userLogin}
        today={today}
        open={drawer.open && contextTarget == null}
        onOpenChange={(open) => setDrawer((d) => ({ ...d, open }))}
        sheetOpenToken={drawer.token}
        rotation={rotations.find((r) => r.id_dossier === drawer.id) ?? null}
        onMutated={() => void reload()}
      />

      <CaseBulkActionDialog
        open={bulkKind != null}
        initialKind={bulkKind ?? 'phase'}
        countLabel={`${checkedIds.size} lot${checkedIds.size > 1 ? 's' : ''}`}
        description="Appliquer une action en lot sur les rotations sélectionnées."
        phaseChoiceLabel="Changer de panier"
        phaseFieldLabel="Panier"
        phasePlaceholder="Choisir un panier"
        phases={canSwitch ? allBuckets.map((b) => ({ id: b, label: b })) : []}
        tags={config.tags}
        progress={bulk.progress}
        progressLabel={(pr) => `Traitement ${pr.index} / ${pr.total}…`}
        pierreHint="Pierre analyse chaque lot via sa chronologie et publie un brouillon dans l’historique."
        onClose={() => setBulkKind(null)}
        onStop={bulk.stop}
        onSubmit={runBulk}
      />
    </div>
  )
}
