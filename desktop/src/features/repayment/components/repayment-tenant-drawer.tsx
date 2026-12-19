import { rcsComposePayload } from '@pierre/shared/rcs-message'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'

import { ConfirmDialog } from '@/shared/components/confirm-dialog'
import { InspectorDrawerShell } from '@/shared/components/inspector/inspector-drawer-shell'
import { InspectorSplit } from '@/shared/components/inspector/inspector-split'
import {
  InspectorDeleteActivityDialog,
  InspectorTimelineEntryItem,
  InspectorTimelineFilterBar,
  InspectorTimelineList
} from '@/shared/components/inspector/inspector-timeline-pane'
import { InspectorTimelineSkeleton } from '@/shared/components/inspector/inspector-timeline-skeleton'
import { OpenActionsCard } from '@/shared/components/inspector/open-actions-card'
import { TimelineSwissRow } from '@/shared/components/timeline/timeline-envelope'
import { Drawer, DrawerContent } from '@/shared/components/ui/drawer'
import { toast } from '@/shared/components/ui/toast'
import { useInspectorScroll } from '@/shared/hooks/use-inspector-scroll'
import { useInspectorTimeline } from '@/shared/hooks/use-inspector-timeline'
import { listOpenActions } from '@/shared/lib/activities/action-activity'
import { replyAuthorMentionSeed } from '@/shared/lib/activities/mentions'
import type { ResolvedRepaymentEmail, ResolvedRepaymentRcs } from '@/shared/lib/module-messages'
import { formatInspectorTimelineDateline } from '@/shared/lib/timeline/activity-notification-date'
import {
  type InspectorTimelineFilter,
  mergeInspectorTimeline
} from '@/shared/lib/timeline/inspector-timeline'
import type { ColumnValuesConfig } from '@/shared/lib/ui-settings/tickets-table'
import type { Activity } from '@/shared/types/activities'
import type { OrgUser } from '@/shared/types/users'

import { useRepaymentComposeState } from '../hooks/use-repayment-compose-state'
import { useRepaymentOutboundState } from '../hooks/use-repayment-outbound-state'
import { useRepaymentTenantActions } from '../hooks/use-repayment-tenant-actions'
import { useRepaymentTenantTimeline } from '../hooks/use-repayment-tenant-timeline'
import { debtEpisodeTrend } from '../lib/build-tenant-balance-series'
import type { ChronologyEntry } from '../lib/case-file-chronology'
import { chronologyFromActivities } from '../lib/case-file-chronology'
import type { TenantRepaymentRow } from '../lib/classify-tenants'
import { formatDebutBailDisplay } from '../lib/format-debut-bail'
import type { RepaymentAdvancementContext } from '../lib/repayment-activity-mutations'
import { sortRepaymentActivitiesDesc } from '../lib/repayment-activity-order'
import { latestCaseFileActivity } from '../lib/repayment-activity-text'
import {
  deriveRepaymentAdvancementFromSorted,
  deriveRepaymentGestionnaireFromSorted
} from '../lib/repayment-advancement'
import type { RepaymentBucketId } from '../lib/repayment-bucket'
import { deriveRepaymentTagsFromSorted } from '../lib/repayment-tags'
import {
  recordRepaymentEmail,
  repaymentFallbackDestinataire,
  type RepaymentMessageResult,
  sendRepaymentRcs
} from '../lib/send-repayment-message'
import { RepaymentComposeBlock } from './repayment-compose-block'
import { RepaymentTimelineMovementRow } from './repayment-timeline-movement-row'
import { TenantSnapshotCard } from './tenant-snapshot-card'

