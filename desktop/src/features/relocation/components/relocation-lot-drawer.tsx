import { moduleMessageKey, type RelocationMessage } from '@pierre/shared/module-messages'
import type { RelocationRotation } from '@pierre/shared/relocation'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'

import { useResolvedUiSettings } from '@/contexts/ui-settings-context'
import { useNotificationTimeline } from '@/features/activity/hooks/use-notification-timeline'
import { serverApi } from '@/shared/api'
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
import { toLocalIsoDate } from '@/shared/components/ui/date-picker'
import { Drawer, DrawerContent } from '@/shared/components/ui/drawer'
import {
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator
} from '@/shared/components/ui/dropdown-menu'
import { toast } from '@/shared/components/ui/toast'
import { useCaseActivityActions } from '@/shared/hooks/use-case-activity-actions'
import { useInspectorScroll } from '@/shared/hooks/use-inspector-scroll'
import { useInspectorTimeline } from '@/shared/hooks/use-inspector-timeline'
import { listOpenActions } from '@/shared/lib/activities/action-activity'
import { replyAuthorMentionSeed } from '@/shared/lib/activities/mentions'
import { relocationSetup } from '@/shared/lib/instance-customization'
import {
  type InspectorTimelineFilter,
  mergeInspectorTimeline
} from '@/shared/lib/timeline/inspector-timeline'
import { resolveRelocationSettings } from '@/shared/lib/ui-settings/schema'
import type { Activity } from '@/shared/types/activities'
import type { OrgUser } from '@/shared/types/users'

import { formatFrenchDate } from '../lib/relocation-format'
import {
  RelocationComposeBlock,
  type RelocationComposeMode,
  type RelocationEditableDateField
} from './relocation-compose-block'
import { RelocationContactDraft, type RelocationSendRequest } from './relocation-contact-draft'
import { RelocationSnapshotCard } from './relocation-snapshot-card'

type RelocationLotDrawerProps = {
  url: string | undefined
  userLogin: string
  today: string
  open: boolean
  onOpenChange: (open: boolean) => void
  sheetOpenToken: number
  embedded?: boolean
  rotation: RelocationRotation | null
  highlightActivityId?: number
  onMutated?: () => void
}

