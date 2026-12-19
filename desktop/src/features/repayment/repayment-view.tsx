import { RefreshCw } from 'lucide-react'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'

import { useRegisterNavigationHandlers } from '@/contexts/navigation-history-context'
import { useActivityRailContextTarget } from '@/features/activity/lib/activity-rail-context'
import {
  BoardSelectionProvider,
  useBoardRowSelection
} from '@/shared/components/board/board-selection'
import {
  BoardCanvas,
  BoardSelectionDock,
  BoardStatusLine,
  type BoardTabItem
} from '@/shared/components/board/board-surface'
import {
  type CaseBulkAction,
  CaseBulkActionDialog
} from '@/shared/components/board/case-bulk-action-dialog'
import { ModuleGate } from '@/shared/components/module-gate'
import { Button } from '@/shared/components/ui/button'
import { useCaseBulkActions } from '@/shared/hooks/use-case-bulk-actions'
import { useDatastoreTables } from '@/shared/hooks/use-datastore-tables'
import { prefetchInspectorTimeline } from '@/shared/hooks/use-inspector-timeline'
import { applyTagOperation, toastBulkResult } from '@/shared/lib/board-bulk'
import { moduleReady, useCustomizationStatus } from '@/shared/lib/instance-customization'
import { cn } from '@/shared/lib/utils'
import type { Activity, CreateActivityBody } from '@/shared/types/activities'

import { type CaseFileSavedPayload, CaseFileScreen } from './case-file/case-file-screen'
import { RepaymentBucketTableBlock } from './components/repayment-bucket-table-block'
import { RepaymentMissingTableEmpty } from './components/repayment-missing-table-empty'
import { RepaymentTenantDrawer } from './components/repayment-tenant-drawer'
import { useRepaymentColumnValues } from './hooks/use-repayment-table-preferences'
import { type RepaymentViewDataDeps, useRepaymentViewData } from './hooks/use-repayment-view-data'
import type { ChronologyEntry } from './lib/case-file-chronology'
import {
  blankCaseFileEditorRequest,
  type CaseFileEditorRequest,
  subscribeCaseFileEditor
} from './lib/case-file-editor-intent'
import type { TenantRepaymentRow } from './lib/classify-tenants'
import { isEcrituresMissing } from './lib/ecritures-table'
import { groupRepaymentRowsByBucket } from './lib/group-repayment-rows-by-bucket'
import {
  buildRepaymentAdvancementOperations,
  buildRepaymentTagChangeOperations
} from './lib/repayment-activity-mutations'
import { parseRepaymentCaseFile } from './lib/repayment-activity-text'
import {
  getRepaymentBucketMeta,
  isDepartedTenantRow,
  type RepaymentBucketId,
  repaymentBucketOptions
} from './lib/repayment-bucket'
import { canonicalizeRepaymentTags, repaymentTagOptions } from './lib/repayment-tags'
import {
  invalidateRepaymentTimelineCache,
  prefetchRepaymentTimeline
} from './lib/repayment-timeline-cache'

const REPAYMENT_MISSION_PROMPTS = {
  reponse: 'Rédige une réponse possible au locataire. Ne l’envoie pas.',
  synthese: 'Rédige une synthèse interne du dossier pour le chargé de recouvrement.'
} as const

async function writeSequential(
  activities: CreateActivityBody[],
  write: (activity: CreateActivityBody) => Promise<boolean>
): Promise<boolean> {
  for (const activity of activities) {
    if (!(await write(activity))) return false
  }
  return true
}

type RepaymentViewProps = {
  hidden: boolean
  url: string | undefined
  repaymentDeps: RepaymentViewDataDeps
}

function RepaymentBoardStatus({
  title,
  loading,
  onReload,
  alert = false
}: {
  title: string
  loading: boolean
  onReload: () => void
  alert?: boolean
}) {
  return (
    <BoardCanvas
      actions={
        <Button type="button" variant="outline" size="sm" disabled={loading} onClick={onReload}>
          <RefreshCw data-icon="inline-start" className={loading ? 'animate-spin' : undefined} />
          Actualiser
        </Button>
      }
    >
      {() => <BoardStatusLine alert={alert}>{title}</BoardStatusLine>}
    </BoardCanvas>
  )
}

