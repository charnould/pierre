import { useCallback, useEffect, useMemo, useState } from 'react'

import { useUiSettings } from '@/contexts/ui-settings-context'
import type { NotificationsApi } from '@/features/activity/hooks/use-notifications'
import { useActivityRailContextTarget } from '@/features/activity/lib/activity-rail-context'
import { TicketReclamationDrawer } from '@/features/tickets/components/ticket-reclamation-drawer'
import { TicketsTableView } from '@/features/tickets/components/tickets-table-view'
import { useTicketsNavigation } from '@/features/tickets/hooks/use-tickets-navigation'
import {
  type OpenTicketSheetOptions,
  type TicketComposeMode,
  useTicketsViewData
} from '@/features/tickets/hooks/use-tickets-view-data'
import { resolveTicketBucket, ticketBucketOptions } from '@/features/tickets/lib/ticket-bucket'
import { canonicalizeTicketTags, ticketTagOptions } from '@/features/tickets/lib/ticket-tags'
import { serverApi } from '@/shared/api'
import { BoardSelectionDock } from '@/shared/components/board/board-surface'
import {
  type CaseBulkAction,
  CaseBulkActionDialog
} from '@/shared/components/board/case-bulk-action-dialog'
import { ModuleGate } from '@/shared/components/module-gate'
import { useCaseBulkActions } from '@/shared/hooks/use-case-bulk-actions'
import {
  buildCaseBucketChangeActivity,
  buildCaseTagChangeActivity
} from '@/shared/lib/activities/case-activities'
import { applyTagOperation, toastBulkResult } from '@/shared/lib/board-bulk'
import { moduleReady, useCustomizationStatus } from '@/shared/lib/instance-customization'
import type { Tab } from '@/shared/lib/tab-registry'
import { getTicketId } from '@/shared/lib/ticket-row'
import { cn } from '@/shared/lib/utils'
import type { Settings } from '@/shared/types/settings'
import type { TicketRow } from '@/shared/types/tickets'

const TICKET_MISSION_PROMPTS = {
  reponse: 'Rédige une réponse possible au locataire. Ne l’envoie pas.',
  synthese: 'Rédige une synthèse interne de la réclamation.'
} as const

type TicketsViewProps = {
  hidden: boolean
  settings: Settings
  onNavigate: (tab: Tab) => void
  agentName: string
  userLogin: string
  notifications: NotificationsApi
}

