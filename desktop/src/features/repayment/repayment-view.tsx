import type { Activity } from '@pierre/shared/activities'
import { PiggyBank, Plus, RefreshCw } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'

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
import { ModuleGate } from '@/shared/components/module-gate'
import { BoardTable } from '@/shared/components/table/board-table'
import { Button } from '@/shared/components/ui/button'
import {
  Empty,
  EmptyContent,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle
} from '@/shared/components/ui/empty'
import { Kbd } from '@/shared/components/ui/kbd'
import { useBoardQuery } from '@/shared/hooks/use-board-query'
import { useCaseBulkActions } from '@/shared/hooks/use-case-bulk-actions'
import { type DatastoreTableStatus, useDatastoreTables } from '@/shared/hooks/use-datastore-tables'
import { prefetchInspectorTimeline } from '@/shared/hooks/use-inspector-timeline'
import { useUnreadCaseIds } from '@/shared/hooks/use-unread-case-ids'
import { useOrgUsersVersion } from '@/shared/hooks/use-user-avatar'
import { applyTagOperation, toastBulkResult } from '@/shared/lib/board-bulk'
import { formatEuro } from '@/shared/lib/format-fr'
import { moduleReady, useCustomizationStatus } from '@/shared/lib/instance-customization'
import { cn } from '@/shared/lib/utils'

import { type CaseFileSavedPayload, CaseFileScreen } from './case-file/case-file-screen'
import { buildRepaymentColumns } from './components/repayment-columns'
import { RepaymentTenantDrawer } from './components/repayment-tenant-drawer'
import {
  useRepaymentColumnValues,
  useRepaymentTablePreferences
} from './hooks/use-repayment-table-preferences'
import type { ChronologyEntry } from './lib/case-file-chronology'
import {
  blankCaseFileEditorRequest,
  type CaseFileEditorRequest,
  subscribeCaseFileEditor
} from './lib/case-file-editor-intent'
import type { TenantRepaymentRow } from './lib/classify-tenants'
import { isRepaymentActionId } from './lib/repayment-action'
import { parseRepaymentCaseFile } from './lib/repayment-advancement'
import {
  defaultRepaymentPhase,
  getRepaymentBucketMeta,
  groupRepaymentRowsByBucket,
  isDepartedTenantRow,
  type RepaymentBucketId,
  repaymentBucketOptions,
  resolveBucketForTenantRow,
  resolveRepaymentBucket
} from './lib/repayment-bucket'
import {
  filterRepaymentRows,
  ledgerColumnIdsFromMeta,
  mapLedgerRowToTenantRepaymentRow,
  type TenantLastAction
} from './lib/repayment-table-columns'
import { canonicalizeRepaymentTags, repaymentTagOptions } from './lib/repayment-tags'
import {
  invalidateRepaymentTimelineCache,
  prefetchRepaymentTimeline
} from './lib/repayment-timeline-cache'

export const ECRITURES_TABLE = 'ecritures_locataires'
export function isEcrituresMissing(tables: DatastoreTableStatus[] | null | undefined) {
  return tables?.find((t) => t.name === ECRITURES_TABLE)?.exists === false
}

export type RepaymentViewDataDeps = {
  notifications: NotificationsApi
  userLogin: string
}
const PROMPTS = {
  reponse: 'Rédige une réponse possible au locataire. Ne l’envoie pas.',
  synthese: 'Rédige une synthèse interne du dossier pour le chargé de recouvrement.'
} as const
function getRowId(r: TenantRepaymentRow) {
  return r.id_bail
}
function getLastAction(r: TenantRepaymentRow): TenantLastAction | null {
  return typeof r['derniere_action_realisee'] === 'string' &&
    isRepaymentActionId(r['derniere_action_realisee']) &&
    typeof r['date_derniere_action_realisee'] === 'string' &&
    r['date_derniere_action_realisee']
    ? {
        action: r['derniere_action_realisee'],
        date: r['date_derniere_action_realisee']
      }
    : null
}