export function RelocationLotDrawer({
  url,
  userLogin,
  today,
  open,
  onOpenChange,
  sheetOpenToken,
  embedded = false,
  rotation,
  highlightActivityId,
  onMutated
}: RelocationLotDrawerProps) {
  const uiSettings = resolveRelocationSettings(useResolvedUiSettings().relocation)
  const { config, messages, senderEmail } = relocationSetup()
  const [composeMode, setComposeMode] = useState<RelocationComposeMode>(null)
  const [selectedTemplate, setSelectedTemplate] = useState<RelocationMessage | null>(null)
  const [draftComment, setDraftComment] = useState('')
  const [draftTags, setDraftTags] = useState<string[]>([])
  const [editingNoteId, setEditingNoteId] = useState<number | null>(null)
  const [deleteTarget, setDeleteTarget] = useState<number | null>(null)
  const [deleting, setDeleting] = useState(false)
  const [customSubmitting, setCustomSubmitting] = useState(false)
  const [timelineFilter, setTimelineFilter] = useState<InspectorTimelineFilter>({ mode: 'all' })
  const [todayIso] = useState(() => toLocalIsoDate(new Date()))
  const seenCaseRef = useRef(rotation?.id_dossier)

  const { timeline: lotTimeline, refresh: refreshLotTimeline } = useInspectorTimeline({
    url,
    unitId: rotation?.id_lot,
    enabled: open && rotation != null
  })

  const {
    rows,
    agentBusy,
    initialLoading,
    refresh: refreshActivities
  } = useNotificationTimeline(
    url,
    'relocation',
    rotation?.id_dossier,
    open && rotation != null,
    refreshLotTimeline
  )

  const refreshAll = useCallback(async () => {
    await refreshActivities()
    refreshLotTimeline()
    onMutated?.()
  }, [onMutated, refreshActivities, refreshLotTimeline])

  const caseActions = useCaseActivityActions({
    url,
    module: 'relocation',
    ref: rotation?.id_dossier ?? '',
    userLogin,
    refresh: refreshAll
  })

  useEffect(() => {
    const id = rotation?.id_dossier
    if (seenCaseRef.current === id) return
    seenCaseRef.current = id
    setComposeMode(null)
    setDraftComment('')
    setEditingNoteId(null)
    setTimelineFilter({ mode: 'all' })
  }, [rotation?.id_dossier])

  const openActions = useMemo(() => listOpenActions(rows), [rows])

  const currentRotationRefs = useMemo(() => {
    const refs = new Set<string>()
    if (!rotation) return refs
    if (rotation.bail_sortant?.id_bail) refs.add(rotation.bail_sortant.id_bail)
    if (rotation.bail_entrant?.id_bail) refs.add(rotation.bail_entrant.id_bail)
    for (const c of rotation.candidatures) refs.add(c.id_candidature)
    for (const t of rotation.travaux) refs.add(t.id_bon_travaux)
    return refs
  }, [rotation])

  const mergedTimelineEntries = useMemo(() => {
    const caseActivities = rows.map((row) => ({
      id: `activity:${row.id}`,
      date: row.occurredAt,
      row
    }))
    return mergeInspectorTimeline({
      currentRef: rotation?.id_dossier ?? '',
      currentModule: 'relocation',
      currentRotationRefs,
      caseActivities,
      timelineEvents: lotTimeline?.evenements
    })
  }, [currentRotationRefs, lotTimeline?.evenements, rotation?.id_dossier, rows])

  const { leftRef, rightRef, historyScrollElRef, scrollComposeIntoView } = useInspectorScroll({
    open: open && rotation != null,
    resetKey: rotation != null ? `${rotation.id_dossier}:${sheetOpenToken}` : null,
    highlightActivityId,
    historyLoading: initialLoading,
    entryCount: mergedTimelineEntries.length
  })

  const resetCompose = useCallback(() => {
    setComposeMode(null)
    setSelectedTemplate(null)
    setDraftComment('')
    setEditingNoteId(null)
  }, [])

  const handleSendContact = useCallback(
    async (request: RelocationSendRequest) => {
      if (!rotation || !url) return
      setCustomSubmitting(true)
      try {
        const res =
          request.channel === 'rcs'
            ? await serverApi.sendCommunication({
                url,
                idempotencyKey: crypto.randomUUID(),
                module: 'relocation',
                targetRef: rotation.id_dossier,
                ...(request.id_bail ? { id_bail: request.id_bail } : {}),
                channel: 'rcs',
                recipient: request.recipient,
                content: {
                  body: request.body,
                  sms_fallback: request.sms_fallback,
                  choices: request.choices,
                  action: request.action,
                  destinataire: request.destinataire
                }
              })
            : await serverApi.sendCommunication({
                url,
                idempotencyKey: crypto.randomUUID(),
                module: 'relocation',
                targetRef: rotation.id_dossier,
                ...(request.id_bail ? { id_bail: request.id_bail } : {}),
                channel: 'email',
                recipient: request.recipient,
                content: {
                  subject: request.subject,
                  body: request.body,
                  action: request.action,
                  destinataire: request.destinataire
                }
              })
        if (!res || 'error' in res) {
          toast.add({
            title: res && 'error' in res ? res.error.message : 'Impossible d’envoyer le message',
            type: 'error'
          })
          return
        }
        toast.add({ title: 'Message envoyé', type: 'success' })
        await refreshAll()
        resetCompose()
      } finally {
        setCustomSubmitting(false)
      }
    },
    [refreshAll, resetCompose, rotation, url]
  )

  const contactMenuItems = useMemo(() => {
    if (messages.length === 0) return undefined
    const groups: { group: string; items: RelocationMessage[] }[] = []
    for (const msg of messages) {
      const last = groups.at(-1)
      if (last?.group === msg.group) last.items.push(msg)
      else groups.push({ group: msg.group, items: [msg] })
    }
    return (
      <>
        {groups.map((entry, idx) => (
          <div key={entry.group}>
            {idx > 0 ? <DropdownMenuSeparator /> : null}
            <DropdownMenuGroup>
              <DropdownMenuLabel>{entry.group}</DropdownMenuLabel>
              {entry.items.map((msg) => {
                const emailBlocked = msg.kind === 'email' && !senderEmail
                return (
                  <DropdownMenuItem
                    key={moduleMessageKey(msg)}
                    disabled={emailBlocked}
                    title={
                      emailBlocked
                        ? 'Adresse d’expédition (senderEmail) manquante dans la configuration Relocation'
                        : undefined
                    }
                    onClick={() => {
                      setSelectedTemplate(msg)
                      setComposeMode('contact')
                      scrollComposeIntoView()
                    }}
                  >
                    <span className="truncate">
                      {emailBlocked ? `${msg.label} (expéditeur requis)` : msg.label}
                    </span>
                  </DropdownMenuItem>
                )
              })}
            </DropdownMenuGroup>
          </div>
        ))}
      </>
    )
  }, [messages, scrollComposeIntoView, senderEmail])

  const handleStartMode = useCallback(
    (mode: Exclude<RelocationComposeMode, null>) => {
      setEditingNoteId(null)
      setDraftComment('')
      if (mode === 'tags' && rotation) setDraftTags([...rotation.etiquettes])
      setComposeMode(mode)
      scrollComposeIntoView()
    },
    [rotation, scrollComposeIntoView]
  )

  const handleStartReply = useCallback(
    (author: string) => {
      setEditingNoteId(null)
      setDraftComment(replyAuthorMentionSeed(author, userLogin))
      setComposeMode('note')
      scrollComposeIntoView()
    },
    [scrollComposeIntoView, userLogin]
  )

  const handleStartEditNote = useCallback(
    (row: Activity) => {
      if (row.type !== 'note') return
      setEditingNoteId(row.id)
      setDraftComment(row.content)
      setComposeMode('edit_note')
      scrollComposeIntoView()
    },
    [scrollComposeIntoView]
  )

  const handleSubmitNote = useCallback(async () => {
    const text = draftComment.trim()
    if (!text || !rotation || !url) return
    if (editingNoteId != null) {
      const ok = await caseActions.editNote(editingNoteId, text)
      if (ok) resetCompose()
      return
    }
    setCustomSubmitting(true)
    try {
      const res = await serverApi.createActivity?.({
        url,
        module: 'relocation',
        targetRef: rotation.id_dossier,
        type: 'note',
        content: text
      })
      if (!res?.data?.id) {
        toast.add({ title: 'Impossible d’enregistrer la note', type: 'error' })
        return
      }
      toast.add({ title: 'Note enregistrée', type: 'success' })
      await refreshAll()
      resetCompose()
    } finally {
      setCustomSubmitting(false)
    }
  }, [caseActions, draftComment, editingNoteId, refreshAll, resetCompose, rotation, url])

  const handleSubmitDate = useCallback(
    async (field: RelocationEditableDateField, value: string | null, comment: string) => {
      if (!rotation || !url) return
      setCustomSubmitting(true)
      try {
        const res = await serverApi.createActivity?.({
          url,
          module: 'relocation',
          targetRef: rotation.id_dossier,
          type: 'changement',
          field,
          after: value,
          ...(comment.trim() ? { content: comment.trim() } : {})
        })
        if (!res?.data?.id) {
          toast.add({ title: 'Impossible d’enregistrer la date', type: 'error' })
          return
        }
        toast.add({ title: 'Date enregistrée', type: 'success' })
        await refreshAll()
        resetCompose()
      } finally {
        setCustomSubmitting(false)
      }
    },
    [refreshAll, resetCompose, rotation, url]
  )

  const handleSubmitBucket = useCallback(
    async (bucket: string, comment: string) => {
      if (!rotation || !url) return
      setCustomSubmitting(true)
      try {
        const res = await serverApi.createActivity?.({
          url,
          module: 'relocation',
          targetRef: rotation.id_dossier,
          type: 'changement',
          field: 'etape',
          after: bucket,
          ...(comment.trim() ? { content: comment.trim() } : {})
        })
        if (!res?.data?.id) {
          toast.add({ title: 'Impossible de changer le panier', type: 'error' })
          return
        }
        toast.add({ title: 'Panier mis à jour', type: 'success' })
        await refreshAll()
        resetCompose()
      } finally {
        setCustomSubmitting(false)
      }
    },
    [refreshAll, resetCompose, rotation, url]
  )

  const handleSubmitTags = useCallback(async () => {
    if (!rotation) return
    const ok = await caseActions.saveTags(draftTags, rotation.etiquettes, draftComment, config.tags)
    if (ok) resetCompose()
  }, [caseActions, config.tags, draftComment, draftTags, resetCompose, rotation])

  const handleAssignReferent = useCallback(
    async (user: OrgUser) => {
      const ok = await caseActions.assignReferent(user, draftComment)
      if (ok) resetCompose()
    },
    [caseActions, draftComment, resetCompose]
  )

  const handleConfirmDelete = useCallback(async () => {
    if (deleteTarget == null) return
    setDeleting(true)
    try {
      await caseActions.deleteActivity(deleteTarget)
    } finally {
      setDeleting(false)
      setDeleteTarget(null)
    }
  }, [caseActions, deleteTarget])

  if (!rotation) {
    if (embedded) return null
    return (
      <Drawer open={false} onOpenChange={onOpenChange} swipeDirection="right">
        <DrawerContent variant="inspector" />
      </Drawer>
    )
  }

  const submitting = caseActions.submitting != null || customSubmitting

  const body = (
    <InspectorSplit
      leftRef={leftRef}
      rightRef={rightRef}
      left={
        <div className="flex min-h-full flex-col gap-3">
          <RelocationSnapshotCard
            rotation={rotation}
            today={today}
            uiSettings={uiSettings}
            buckets={config.buckets}
          />
          <OpenActionsCard
            actions={openActions}
            formatDate={(val) => formatFrenchDate(val)}
            saving={submitting}
            userLogin={userLogin}
            url={url}
            onComplete={(id) => void caseActions.patchAction(id, { operation: 'completeTask' })}
            onIgnore={(id, reason) =>
              void caseActions.patchAction(id, { operation: 'ignoreTask', reason })
            }
            onEdit={(id, next) =>
              caseActions.patchAction(id, {
                operation: 'updateTask',
                subject: next.action,
                assignees: [next.assignee],
                dueOn: next.dueOn,
                content: next.note
              })
            }
            onDelete={(id) => setDeleteTarget(id)}
          />
          {initialLoading ? (
            <InspectorTimelineSkeleton variant="ticket" pane="present" />
          ) : (
            <RelocationComposeBlock
              rotation={rotation}
              config={config}
              userLogin={userLogin}
              todayIso={todayIso}
              url={url}
              composeMode={composeMode}
              submitting={submitting}
              draftComment={draftComment}
              onDraftCommentChange={setDraftComment}
              draftTags={draftTags}
              onDraftTagsChange={setDraftTags}
              onStartMode={handleStartMode}
              onCancelCompose={resetCompose}
              onSubmitNote={() => void handleSubmitNote()}
              onSubmitAction={async (draft) => {
                const ok = await caseActions.createAction(draft)
                if (ok) resetCompose()
                return ok
              }}
              onSubmitDate={(field, val, note) => void handleSubmitDate(field, val, note)}
              onSubmitTags={() => void handleSubmitTags()}
              onAssignReferent={(user) => void handleAssignReferent(user)}
              onSubmitBucket={(bucket, note) => void handleSubmitBucket(bucket, note)}
              onImportEml={(file) => void caseActions.importEml(file)}
              contactMenuItems={contactMenuItems}
              contactDraft={
                selectedTemplate ? (
                  <RelocationContactDraft
                    key={moduleMessageKey(selectedTemplate)}
                    template={selectedTemplate}
                    rotation={rotation}
                    sending={submitting}
                    onCancel={resetCompose}
                    onSend={(req) => void handleSendContact(req)}
                  />
                ) : null
              }
            />
          )}
        </div>
      }
      rightHeader={
        <InspectorTimelineFilterBar
          entries={mergedTimelineEntries}
          filter={timelineFilter}
          onFilterChange={setTimelineFilter}
          caseLabel="Cette rotation"
        />
      }
      right={
        initialLoading ? (
          <InspectorTimelineSkeleton variant="ticket" pane="history" />
        ) : (
          <InspectorTimelineList
            key={rotation.id_dossier}
            entries={mergedTimelineEntries}
            filter={timelineFilter}
            scrollRootRef={historyScrollElRef}
            highlightActivityId={highlightActivityId}
            agentBusy={agentBusy}
            alerts={lotTimeline?.alertes}
            renderEntry={(entry, index, meta) => (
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
                savingAction={submitting}
                onBoost={(id, emoji) => caseActions.boostActivity(id, emoji)}
                onReply={(row) => handleStartReply(row.author)}
                onEditNote={handleStartEditNote}
                onDeleteActivity={setDeleteTarget}
                onReportAiNote={(id, reason) => caseActions.reportAiNote(id, reason)}
                onReopenAction={(id, assignee, dueOn) =>
                  void caseActions.patchAction(id, {
                    operation: 'reopenTask',
                    assignees: [assignee],
                    dueOn
                  })
                }
                allowDeleteTodo
              />
            )}
          />
        )
      }
    />
  )

  return (
    <InspectorDrawerShell
      title={rotation.id_lot}
      open={open}
      embedded={embedded}
      onOpenChange={onOpenChange}
      body={body}
      dialogs={
        <InspectorDeleteActivityDialog
          open={deleteTarget != null}
          onCancel={() => {
            if (!deleting) setDeleteTarget(null)
          }}
          onConfirm={() => void handleConfirmDelete()}
        />
      }
    />
  )
}