type RepaymentTenantDrawerProps = {
  url: string | undefined
  userLogin: string
  open: boolean
  onOpenChange: (open: boolean) => void
  sheetOpenToken: number
  timelineRefreshToken?: number
  /**
   * Corps seul — le parent fournit déjà le Drawer / DrawerContent
   * (ex. nested dans le centre de notifications).
   */
  embedded?: boolean
  tenant: TenantRepaymentRow | null
  columnValues?: ColumnValuesConfig
  highlightActivityId?: number
  initialComposeMode?: 'note'
  onAddNote: (comment: string) => RepaymentMessageResult | Promise<RepaymentMessageResult>
  onAdvancementChange: (
    bucket: RepaymentBucketId | null,
    comment: string,
    context: RepaymentAdvancementContext
  ) => boolean | Promise<boolean>
  onTagsChange: (
    tags: string[],
    previousTags: string[],
    comment?: string
  ) => boolean | Promise<boolean>
  onAssignGestionnaire?: (
    user: OrgUser,
    previousEmail: string | null,
    comment?: string
  ) => boolean | Promise<boolean>
  gestionnaireAssignable?: boolean
  onCreateCaseFile: (tenant: TenantRepaymentRow, chronology: ChronologyEntry[]) => void
  onEditCaseFile?: (
    tenant: TenantRepaymentRow,
    row: Activity,
    chronology: ChronologyEntry[]
  ) => void
}