export function RepaymentMissingTableEmpty({ onCreateCaseFile }: { onCreateCaseFile: () => void }) {
  return (
    <Empty>
      <EmptyHeader>
        <EmptyMedia variant="icon">
          <PiggyBank />
        </EmptyMedia>
        <EmptyTitle>
          <Kbd>core.ecritures_locataires.csv</Kbd> n’est pas disponible.
        </EmptyTitle>
        <EmptyDescription>
          Les écritures comptables ne sont pas disponibles. Les dossiers peuvent tout de même être
          créés et suivis ici.
        </EmptyDescription>
      </EmptyHeader>
      <EmptyContent>
        <Button type="button" variant="outline" onClick={onCreateCaseFile}>
          Créer un dossier
        </Button>
      </EmptyContent>
    </Empty>
  )
}

export function RepaymentView({
  hidden,
  url,
  repaymentDeps
}: {
  hidden: boolean
  url: string | undefined
  repaymentDeps: RepaymentViewDataDeps
}) {
  const ready = useCustomizationStatus() === 'ready' && moduleReady('repayment')
  const { columnValues, setColumnValues } = useRepaymentColumnValues()
  const { tables: datastoreTables, loading: tablesLoading } = useDatastoreTables(url, !hidden)
  const { contextTarget } = useActivityRailContextTarget()
  const orgUsersVersion = useOrgUsersVersion()
  const unreadIds = useUnreadCaseIds(repaymentDeps.notifications.rows, 'impayes')

  const query = useBoardQuery({
    enabled: !hidden,
    key: url,
    fetcher: async () => {
      const res =
        url && serverApi.getLedger ? await serverApi.getLedger({ url, limit: 10_000 }) : null
      if (!res || !Array.isArray(res.data)) return null
      return {
        rows: res.data.map(mapLedgerRowToTenantRepaymentRow),
        ledgerColumnIds: ledgerColumnIdsFromMeta(res.meta.columns),
        gestionnaireAssignable: res.meta.gestionnaireAssignable
      }
    },
    errorMessage: 'Impossible de charger les soldes locataires.'
  })

  const allRows = query.data?.rows ?? []
  const loading = Boolean(url) && !hidden && (!query.loaded || query.loading)
  function reload() {
    return void query.reload()
  }

  const [optimistic, setOptimistic] = useState<Partial<Record<string, string>>>({})
  function setBucket(id: string, b: RepaymentBucketId, rollback?: boolean) {
    return setOptimistic((prev) =>
      !rollback ? { ...prev, [id]: b } : prev[id] !== b ? prev : { ...prev, [id]: undefined }
    )
  }
  function getBucketForRow(r: TenantRepaymentRow) {
    return resolveBucketForTenantRow(
      r,
      resolveRepaymentBucket(
        optimistic[r.id_bail] ?? (typeof r['bucket'] === 'string' ? r['bucket'] : undefined)
      )
    )
  }

  const [inspector, setInspector] = useState<{
    url: string
    tenantId: string
    activityId?: number
    fallbackTenant?: TenantRepaymentRow
    composeMode?: 'note'
  } | null>(null)
  const [sheetOpenToken, setSheetOpenToken] = useState(0)
  const [caseFileEditor, setCaseFileEditor] = useState<CaseFileEditorRequest | null>(null)
  const [requestedBucket, setRequestedBucket] = useState<RepaymentBucketId | null>(null)
  const [timelineRefreshToken, setTimelineRefreshToken] = useState(0)
  const [bulkDialog, setBulkDialog] = useState<{
    open: boolean
    kind: CaseBulkAction['kind']
  }>({
    open: false,
    kind: 'phase'
  })
  const [seenUrl, setSeenUrl] = useState(url)
  const hoverTimerRef = useRef<number | null>(null)

  useEffect(
    () => () => {
      if (hoverTimerRef.current != null) window.clearTimeout(hoverTimerRef.current)
    },
    []
  )
  useEffect(() => subscribeCaseFileEditor(setCaseFileEditor), [])

  const bucketSections = ready ? groupRepaymentRowsByBucket(allRows, getBucketForRow) : []
  const activeSection =
    bucketSections.find((s) => s.bucket === requestedBucket) ?? bucketSections[0] ?? null
  const activeBucket = activeSection?.bucket ?? (ready ? defaultRepaymentPhase() : '')
  const bucketRows = activeSection?.rows ?? []

  const prefs = useRepaymentTablePreferences(query.data?.ledgerColumnIds ?? [], activeBucket)
  const filteredRows = filterRepaymentRows(bucketRows, prefs.columnFilters, {
    getBucket: getBucketForRow,
    getLastAction
  })
  const visibleRowIds = filteredRows.map(getRowId)
  const columns =
    orgUsersVersion < 0
      ? []
      : buildRepaymentColumns({
          allRows: bucketRows,
          activeColumnIds: prefs.activeColumnIds,
          visibleRowIds,
          unreadIds,
          columnFilters: prefs.columnFilters,
          onColumnFiltersChange: prefs.setColumnFilters,
          columnValues,
          onColumnValuesChange: setColumnValues,
          getBucket: getBucketForRow,
          getLastAction
        })

  const bulk = useCaseBulkActions<TenantRepaymentRow>({
    url,
    module: 'impayes',
    skill: 'repayment',
    missionPrompts: PROMPTS,
    getId: getRowId,
    pierrePayload: (_r, id, context) => ({ id_bail: id, context }),
    applyPhase: async (row, id, phase, write) => {
      if (isDepartedTenantRow(row)) return false
      if (getBucketForRow(row) === phase) return true
      setBucket(id, phase)
      const ok = await write({
        module: 'impayes',
        targetRef: id,
        type: 'changement',
        field: 'etape',
        after: phase
      })
      if (!ok) setBucket(id, phase, true)
      return ok
    },
    applyTag: (row, id, operation, tag, write) => {
      const raw = row['repayment_tags']
      const prev = Array.isArray(raw)
        ? canonicalizeRepaymentTags(raw.filter((t): t is string => typeof t === 'string'))
        : []
      return write({
        module: 'impayes',
        targetRef: id,
        type: 'changement',
        field: 'etiquettes',
        after: applyTagOperation(prev, operation, tag, canonicalizeRepaymentTags)
      })
    },
    onSucceeded: async (ids) => {
      if (!url) return
      const byId = new Map(allRows.map((r) => [r.id_bail, r]))
      for (const id of ids) invalidateRepaymentTimelineCache(url, byId.get(id)?.id_client, id)
      await repaymentDeps.notifications.refresh()
      reload()
      setTimelineRefreshToken((t) => t + 1)
    }
  })

  const { checkedIds, selection, clear, replace } = useBoardRowSelection({
    allIds: allRows.map(getRowId),
    visibleIds: visibleRowIds,
    disabled: bulk.running
  })
  if (url !== seenUrl) {
    setSeenUrl(url)
    clear()
    setInspector(null)
    setBulkDialog({ open: false, kind: 'phase' })
    setRequestedBucket(null)
  }

  const visibleInspector = inspector?.url === url ? inspector : null
  const selected = visibleInspector
    ? (allRows.find((r) => r.id_bail === visibleInspector.tenantId) ??
      visibleInspector.fallbackTenant ??
      null)
    : null
  function openTenantSheet(
    tenantId: string,
    opts?: {
      activityId?: number
      fallbackTenant?: TenantRepaymentRow
      composeMode?: 'note'
    }
  ) {
    const row =
      allRows.find((e) => e.id_bail === tenantId) ??
      (opts?.fallbackTenant?.id_bail === tenantId ? opts.fallbackTenant : undefined)
    if (!row || !url) return
    function markRead() {
      return void repaymentDeps.notifications.markAllReadForRef('impayes', tenantId)
    }
    ;(typeof requestAnimationFrame === 'function' ? requestAnimationFrame : queueMicrotask)(
      markRead
    )
    setInspector({ url, tenantId: row.id_bail, ...opts })
    setSheetOpenToken((t) => t + 1)
  }

  function handleRowHover(row: TenantRepaymentRow) {
    if (!url) return
    if (hoverTimerRef.current != null) window.clearTimeout(hoverTimerRef.current)
    hoverTimerRef.current = window.setTimeout(() => {
      hoverTimerRef.current = null
      void prefetchRepaymentTimeline({
        url,
        id_client: row.id_client,
        id_bail: row.id_bail
      })
      void prefetchInspectorTimeline({
        url,
        leaseId: row.id_bail,
        clientId: row.id_client
      })
    }, 120)
  }

  const panelClass = cn(
    'bg-background relative min-h-0 min-w-0 flex-1 flex-col overflow-hidden',
    hidden ? 'hidden' : 'flex'
  )
  if (!ready)
    return (
      <div data-tab-panel className={panelClass}>
        <ModuleGate entry="repayment">{null}</ModuleGate>
      </div>
    )
  if (caseFileEditor) {
    return (
      <div data-tab-panel className={panelClass}>
        <CaseFileScreen
          key={`${caseFileEditor.activityId ?? 'new'}:${caseFileEditor.tenant.id_bail}`}
          url={url}
          tenant={caseFileEditor.tenant}
          initialCaseFile={caseFileEditor.caseFile}
          initialChronology={caseFileEditor.chronology}
          columnValues={columnValues}
          existingActivityId={caseFileEditor.activityId}
          onClose={() => setCaseFileEditor(null)}
          onSaved={({ tenant, activityId, composeMode }: CaseFileSavedPayload) => {
            setCaseFileEditor(null)
            openTenantSheet(tenant.id_bail, {
              activityId,
              fallbackTenant: tenant,
              composeMode
            })
            reload()
          }}
        />
      </div>
    )
  }

  const totalBalance = bucketRows.reduce((sum, r) => sum + r.solde_locataire, 0)
  const summaryText = `${filteredRows.length !== bucketRows.length ? `${filteredRows.length} / ` : ''}${bucketRows.length} dossier${bucketRows.length === 1 ? '' : 's'} · ${formatEuro(totalBalance)}`
  const emptyStatus =
    (tablesLoading && datastoreTables === null) || (loading && allRows.length === 0)
      ? { title: 'Chargement des soldes…', spin: true, alert: false }
      : query.error && allRows.length === 0
        ? { title: query.error, spin: false, alert: true }
        : null

  return (
    <div data-tab-panel className={panelClass}>
      {emptyStatus ? (
        <BoardCanvas
          actions={
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={emptyStatus.spin}
              onClick={reload}
            >
              <RefreshCw
                data-icon="inline-start"
                className={emptyStatus.spin ? 'animate-spin' : undefined}
              />
              Actualiser
            </Button>
          }
        >
          {() => <BoardStatusLine alert={emptyStatus.alert}>{emptyStatus.title}</BoardStatusLine>}
        </BoardCanvas>
      ) : isEcrituresMissing(datastoreTables) && allRows.length === 0 ? (
        <RepaymentMissingTableEmpty
          onCreateCaseFile={() => setCaseFileEditor(blankCaseFileEditorRequest())}
        />
      ) : activeSection ? (
        <BoardSelectionProvider value={selection}>
          {hidden ? null : (
            <BoardCanvas
              tabs={bucketSections.map((s) => ({
                id: s.bucket,
                label: getRepaymentBucketMeta(s.bucket).label,
                count: s.rows.length
              }))}
              activeTab={activeBucket}
              onTabChange={setRequestedBucket}
              actions={
                <BoardToolbarActions
                  {...prefs.toolbarProps}
                  summary={
                    bucketRows.length > 0 ? (
                      <span className="text-muted-foreground pe-1 text-xs tabular-nums">
                        {summaryText}
                      </span>
                    ) : null
                  }
                  loading={loading}
                  onRefresh={reload}
                >
                  <Button
                    type="button"
                    size="sm"
                    onClick={() => setCaseFileEditor(blankCaseFileEditorRequest())}
                  >
                    <Plus data-icon="inline-start" />
                    Créer un dossier
                  </Button>
                </BoardToolbarActions>
              }
              selectionDock={
                checkedIds.size > 0 ? (
                  <BoardSelectionDock
                    count={checkedIds.size}
                    noun="dossier"
                    phaseLabel="Phase"
                    disabled={bulk.running}
                    onClear={clear}
                    onSelectAction={(kind) => setBulkDialog({ open: true, kind })}
                  />
                ) : undefined
              }
            >
              {(scrollRef) =>
                bucketRows.length === 0 || filteredRows.length === 0 ? (
                  <BoardStatusLine>
                    {bucketRows.length === 0
                      ? 'Aucun dossier dans cette phase.'
                      : 'Aucun dossier ne correspond aux filtres.'}
                  </BoardStatusLine>
                ) : (
                  <BoardTable
                    {...prefs.tableProps}
                    rows={filteredRows}
                    columns={columns}
                    getRowId={getRowId}
                    selectedId={selected?.id_bail ?? null}
                    onRowClick={(row) => openTenantSheet(row.id_bail)}
                    onRowHover={handleRowHover}
                    emptyMessage="Aucun dossier dans cette phase."
                    scrollRef={scrollRef}
                  />
                )
              }
            </BoardCanvas>
          )}
        </BoardSelectionProvider>
      ) : null}

      <RepaymentTenantDrawer
        url={url}
        userLogin={repaymentDeps.userLogin}
        open={visibleInspector !== null && contextTarget == null}
        onOpenChange={(next) => !next && setInspector(null)}
        sheetOpenToken={sheetOpenToken}
        timelineRefreshToken={timelineRefreshToken}
        tenant={selected}
        columnValues={columnValues}
        highlightActivityId={visibleInspector?.activityId}
        initialComposeMode={visibleInspector?.composeMode}
        onMutated={reload}
        onBucketOptimistic={setBucket}
        gestionnaireAssignable={query.data?.gestionnaireAssignable ?? false}
        onCreateCaseFile={(tenant, chronology: ChronologyEntry[]) => {
          setInspector(null)
          setCaseFileEditor({ tenant, chronology })
        }}
        onEditCaseFile={(tenant, row: Activity, chronology: ChronologyEntry[]) => {
          const caseFile = parseRepaymentCaseFile(row)
          if (!caseFile) return
          setInspector(null)
          setCaseFileEditor({
            tenant,
            activityId: row.id,
            caseFile,
            chronology
          })
        }}
      />
      <CaseBulkActionDialog
        open={bulkDialog.open}
        initialKind={bulkDialog.kind}
        countLabel={`${checkedIds.size} dossier${checkedIds.size > 1 ? 's' : ''}`}
        description="L’action s’applique à chaque dossier sélectionné. Pierre n’envoie rien."
        phaseChoiceLabel="Changer la phase"
        phaseFieldLabel="Phase"
        phasePlaceholder="Choisir une phase"
        phases={repaymentBucketOptions()}
        tags={repaymentTagOptions()}
        progress={bulk.progress}
        progressLabel={(c) => `Dossier ${c.index} sur ${c.total}`}
        pierreHint="Un résultat distinct est enregistré dans chaque dossier."
        onClose={() => setBulkDialog((c) => ({ ...c, open: false }))}
        onStop={bulk.stop}
        onSubmit={async (action) => {
          const byId = new Map(allRows.map((r) => [r.id_bail, r]))
          const rows = [...checkedIds]
            .map((id) => byId.get(id))
            .filter((r): r is TenantRepaymentRow => r != null)
          const result = await bulk.run(rows, action)
          replace(result.failed)
          setBulkDialog((c) => ({ ...c, open: false }))
          toastBulkResult(result, { singular: 'dossier', plural: 'dossiers' })
        }}
      />
    </div>
  )
}