export function TicketsView({
  hidden,
  settings,
  onNavigate: _onNavigate,
  agentName: _agentName,
  userLogin,
  notifications
}: TicketsViewProps) {
  const customizationStatus = useCustomizationStatus()
  const { contextTarget } = useActivityRailContextTarget()
  const { patchTicketsTable } = useUiSettings()
  const [ticketsRefreshNonce, setTicketsRefreshNonce] = useState(0)
  const [selectedRows, setSelectedRows] = useState<Map<string, TicketRow>>(() => new Map())
  const [seenUrl, setSeenUrl] = useState(settings.url)
  const [bulkDialog, setBulkDialog] = useState<{ open: boolean; kind: CaseBulkAction['kind'] }>({
    open: false,
    kind: 'phase'
  })
  const [requestedBucket, setRequestedBucket] = useState<string | null>(null)
  if (settings.url !== seenUrl) {
    setSeenUrl(settings.url)
    setSelectedRows(new Map())
    setBulkDialog({ open: false, kind: 'phase' })
    setRequestedBucket(null)
  }

  const ticketsDeps = useMemo(() => ({ notifications, userLogin }), [notifications, userLogin])

  const {
    selected,
    sheetOpen,
    setSheetOpen,
    sheetOpenToken,
    initialComposeMode,
    openTicketSheet,
    handleRowClick,
    postNote,
    activityTarget
  } = useTicketsViewData(ticketsDeps)

  useEffect(() => {
    if (contextTarget != null) setSheetOpen(false)
  }, [contextTarget, setSheetOpen])

  const resolveAndOpenSheet = useCallback(
    async (
      id_reclamation: string,
      options?: OpenTicketSheetOptions & { initialComposeMode?: TicketComposeMode }
    ) => {
      const url = settings.url
      if (!url) return
      const res = await serverApi.getTickets({
        url,
        limit: 1,
        filters: { id_reclamation: [id_reclamation] }
      })
      const row = res?.data?.[0]
      if (row) {
        if (typeof row.pierre_bucket === 'string' && row.pierre_bucket) {
          setRequestedBucket(row.pierre_bucket)
        }
        openTicketSheet(row, options)
        void patchTicketsTable({ columnFilters: { id_reclamation: [id_reclamation] } })
      }
    },
    [openTicketSheet, settings.url, patchTicketsTable]
  )

  useTicketsNavigation({
    sheetActivityTarget: activityTarget,
    onApplySheetTarget: (target) => {
      void resolveAndOpenSheet(target.id_reclamation, {
        activityId: target.activityId
      })
    }
  })

  const unreadTicketKey = useMemo(() => {
    const ids = new Set<string>()
    for (const row of notifications.rows) {
      if (row.read || row.module !== 'reclamations') continue
      const id = row.targetRef.trim()
      if (id) ids.add(id)
    }
    return [...ids].sort().join('\0')
  }, [notifications.rows])

  const unreadTicketIds = useMemo(
    () => new Set(unreadTicketKey === '' ? [] : unreadTicketKey.split('\0')),
    [unreadTicketKey]
  )

  const hasUnread = useCallback(
    (row: Parameters<typeof handleRowClick>[0]) => {
      const id = String(row.id_reclamation ?? '').trim()
      return id.length > 0 && unreadTicketIds.has(id)
    },
    [unreadTicketIds]
  )

  const ticketsReady = customizationStatus === 'ready' && moduleReady('tickets')
  const buckets = ticketsReady ? ticketBucketOptions() : []
  const activeBucket =
    requestedBucket && buckets.some((entry) => entry.id === requestedBucket)
      ? requestedBucket
      : (buckets[0]?.id ?? 'non_traitees')
  const tags = ticketsReady ? ticketTagOptions() : []
  const checkedIds = useMemo(() => new Set(selectedRows.keys()), [selectedRows])
  const refresh = useCallback(() => setTicketsRefreshNonce((nonce) => nonce + 1), [])

  const bulk = useCaseBulkActions<TicketRow>({
    url: settings.url,
    module: 'reclamations',
    skill: 'replies',
    missionPrompts: TICKET_MISSION_PROMPTS,
    getId: (row) => String(row.id_reclamation ?? '').trim(),
    pierrePayload: (_row, id, context) => ({ id_reclamation: id, context }),
    applyPhase: async (row, id, phase, write) => {
      const previous = resolveTicketBucket(
        typeof row.pierre_bucket === 'string' ? row.pierre_bucket : null
      )
      const activity = buildCaseBucketChangeActivity({
        module: 'reclamations',
        ref: id,
        bucket: phase,
        previousBucket: previous,
        comment: ''
      })
      return activity ? write(activity) : true
    },
    applyTag: async (row, id, operation, tag, write) => {
      const previous = Array.isArray(row.pierre_tags)
        ? canonicalizeTicketTags(row.pierre_tags.filter((t): t is string => typeof t === 'string'))
        : []
      const next = applyTagOperation(previous, operation, tag, canonicalizeTicketTags)
      const activity = buildCaseTagChangeActivity({
        module: 'reclamations',
        ref: id,
        tags: next,
        previousTags: previous,
        tagOptions: ticketTagOptions(),
        comment: ''
      })
      return activity ? write(activity) : true
    },
    onSucceeded: async () => {
      await notifications.refresh()
      refresh()
    }
  })

  const onSelectionChange = useCallback((id: string, checked: boolean, row: TicketRow | null) => {
    setSelectedRows((current) => {
      const next = new Map(current)
      if (checked && row) next.set(id, row)
      else next.delete(id)
      return next
    })
  }, [])

  const onSelectionToggleMany = useCallback((rows: readonly TicketRow[], checked: boolean) => {
    setSelectedRows((current) => {
      const next = new Map(current)
      for (const row of rows) {
        const id = getTicketId(row)
        if (!id) continue
        if (checked) next.set(id, row)
        else next.delete(id)
      }
      return next
    })
  }, [])

  const submitBulk = useCallback(
    async (action: CaseBulkAction) => {
      const result = await bulk.run([...selectedRows.values()], action)
      setSelectedRows((current) => {
        const next = new Map<string, TicketRow>()
        for (const id of result.failed) {
          const row = current.get(id)
          if (row) next.set(id, row)
        }
        return next
      })
      setBulkDialog((current) => ({ ...current, open: false }))
      toastBulkResult(result, { singular: 'réclamation', plural: 'réclamations', feminine: true })
    },
    [bulk, selectedRows]
  )

  const countLabel = `${checkedIds.size} réclamation${checkedIds.size > 1 ? 's' : ''}`

  return (
    <div
      data-tab-panel
      className={cn(
        'bg-background relative min-h-0 min-w-0 flex-1 flex-col overflow-hidden',
        hidden ? 'hidden' : 'flex'
      )}
    >
      <ModuleGate entry="tickets">
        <TicketsTableView
          hidden={hidden}
          url={settings.url}
          buckets={buckets}
          activeBucket={activeBucket}
          onBucketChange={setRequestedBucket}
          refreshNonce={ticketsRefreshNonce}
          onRefresh={refresh}
          hasUnread={hasUnread}
          selectedId={selected ? (getTicketId(selected) ?? undefined) : undefined}
          checkedIds={checkedIds}
          selectionDisabled={bulk.running}
          onSelectionChange={onSelectionChange}
          onSelectionToggleMany={onSelectionToggleMany}
          onRowClick={handleRowClick}
          selectionDock={
            checkedIds.size > 0 ? (
              <BoardSelectionDock
                count={checkedIds.size}
                noun="réclamation"
                phaseLabel="Panier"
                disabled={bulk.running}
                onClear={() => setSelectedRows(new Map())}
                onSelectAction={(kind) => setBulkDialog({ open: true, kind })}
              />
            ) : undefined
          }
        />

        <TicketReclamationDrawer
          url={settings.url}
          userLogin={userLogin}
          open={sheetOpen}
          onOpenChange={setSheetOpen}
          sheetOpenToken={sheetOpenToken}
          ticket={selected}
          initialComposeMode={initialComposeMode}
          highlightActivityId={activityTarget?.activityId}
          onPostNote={postNote}
          onCaseStateChange={refresh}
        />
        <CaseBulkActionDialog
          open={bulkDialog.open}
          initialKind={bulkDialog.kind}
          countLabel={countLabel}
          description="L’action s’applique à chaque réclamation sélectionnée. Pierre n’envoie rien."
          phaseChoiceLabel="Changer le panier"
          phaseFieldLabel="Panier"
          phasePlaceholder="Choisir un panier"
          phases={buckets}
          tags={tags}
          progress={bulk.progress}
          progressLabel={(current) => `Réclamation ${current.index} sur ${current.total}`}
          pierreHint="Un résultat distinct est enregistré dans chaque réclamation."
          onClose={() => setBulkDialog((current) => ({ ...current, open: false }))}
          onStop={bulk.stop}
          onSubmit={submitBulk}
        />
      </ModuleGate>
    </div>
  )
}