export function RepaymentView({ hidden, url, repaymentDeps }: RepaymentViewProps) {
  const customizationStatus = useCustomizationStatus()
  const {
    gestionnaireAssignable,
    ledgerColumnIds,
    allRows,
    loading,
    error,
    selected,
    sheetOpen,
    setSheetOpen,
    sheetOpenToken,
    getBucketForRow,
    setBucket,
    clearBucket,
    getLastAction,
    getRowSignal,
    handleAddNote,
    handleAssignGestionnaire,
    handleAdvancementChange,
    handleTagsChange,
    handleRowClick,
    openTenantSheet,
    activityTarget,
    activityNoteId,
    composeMode,
    reload
  } = useRepaymentViewData(url, hidden, repaymentDeps)
  const { columnValues, setColumnValues } = useRepaymentColumnValues()
  const { tables: datastoreTables, loading: datastoreTablesLoading } = useDatastoreTables(
    url,
    !hidden
  )
  const ecrituresMissing = isEcrituresMissing(datastoreTables)
  const [caseFileEditor, setCaseFileEditor] = useState<CaseFileEditorRequest | null>(null)
  const hoverTimerRef = useRef<number | null>(null)
  const { contextTarget } = useActivityRailContextTarget()

  useEffect(
    () => () => {
      if (hoverTimerRef.current != null) window.clearTimeout(hoverTimerRef.current)
    },
    []
  )

  const handleRowHover = useCallback(
    (row: TenantRepaymentRow) => {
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
    },
    [url]
  )

  const [seenUrl, setSeenUrl] = useState(url)
  const [bulkDialog, setBulkDialog] = useState<{ open: boolean; kind: CaseBulkAction['kind'] }>({
    open: false,
    kind: 'phase'
  })
  const [requestedBucket, setRequestedBucket] = useState<RepaymentBucketId | null>(null)
  const [timelineRefreshToken, setTimelineRefreshToken] = useState(0)

  const bucketSections = useMemo(
    () =>
      customizationStatus === 'ready' && moduleReady('repayment')
        ? groupRepaymentRowsByBucket(allRows, getBucketForRow)
        : [],
    [allRows, getBucketForRow, customizationStatus]
  )

  const activeSection = useMemo(() => {
    if (bucketSections.length === 0) return null
    if (requestedBucket) {
      const found = bucketSections.find((section) => section.bucket === requestedBucket)
      if (found) return found
    }
    return bucketSections[0] ?? null
  }, [bucketSections, requestedBucket])

  const bulk = useCaseBulkActions<TenantRepaymentRow>({
    url,
    module: 'impayes',
    skill: 'repayment',
    missionPrompts: REPAYMENT_MISSION_PROMPTS,
    getId: (row) => row.id_bail,
    pierrePayload: (_row, id, context) => ({ id_bail: id, context }),
    applyPhase: async (row, id, phase, write) => {
      if (isDepartedTenantRow(row)) return false
      const previous = getBucketForRow(row)
      if (previous === phase) return true
      setBucket(id, phase)
      const operations = buildRepaymentAdvancementOperations({
        ref: id,
        bucket: phase,
        comment: '',
        previousBucket: previous
      })
      const ok = await writeSequential(
        operations.map((op) => op.activity),
        write
      )
      if (!ok) clearBucket(id, phase)
      return ok
    },
    applyTag: async (row, id, operation, tag, write) => {
      const rawTags = row['repayment_tags']
      const previous = Array.isArray(rawTags)
        ? canonicalizeRepaymentTags(rawTags.filter((t): t is string => typeof t === 'string'))
        : []
      const next = applyTagOperation(previous, operation, tag, canonicalizeRepaymentTags)
      const operations = buildRepaymentTagChangeOperations({
        ref: id,
        tags: next,
        previousTags: previous,
        comment: ''
      })
      return writeSequential(
        operations.map((op) => op.activity),
        write
      )
    },
    onSucceeded: async (succeededIds) => {
      if (!url) return
      const byId = new Map(allRows.map((row) => [row.id_bail, row]))
      for (const id of succeededIds) {
        invalidateRepaymentTimelineCache(url, byId.get(id)?.id_client, id)
      }
      await repaymentDeps.notifications.refresh()
      reload()
      setTimelineRefreshToken((token) => token + 1)
    }
  })

  const allIds = useMemo(() => allRows.map((row) => row.id_bail), [allRows])
  const visibleIds = useMemo(
    () => (activeSection?.rows ?? allRows).map((row) => row.id_bail),
    [activeSection?.rows, allRows]
  )
  const { checkedIds, selection, clear, replace } = useBoardRowSelection({
    allIds,
    visibleIds,
    disabled: bulk.running
  })

  if (url !== seenUrl) {
    setSeenUrl(url)
    clear()
    setBulkDialog({ open: false, kind: 'phase' })
    setRequestedBucket(null)
  }

  const submitBulk = useCallback(
    async (action: CaseBulkAction) => {
      const byId = new Map(allRows.map((row) => [row.id_bail, row]))
      const rows = [...checkedIds]
        .map((id) => byId.get(id))
        .filter((row): row is TenantRepaymentRow => row != null)
      const result = await bulk.run(rows, action)
      replace(result.failed)
      setBulkDialog((current) => ({ ...current, open: false }))
      toastBulkResult(result, { singular: 'dossier', plural: 'dossiers' })
    },
    [allRows, bulk, checkedIds, replace]
  )

  const handleCreateBlankCaseFile = useCallback(() => {
    setCaseFileEditor(blankCaseFileEditorRequest())
  }, [])

  const handleCreateCaseFile = useCallback(
    (tenant: TenantRepaymentRow, chronology: ChronologyEntry[]) => {
      setSheetOpen(false)
      setCaseFileEditor({ tenant, chronology })
    },
    [setSheetOpen]
  )

  const handleEditCaseFile = useCallback(
    (tenant: TenantRepaymentRow, row: Activity, chronology: ChronologyEntry[]) => {
      const caseFile = parseRepaymentCaseFile(row)
      if (!caseFile) return
      setSheetOpen(false)
      setCaseFileEditor({ tenant, activityId: row.id, caseFile, chronology })
    },
    [setSheetOpen]
  )

  const handleCloseCaseFile = useCallback(() => {
    setCaseFileEditor(null)
  }, [])

  const handleCaseFileSaved = useCallback(
    ({ tenant, activityId, composeMode: nextComposeMode }: CaseFileSavedPayload) => {
      setCaseFileEditor(null)
      openTenantSheet(tenant.id_bail, {
        activityId,
        fallbackTenant: tenant,
        composeMode: nextComposeMode
      })
      reload()
    },
    [openTenantSheet, reload]
  )

  const tabs = useMemo<BoardTabItem[]>(
    () =>
      bucketSections.map((section) => ({
        id: section.bucket,
        label: getRepaymentBucketMeta(section.bucket).label,
        count: section.rows.length
      })),
    [bucketSections]
  )

  useEffect(() => {
    if (contextTarget != null) setSheetOpen(false)
  }, [contextTarget, setSheetOpen])

  useEffect(
    () =>
      subscribeCaseFileEditor((request) => {
        setCaseFileEditor(request)
      }),
    []
  )

  useRegisterNavigationHandlers('repayment', {
    getSnapshot: () => ({ activityTarget }),
    applySnapshot: (snapshot) => {
      const target = snapshot.activityTarget
      if (target?.view !== 'repayment') return
      openTenantSheet(target.tenantId, {
        activityId: target.activityId
      })
    }
  })

  if (customizationStatus !== 'ready' || !moduleReady('repayment')) {
    return (
      <div
        data-tab-panel
        className={cn(
          'bg-background relative min-h-0 min-w-0 flex-1 flex-col overflow-hidden',
          hidden ? 'hidden' : 'flex'
        )}
      >
        <ModuleGate entry="repayment">{null}</ModuleGate>
      </div>
    )
  }

  if (caseFileEditor) {
    return (
      <div
        data-tab-panel
        className={cn(
          'bg-background relative min-h-0 min-w-0 flex-1 flex-col overflow-hidden',
          hidden ? 'hidden' : 'flex'
        )}
      >
        <CaseFileScreen
          key={`${caseFileEditor.activityId ?? 'new'}:${caseFileEditor.tenant.id_bail}`}
          url={url}
          tenant={caseFileEditor.tenant}
          initialCaseFile={caseFileEditor.caseFile}
          initialChronology={caseFileEditor.chronology}
          columnValues={columnValues}
          existingActivityId={caseFileEditor.activityId}
          onClose={handleCloseCaseFile}
          onSaved={handleCaseFileSaved}
        />
      </div>
    )
  }

  return (
    <div
      data-tab-panel
      className={cn(
        'bg-background relative min-h-0 min-w-0 flex-1 flex-col overflow-hidden',
        hidden ? 'hidden' : 'flex'
      )}
    >
      {datastoreTablesLoading && datastoreTables === null ? (
        <RepaymentBoardStatus title="Chargement des soldes…" loading onReload={reload} />
      ) : ecrituresMissing && !loading && allRows.length === 0 ? (
        <RepaymentMissingTableEmpty onCreateCaseFile={handleCreateBlankCaseFile} />
      ) : loading && allRows.length === 0 ? (
        <RepaymentBoardStatus title="Chargement des soldes…" loading onReload={reload} />
      ) : error && allRows.length === 0 ? (
        <RepaymentBoardStatus title={error} loading={false} onReload={reload} alert />
      ) : activeSection ? (
        <BoardSelectionProvider value={selection}>
          {hidden ? null : (
            <RepaymentBucketTableBlock
              tabs={tabs}
              bucket={activeSection.bucket}
              onBucketChange={setRequestedBucket}
              bucketRows={activeSection.rows}
              ledgerColumnIds={ledgerColumnIds}
              selectedId={selected?.id_bail ?? null}
              loading={loading}
              onRefresh={reload}
              onCreateCaseFile={handleCreateBlankCaseFile}
              columnValues={columnValues}
              onColumnValuesChange={setColumnValues}
              onRowClick={handleRowClick}
              onRowHover={handleRowHover}
              getBucket={getBucketForRow}
              getLastAction={getLastAction}
              getRowSignal={getRowSignal}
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
            />
          )}
        </BoardSelectionProvider>
      ) : null}

      <RepaymentTenantDrawer
        url={url}
        userLogin={repaymentDeps.userLogin}
        open={sheetOpen}
        onOpenChange={setSheetOpen}
        sheetOpenToken={sheetOpenToken}
        timelineRefreshToken={timelineRefreshToken}
        tenant={selected}
        columnValues={columnValues}
        highlightActivityId={activityNoteId}
        initialComposeMode={composeMode}
        onAddNote={handleAddNote}
        onAdvancementChange={handleAdvancementChange}
        onTagsChange={handleTagsChange}
        onAssignGestionnaire={handleAssignGestionnaire}
        gestionnaireAssignable={gestionnaireAssignable}
        onCreateCaseFile={handleCreateCaseFile}
        onEditCaseFile={handleEditCaseFile}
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
        progressLabel={(current) => `Dossier ${current.index} sur ${current.total}`}
        pierreHint="Un résultat distinct est enregistré dans chaque dossier."
        onClose={() => setBulkDialog((current) => ({ ...current, open: false }))}
        onStop={bulk.stop}
        onSubmit={submitBulk}
      />
    </div>
  )
}