export function RepaymentTenantDrawer({
  url,
  userLogin,
  open,
  onOpenChange,
  sheetOpenToken,
  timelineRefreshToken = 0,
  embedded = false,
  tenant,
  columnValues,
  highlightActivityId,
  initialComposeMode,
  onAddNote,
  onAdvancementChange,
  onTagsChange,
  onAssignGestionnaire,
  gestionnaireAssignable = false,
  onCreateCaseFile,
  onEditCaseFile
}: RepaymentTenantDrawerProps) {
  const [assigningGestionnaire, setAssigningGestionnaire] = useState(false)
  const [presented, setPresented] = useState(false)
  const [nowIso, setNowIso] = useState(() => new Date().toISOString())
  const [timelineFilter, setTimelineFilter] = useState<InspectorTimelineFilter>({ mode: 'all' })
  const seenTenantIdRef = useRef(tenant?.id_bail)

  const {
    timeline: leaseTimeline,
    activeLeaseId,
    isDefaultLease,
    selectLease,
    refresh: refreshLeaseTimeline
  } = useInspectorTimeline({
    url,
    leaseId: tenant?.id_bail,
    clientId: tenant?.id_client,
    enabled: open && tenant != null
  })

  const {
    entries: timelineEntries,
    notifications,
    openActionEvents,
    episode,
    agentBusy,
    initialLoading: timelineInitialLoading,
    loadingMovements,
    movementsError,
    refresh: refreshTimeline,
    applyActivityPatch
  } = useRepaymentTenantTimeline(
    url,
    tenant?.id_client,
    tenant?.id_bail,
    open && tenant != null,
    tenant?.solde_locataire,
    refreshLeaseTimeline
  )

  const refreshAllTimelines = useCallback(
    async (options?: { force?: boolean }) => {
      const result = await refreshTimeline(options)
      refreshLeaseTimeline()
      return result
    },
    [refreshLeaseTimeline, refreshTimeline]
  )

  const mergedTimelineEntries = useMemo(() => {
    const caseActivities = isDefaultLease
      ? timelineEntries.flatMap((entry) =>
          entry.source === 'activity' ? [{ id: entry.id, date: entry.date, row: entry.row }] : []
        )
      : []
    const movements = isDefaultLease
      ? timelineEntries.flatMap((entry) =>
          entry.source === 'movement'
            ? [
                {
                  id: entry.id,
                  date: entry.date,
                  row: entry.row,
                  balanceAfter: entry.balanceAfter,
                  balanceDelta: entry.balanceDelta
                }
              ]
            : []
        )
      : []

    return mergeInspectorTimeline({
      currentRef: tenant?.id_bail ?? '',
      currentModule: 'impayes',
      caseActivities,
      movements,
      timelineEvents: leaseTimeline?.evenements
    })
  }, [isDefaultLease, leaseTimeline?.evenements, tenant?.id_bail, timelineEntries])

  const sortedActivities = useMemo(
    () => sortRepaymentActivitiesDesc(notifications),
    [notifications]
  )
  const { advancement, currentGestionnaire, currentTags } = useMemo(
    () => ({
      advancement: deriveRepaymentAdvancementFromSorted(sortedActivities),
      currentGestionnaire: deriveRepaymentGestionnaireFromSorted(sortedActivities),
      currentTags: deriveRepaymentTagsFromSorted(sortedActivities)
    }),
    [sortedActivities]
  )
  const caseFileActivity = useMemo(() => latestCaseFileActivity(notifications), [notifications])
  const {
    mode: composeMode,
    bucket: draftBucket,
    tags: draftTags,
    comment: draftComment,
    editingNoteId,
    epoch: composeEpoch,
    canSaveAdvancement,
    canSaveTags,
    reset: resetCompose,
    setBucket: setDraftBucket,
    setTags: setDraftTags,
    setComment: setDraftComment,
    startAction,
    startAdvancement,
    startAssignment,
    startEmail,
    startEditNote,
    startNote,
    startRcs,
    startTags,
    startTodo
  } = useRepaymentComposeState(advancement, currentTags)
  const onEmailOpenError = useCallback(() => {
    toast.add({ title: 'Impossible d’ouvrir le client mail', type: 'error' })
  }, [])
  const {
    clearEmailReview,
    clearPendingMailto,
    clearRcsReview,
    emailBody,
    emailConfirmOpen,
    emailSubject,
    pendingMailto,
    pendingRcsAction,
    reset: resetOutbound,
    selectEmailTemplate,
    selectMailtoTemplate,
    selectRcsTemplate,
    setEmailBody,
    setEmailSubject,
    setRcsCompose,
    rcsCompose
  } = useRepaymentOutboundState(onEmailOpenError)
  const {
    submitting,
    deleteTarget,
    deletingNote,
    runSubmission,
    revalidateTimeline,
    afterSuccessfulWrite,
    handleEditNote,
    handleRequestDeleteNote,
    handleConfirmDeleteNote,
    handleBoost,
    handleReportAiNote,
    handleSubmitAction,
    patchAction,
    handleReopenAction,
    handleEditAction,
    handleImportEml,
    cancelDelete
  } = useRepaymentTenantActions({
    url,
    tenant,
    userLogin,
    refreshTimeline: refreshAllTimelines,
    applyActivityPatch
  })

  const openActions = useMemo(() => listOpenActions(openActionEvents), [openActionEvents])

  const showCaseLoader = Boolean(tenant) && ((!embedded && !presented) || timelineInitialLoading)

  const {
    leftRef: scrollRef,
    rightRef: historyScrollRef,
    historyScrollElRef,
    scrollComposeIntoView
  } = useInspectorScroll({
    open: open && tenant != null,
    resetKey: tenant != null ? `${tenant.id_bail}:${sheetOpenToken}` : null,
    highlightActivityId,
    historyLoading: showCaseLoader,
    entryCount: mergedTimelineEntries.length
  })

  useEffect(() => {
    const tenantId = tenant?.id_bail
    if (seenTenantIdRef.current === tenantId) return
    seenTenantIdRef.current = tenantId
    setAssigningGestionnaire(false)
    setTimelineFilter({ mode: 'all' })
    resetCompose()
    resetOutbound()
  }, [resetCompose, resetOutbound, tenant?.id_bail])

  useEffect(() => {
    if (!open || initialComposeMode !== 'note') return
    startNote()
    scrollComposeIntoView()
  }, [initialComposeMode, open, scrollComposeIntoView, sheetOpenToken, startNote])

  const seenTimelineRefreshRef = useRef(timelineRefreshToken)
  useEffect(() => {
    if (seenTimelineRefreshRef.current === timelineRefreshToken) return
    seenTimelineRefreshRef.current = timelineRefreshToken
    if (!open || !tenant) return
    void refreshAllTimelines({ force: true })
  }, [open, refreshAllTimelines, tenant, timelineRefreshToken])

  const handleDrawerOpenChangeComplete = useCallback((nextOpen: boolean) => {
    setPresented(nextOpen)
    if (nextOpen) setNowIso(new Date().toISOString())
  }, [])

  const handleStartNote = useCallback(() => {
    startNote()
    scrollComposeIntoView()
  }, [scrollComposeIntoView, startNote])

  const handleStartReply = useCallback(
    (_activityId: number, author: string) => {
      startNote(replyAuthorMentionSeed(author, userLogin))
      scrollComposeIntoView()
    },
    [scrollComposeIntoView, startNote, userLogin]
  )

  const handleStartEditNote = useCallback(
    (row: Activity) => {
      if (row.type !== 'note') return
      clearRcsReview()
      clearEmailReview()
      startEditNote(row.id, row.content)
      scrollComposeIntoView()
    },
    [clearEmailReview, clearRcsReview, scrollComposeIntoView, startEditNote]
  )

  const focusComposeVerbs = useCallback(() => {
    const focus = () =>
      document.querySelector<HTMLElement>('[data-inspector-compose-verbs] button')?.focus()
    requestAnimationFrame(() => requestAnimationFrame(focus))
  }, [])

  const handleAssignGestionnaireSubmit = useCallback(
    (user: OrgUser) => {
      if (!onAssignGestionnaire) return
      void runSubmission('assignment', async (isCurrent) => {
        setAssigningGestionnaire(true)
        try {
          const ok = await onAssignGestionnaire(user, currentGestionnaire.handle, draftComment)
          if (!ok) return false
          await afterSuccessfulWrite(isCurrent)
          if (!isCurrent()) return true
          toast.add({ title: 'Référent affecté', type: 'success' })
          resetCompose()
          return true
        } finally {
          if (isCurrent()) setAssigningGestionnaire(false)
        }
      })
    },
    [
      currentGestionnaire.handle,
      draftComment,
      afterSuccessfulWrite,
      onAssignGestionnaire,
      resetCompose,
      runSubmission
    ]
  )

  const handleConfirmEmailSent = useCallback(() => {
    const email = pendingMailto
    if (!tenant || !email) return
    void runSubmission('email', async (isCurrent) => {
      const { action, subject, body } = email
      if (!action) return false
      const result = await recordRepaymentEmail({
        url,
        tenantId: tenant.id_bail,
        recipient: email.toAddress,
        subject,
        body,
        action
      })
      if (!result.ok) return false
      await afterSuccessfulWrite(isCurrent)
      if (!isCurrent()) return true
      toast.add({ title: 'Message enregistré dans l’historique', type: 'success' })
      clearPendingMailto()
      return true
    })
  }, [clearPendingMailto, afterSuccessfulWrite, pendingMailto, runSubmission, tenant, url])

  const handleSubmitActionCompose = useCallback(
    async (draft: Parameters<typeof handleSubmitAction>[0]) => {
      const ok = await handleSubmitAction(draft)
      if (ok) resetCompose()
      return ok
    },
    [handleSubmitAction, resetCompose]
  )

  const handleSubmitNote = useCallback(
    (comment?: string) => {
      const text = (typeof comment === 'string' ? comment : draftComment).trim()
      if (!text || !tenant) return
      if (editingNoteId != null) {
        void runSubmission('note', async (isCurrent) => {
          const ok = await handleEditNote(editingNoteId, text)
          if (!ok) return false
          if (!isCurrent()) return true
          resetCompose()
          focusComposeVerbs()
          return true
        })
        return
      }
      void runSubmission('note', async (isCurrent) => {
        const result = await onAddNote(text)
        if (!result.ok) return false
        await afterSuccessfulWrite(isCurrent)
        if (!isCurrent()) return true
        toast.add({ title: 'Note enregistrée dans l’historique', type: 'success' })
        resetCompose()
        focusComposeVerbs()
        return true
      })
    },
    [
      afterSuccessfulWrite,
      draftComment,
      editingNoteId,
      focusComposeVerbs,
      handleEditNote,
      onAddNote,
      resetCompose,
      runSubmission,
      tenant
    ]
  )

  const handleSubmitAdvancement = useCallback(() => {
    void runSubmission('advancement', async (isCurrent) => {
      const ok = await onAdvancementChange(draftBucket, draftComment, {
        previousBucket: advancement.bucket,
        id_bail: tenant?.id_bail
      })
      await afterSuccessfulWrite(isCurrent)
      if (!ok) return false
      if (!isCurrent()) return true
      toast.add({ title: 'Avancement enregistré', type: 'success' })
      resetCompose()
      return true
    })
  }, [
    advancement.bucket,
    draftBucket,
    draftComment,
    afterSuccessfulWrite,
    onAdvancementChange,
    resetCompose,
    runSubmission,
    tenant?.id_bail
  ])

  const handleStartTags = useCallback(() => {
    startTags()
    scrollComposeIntoView()
  }, [scrollComposeIntoView, startTags])

  const handleStartAdvancement = useCallback(() => {
    startAdvancement()
    scrollComposeIntoView()
  }, [scrollComposeIntoView, startAdvancement])

  const handleStartAssignment = useCallback(() => {
    startAssignment()
    scrollComposeIntoView()
  }, [scrollComposeIntoView, startAssignment])

  const handleSubmitTags = useCallback(() => {
    void runSubmission('tags', async (isCurrent) => {
      const ok = await onTagsChange(draftTags, currentTags, draftComment)
      await afterSuccessfulWrite(isCurrent)
      if (!ok) return false
      if (!isCurrent()) return true
      toast.add({ title: 'Tags enregistrés', type: 'success' })
      resetCompose()
      return true
    })
  }, [
    currentTags,
    draftComment,
    draftTags,
    afterSuccessfulWrite,
    onTagsChange,
    resetCompose,
    runSubmission
  ])

  const handleSubmitRcs = useCallback(() => {
    const payload = tenant ? rcsComposePayload(rcsCompose) : null
    if (!tenant || !payload) return
    const action = pendingRcsAction
    if (!action) {
      toast.add({ title: 'Modèle de message invalide', type: 'error' })
      return
    }
    void runSubmission('rcs', async (isCurrent) => {
      const result = await sendRepaymentRcs({
        url,
        tenantId: tenant.id_bail,
        recipient: payload.destinataire,
        content: { ...payload.contenu, action }
      })
      if (!result.ok) {
        if (result.activity) await revalidateTimeline()
        if (isCurrent()) {
          toast.add({
            title: result.message ?? 'Impossible d’envoyer le message',
            type: 'error'
          })
        }
        return false
      }
      await afterSuccessfulWrite(isCurrent)
      if (!isCurrent()) return true
      toast.add({ title: 'Message envoyé', type: 'success' })
      clearRcsReview()
      resetCompose()
      return true
    })
  }, [
    afterSuccessfulWrite,
    clearRcsReview,
    pendingRcsAction,
    resetCompose,
    revalidateTimeline,
    rcsCompose,
    runSubmission,
    tenant,
    url
  ])

  const handleSubmitEmail = useCallback(() => {
    const trimmed = emailBody.trim()
    if (!trimmed) return
    toast.add({
      title: 'L’envoi d’e-mails depuis Pierre n’est pas encore configuré',
      type: 'info'
    })
  }, [emailBody])

  const handleCreateCaseFile = () => {
    if (!tenant) return
    onCreateCaseFile(tenant, chronologyFromActivities(null, notifications))
  }

  const handleEditCaseFile = useCallback(
    (row: Activity) => {
      if (!tenant || !onEditCaseFile || row.type !== 'dossier_impayes') return
      onEditCaseFile(tenant, row, chronologyFromActivities(row.caseFile, notifications))
    },
    [notifications, onEditCaseFile, tenant]
  )

  const handleCancelCompose = useCallback(() => {
    clearRcsReview()
    clearEmailReview()
    resetCompose()
  }, [clearEmailReview, clearRcsReview, resetCompose])

  const handleStartTodo = useCallback(() => {
    clearRcsReview()
    startTodo()
    scrollComposeIntoView()
  }, [clearRcsReview, scrollComposeIntoView, startTodo])

  const handleStartAction = useCallback(() => {
    clearRcsReview()
    startAction()
    scrollComposeIntoView()
  }, [clearRcsReview, scrollComposeIntoView, startAction])

  const handleSelectRcsTemplate = useCallback(
    (resolved: ResolvedRepaymentRcs) => {
      if (!tenant) return
      startRcs()
      selectRcsTemplate(resolved, repaymentFallbackDestinataire(tenant, 'rcs'))
      scrollComposeIntoView()
    },
    [scrollComposeIntoView, selectRcsTemplate, startRcs, tenant]
  )

  const handleSelectEmailTemplate = useCallback(
    (resolved: ResolvedRepaymentEmail) => {
      startEmail()
      selectEmailTemplate(resolved)
      scrollComposeIntoView()
    },
    [scrollComposeIntoView, selectEmailTemplate, startEmail]
  )

  if (!tenant) {
    if (embedded) return null

    return (
      <Drawer
        open={false}
        onOpenChange={onOpenChange}
        onOpenChangeComplete={handleDrawerOpenChangeComplete}
        swipeDirection="right"
      >
        <DrawerContent variant="inspector" />
      </Drawer>
    )
  }

  const drawerTitle = `${tenant.id_client} · ${tenant.id_bail}`

  const drawerBody = (
    <InspectorSplit
      leftRef={scrollRef}
      rightRef={historyScrollRef}
      left={
        <div className="flex min-h-full flex-col gap-3">
          <TenantSnapshotCard
            tenant={tenant}
            debtTrend={loadingMovements || movementsError ? 'flat' : debtEpisodeTrend(episode)}
            bucket={advancement.bucket}
            lastAction={advancement.action}
            tags={currentTags}
            gestionnaire={currentGestionnaire}
            leaseLotId={leaseTimeline?.lot?.id_lot ?? leaseTimeline?.bail?.id_lot_principal}
            columnValues={columnValues}
          />
          <OpenActionsCard
            actions={openActions}
            formatDate={(value) => formatDebutBailDisplay(value) ?? value}
            saving={submitting === 'action'}
            userLogin={userLogin}
            url={url}
            onComplete={(id) => patchAction(id, 'completeTask', '')}
            onIgnore={(id, motif) => patchAction(id, 'ignoreTask', motif)}
            onEdit={handleEditAction}
            onDelete={handleRequestDeleteNote}
          />
          {showCaseLoader ? (
            <InspectorTimelineSkeleton variant="repayment" pane="present" />
          ) : (
            <RepaymentComposeBlock
              tenant={tenant}
              userLogin={userLogin}
              todayIso={nowIso}
              composeMode={composeMode}
              composeEpoch={composeEpoch}
              currentGestionnaire={currentGestionnaire}
              columnValues={columnValues}
              draftBucket={draftBucket}
              onDraftBucketChange={setDraftBucket}
              draftTags={draftTags}
              onDraftTagsChange={setDraftTags}
              draftComment={draftComment}
              onDraftCommentChange={setDraftComment}
              advancementCanSave={canSaveAdvancement}
              tagsCanSave={canSaveTags}
              currentTags={currentTags}
              onStartNote={handleStartNote}
              onStartTodo={handleStartTodo}
              onStartAction={handleStartAction}
              onStartAdvancement={handleStartAdvancement}
              onStartTags={handleStartTags}
              onStartAssignGestionnaire={
                gestionnaireAssignable && onAssignGestionnaire ? handleStartAssignment : undefined
              }
              onSelectRcsTemplate={handleSelectRcsTemplate}
              onSelectEmailTemplate={handleSelectEmailTemplate}
              onSelectMailtoTemplate={selectMailtoTemplate}
              onCreateCaseFile={handleCreateCaseFile}
              caseFileActivity={caseFileActivity}
              onEditCaseFile={onEditCaseFile ? handleEditCaseFile : undefined}
              onCancelCompose={handleCancelCompose}
              onSubmitNote={handleSubmitNote}
              onSubmitAdvancement={handleSubmitAdvancement}
              onSubmitTags={handleSubmitTags}
              onSubmitAction={handleSubmitActionCompose}
              onImportEml={handleImportEml}
              onAssignGestionnaire={
                onAssignGestionnaire ? handleAssignGestionnaireSubmit : undefined
              }
              gestionnaireAssignable={gestionnaireAssignable}
              url={url}
              assigningGestionnaire={assigningGestionnaire}
              submitting={
                submitting === 'note' ||
                submitting === 'advancement' ||
                submitting === 'action' ||
                submitting === 'rcs' ||
                submitting === 'email' ||
                submitting === 'eml' ||
                submitting === 'tags'
              }
              rcsCompose={rcsCompose}
              onRcsComposeChange={setRcsCompose}
              onSubmitRcs={handleSubmitRcs}
              emailSubject={emailSubject}
              onEmailSubjectChange={setEmailSubject}
              emailBody={emailBody}
              onEmailBodyChange={setEmailBody}
              onSubmitEmail={handleSubmitEmail}
            />
          )}
        </div>
      }
      rightHeader={
        <InspectorTimelineFilterBar
          entries={mergedTimelineEntries}
          filter={timelineFilter}
          onFilterChange={setTimelineFilter}
          caseLabel="Ce dossier"
          activeLeaseId={activeLeaseId}
          relatedLeases={leaseTimeline?.autres_baux}
          onSelectLease={selectLease}
        />
      }
      right={
        showCaseLoader ? (
          <InspectorTimelineSkeleton variant="repayment" pane="history" />
        ) : (
          <InspectorTimelineList
            key={`${tenant.id_bail}:${activeLeaseId ?? ''}`}
            entries={mergedTimelineEntries}
            filter={timelineFilter}
            scrollRootRef={historyScrollElRef}
            highlightActivityId={highlightActivityId}
            agentBusy={agentBusy}
            alerts={leaseTimeline?.alertes}
            renderEntry={(entry, index, meta) => {
              if (entry.kind === 'movement') {
                const date = typeof entry.row.exigible_le === 'string' ? entry.row.exigible_le : ''
                return (
                  <TimelineSwissRow
                    key={entry.id}
                    dateTime={date}
                    dateLabel={date ? formatInspectorTimelineDateline(date) : '—'}
                    weight="envelope"
                    showDay={meta?.showDay}
                    newDay={meta?.newDay}
                    dataTimelineId={entry.id}
                  >
                    <RepaymentTimelineMovementRow
                      row={entry.row}
                      balanceAfter={entry.balanceAfter}
                      balanceDelta={entry.balanceDelta}
                    />
                  </TimelineSwissRow>
                )
              }

              return (
                <InspectorTimelineEntryItem
                  key={entry.id}
                  entry={entry}
                  index={index}
                  userLogin={userLogin}
                  highlightActivityId={highlightActivityId}
                  showDay={meta?.showDay}
                  newDay={meta?.newDay}
                  weldedInbound={meta?.weldedInbound}
                  workOrderMeta={meta?.workOrderMeta}
                  savingAction={submitting === 'action'}
                  onBoost={(id, emoji) => handleBoost(id, emoji)}
                  onReply={(row) => handleStartReply(row.id, row.author)}
                  onEditNote={handleStartEditNote}
                  onDeleteActivity={handleRequestDeleteNote}
                  onReportAiNote={handleReportAiNote}
                  onReopenAction={handleReopenAction}
                  onEditCaseFile={onEditCaseFile ? handleEditCaseFile : undefined}
                  allowReplyToPlan
                  allowDeleteTodo
                />
              )
            }}
          />
        )
      }
    />
  )

  return (
    <InspectorDrawerShell
      title={drawerTitle}
      open={open}
      embedded={embedded}
      onOpenChange={onOpenChange}
      onOpenChangeComplete={handleDrawerOpenChangeComplete}
      body={drawerBody}
      dialogs={
        <>
          <ConfirmDialog
            open={emailConfirmOpen}
            title="Avez-vous envoyé cet e-mail ?"
            description={
              pendingMailto?.subject
                ? `Objet : ${pendingMailto.subject}`
                : 'Confirmez l’envoi pour l’enregistrer dans l’historique du dossier.'
            }
            confirmLabel="Oui, enregistrer"
            cancelLabel="Non"
            onCancel={() => {
              if (submitting !== 'email') clearPendingMailto()
            }}
            onConfirm={handleConfirmEmailSent}
          />
          <InspectorDeleteActivityDialog
            open={deleteTarget != null}
            onCancel={() => {
              if (!deletingNote) cancelDelete()
            }}
            onConfirm={() => {
              void handleConfirmDeleteNote()
            }}
          />
        </>
      }
    />
  )
}
