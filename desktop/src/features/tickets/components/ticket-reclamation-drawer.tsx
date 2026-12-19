import { rcsComposePayload, type RcsContenu } from '@pierre/shared/rcs-message'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'

import { useNotificationTimeline } from '@/features/activity/hooks/use-notification-timeline'
import { useTicketOutboundState } from '@/features/tickets/hooks/use-ticket-outbound-state'
import type { TicketComposeMode } from '@/features/tickets/hooks/use-tickets-view-data'
import { buildTicketTimeline } from '@/features/tickets/lib/build-ticket-timeline'
import {
  isTicketBucketId,
  NON_TRAITEES_TICKET_BUCKET_ID,
  resolveTicketBucket,
  type TicketBucketId
} from '@/features/tickets/lib/ticket-bucket'
import { canonicalizeTicketTags, ticketTagOptions } from '@/features/tickets/lib/ticket-tags'
import { useWorkflowExport } from '@/features/workflow/hooks/use-workflow-export'
import {
  generateDocxFilename,
  generateDocxFromTemplate
} from '@/features/workflow/lib/generate-docx'
import { serverApi } from '@/shared/api'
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
import { toast } from '@/shared/components/ui/toast'
import { useCaseActivityActions } from '@/shared/hooks/use-case-activity-actions'
import { useInspectorScroll } from '@/shared/hooks/use-inspector-scroll'
import { useInspectorTimeline } from '@/shared/hooks/use-inspector-timeline'
import { type ActionDraft, listOpenActions } from '@/shared/lib/activities/action-activity'
import {
  deriveCaseAssignment,
  deriveCaseBucket,
  deriveCaseTags
} from '@/shared/lib/activities/case-activities'
import { replyAuthorMentionSeed } from '@/shared/lib/activities/mentions'
import {
  readExternalApplication,
  resolveExternalApplicationTarget
} from '@/shared/lib/external-application'
import { ticketsSetup } from '@/shared/lib/instance-customization'
import { getTicketCellText } from '@/shared/lib/ticket-row'
import {
  type InspectorTimelineFilter,
  mergeInspectorTimeline
} from '@/shared/lib/timeline/inspector-timeline'
import type {
  MailDocument,
  PostalAddress,
  SendCommunicationPayload
} from '@/shared/types/activities'
import type { TicketRow } from '@/shared/types/tickets'
import type { OrgUser } from '@/shared/types/users'

import { TicketComposeBlock, TicketSummaryCard } from './ticket-compose-block'
import type { TicketReplyFormat } from './ticket-tenant-reply-draft'

function externalApplication() {
  return readExternalApplication(ticketsSetup())
}

function postalAddress(ticket: TicketRow, fallback: string): PostalAddress | null {
  const street = getTicketCellText(ticket, 'pierre_adresse').trim()
  const blob = fallback.trim()
  let postalCode = getTicketCellText(ticket, 'pierre_code_postal').trim()
  let city = getTicketCellText(ticket, 'pierre_ville').trim()
  const source = street || blob
  if ((!postalCode || !city) && source) {
    const match = source.match(/(\d{5})\s+(.+)$/)
    if (match?.[1] && match[2]) {
      postalCode = postalCode || match[1]
      city = city || match[2].trim()
    }
  }
  const line6 = `${postalCode} ${city}`.replace(/\s+/g, ' ').trim()
  if (!source || !/^\d{5}\s+\S/.test(line6) || line6.length > 38) return null
  const line2 = (blob && blob !== source ? blob : source).slice(0, 38)
  const line4 = street && street !== line2 ? street.slice(0, 38) : undefined
  return { line2, ...(line4 ? { line4 } : {}), line6, country: 'FR' }
}

function encodeBase64(bytes: Uint8Array): string {
  let binary = ''
  for (let index = 0; index < bytes.length; index += 0x8000) {
    binary += String.fromCharCode(...bytes.subarray(index, index + 0x8000))
  }
  return btoa(binary)
}

type TicketReclamationDrawerProps = {
  url: string | undefined
  userLogin: string
  open: boolean
  onOpenChange: (open: boolean) => void
  sheetOpenToken: number
  /**
   * Corps seul — le parent fournit déjà le Drawer / DrawerContent
   * (ex. Inspector frère du centre de notifications).
   */
  embedded?: boolean
  ticket: TicketRow | null
  initialComposeMode: TicketComposeMode
  highlightActivityId?: number
  onPostNote: (content: string) => Promise<number | null>
  onCaseStateChange?: () => void | Promise<void>
}

export function TicketReclamationDrawer({
  url,
  userLogin,
  open,
  onOpenChange,
  sheetOpenToken,
  embedded = false,
  ticket,
  initialComposeMode,
  highlightActivityId,
  onPostNote,
  onCaseStateChange
}: TicketReclamationDrawerProps) {
  const [composeMode, setComposeMode] = useState<TicketComposeMode>(null)
  const [comment, setComment] = useState('')
  const [editingNoteId, setEditingNoteId] = useState<number | null>(null)
  const [deleteActivityId, setDeleteActivityId] = useState<number | null>(null)
  const [draftTags, setDraftTags] = useState<string[]>([])
  const [tagComment, setTagComment] = useState('')
  const [draftBucket, setDraftBucket] = useState<TicketBucketId | null>(null)
  const [bucketComment, setBucketComment] = useState('')
  const [timelineFilter, setTimelineFilter] = useState<InspectorTimelineFilter>({ mode: 'all' })
  const {
    recipientAddress,
    recipientEmail,
    emailBody,
    emailSubject,
    externalBody,
    externalConfirmation,
    externalSubject,
    letterBody,
    letterSubject,
    rcsCompose,
    reset: resetOutbound,
    seedRcsFromTicket,
    setEmailBody,
    setEmailSubject,
    setExternalBody,
    setExternalConfirmation,
    setExternalSubject,
    setLetterBody,
    setLetterSubject,
    setRcsCompose
  } = useTicketOutboundState(ticket)
  const [lastHighlightId, setLastHighlightId] = useState<number | undefined>()
  const [submitting, setSubmitting] = useState(false)
  const submittingRef = useRef(false)

  const ticketId = ticket ? getTicketCellText(ticket, 'id_reclamation') : ''
  const leaseId = ticket ? getTicketCellText(ticket, 'id_bail') : ''
  const clientId = ticket ? getTicketCellText(ticket, 'id_client_declarant') : ''

  const {
    timeline: leaseTimeline,
    loading: leaseTimelineLoading,
    activeLeaseId,
    selectLease,
    refresh: refreshLeaseTimeline
  } = useInspectorTimeline({
    url,
    leaseId: leaseId || undefined,
    clientId: clientId || undefined,
    ticketId: ticketId || undefined,
    enabled: open && ticket != null
  })
  const { rows, agentBusy, initialLoading, refresh } = useNotificationTimeline(
    url,
    open && ticket ? 'reclamations' : undefined,
    ticketId || undefined,
    open && ticket != null,
    refreshLeaseTimeline
  )

  const refreshAll = useCallback(async () => {
    await refresh()
    refreshLeaseTimeline()
  }, [refresh, refreshLeaseTimeline])

  const ticketCaseTimeline = useMemo(() => buildTicketTimeline(rows, ticket), [rows, ticket])
  const mergedTimelineEntries = useMemo(() => {
    const caseActivities = ticketCaseTimeline.filter((item) => item.source === 'activity')
    const fallbackReception =
      ticketCaseTimeline.find((item) => item.source === 'initial-reception') ?? null
    return mergeInspectorTimeline({
      currentRef: ticketId,
      currentModule: 'reclamations',
      caseActivities,
      fallbackActivity: fallbackReception,
      timelineEvents: leaseTimeline?.evenements
    })
  }, [ticketId, leaseTimeline?.evenements, ticketCaseTimeline])

  const hasTimelineHistory = mergedTimelineEntries.length > 0
  const sortedActivities = useMemo(
    () => [...rows].sort((a, b) => b.occurredAt.localeCompare(a.occurredAt)),
    [rows]
  )
  const currentTags = useMemo(() => {
    const hasTagChange = sortedActivities.some(
      (row) => row.type === 'changement' && row.subject === 'etiquettes'
    )
    if (hasTagChange) return canonicalizeTicketTags(deriveCaseTags(sortedActivities))
    const fallback = Array.isArray(ticket?.pierre_tags)
      ? ticket.pierre_tags.filter((tag): tag is string => typeof tag === 'string')
      : []
    return canonicalizeTicketTags(fallback)
  }, [sortedActivities, ticket])
  const currentBucket = useMemo(
    () =>
      resolveTicketBucket(
        deriveCaseBucket(
          sortedActivities,
          resolveTicketBucket(
            typeof ticket?.pierre_bucket === 'string'
              ? ticket.pierre_bucket
              : NON_TRAITEES_TICKET_BUCKET_ID
          ),
          isTicketBucketId
        )
      ),
    [sortedActivities, ticket]
  )
  const currentReferent = useMemo(
    () =>
      deriveCaseAssignment(
        sortedActivities,
        getTicketCellText(ticket ?? {}, 'email_collaborateur_en_charge')
      ),
    [sortedActivities, ticket]
  )
  const openActions = useMemo(() => listOpenActions(rows), [rows])

  const caseActions = useCaseActivityActions({
    url,
    module: 'reclamations',
    ref: ticketId,
    userLogin,
    refresh: refreshAll
  })

  const { downloadDocx } = useWorkflowExport(url)

  const resetCompose = useCallback(() => {
    setComposeMode(null)
    setComment('')
    setEditingNoteId(null)
    setDraftTags([])
    setTagComment('')
    setDraftBucket(null)
    setBucketComment('')
    resetOutbound()
  }, [resetOutbound])

  const composeResetKey = `${ticketId}:${sheetOpenToken}:${initialComposeMode ?? ''}:${highlightActivityId ?? ''}`
  const [seenComposeResetKey, setSeenComposeResetKey] = useState(composeResetKey)
  if (seenComposeResetKey !== composeResetKey) {
    setSeenComposeResetKey(composeResetKey)
    resetCompose()
    setComposeMode(initialComposeMode)
    setLastHighlightId(highlightActivityId)
    setTimelineFilter({ mode: 'all' })
  }

  const {
    leftRef: scrollRef,
    rightRef: historyScrollRef,
    historyScrollElRef,
    scrollComposeIntoView
  } = useInspectorScroll({
    open: open && ticket != null,
    resetKey: ticket != null ? `${ticketId}:${sheetOpenToken}` : null,
    highlightActivityId: lastHighlightId ?? highlightActivityId,
    historyLoading: initialLoading,
    entryCount: mergedTimelineEntries.length
  })

  useEffect(() => {
    if (!open || !ticket || !url || !initialComposeMode) return
    if (initialComposeMode !== 'email' && initialComposeMode !== 'letter') return

    const idSkill = 'replies'
    const channel = initialComposeMode === 'letter' ? 'courrier_simple' : 'email'

    void serverApi
      .getTicketDraft({ url, id_reclamation: ticketId, id_skill: idSkill })
      .then((res) => {
        const raw = res?.data
        const draft = Array.isArray(raw)
          ? raw.find((d) => (d.channel ?? 'email') === channel)
          : raw && (raw.channel ?? 'email') === channel
            ? raw
            : null
        if (!draft) return
        const body = draft.content
        if (initialComposeMode === 'email') setEmailBody(body)
        else setLetterBody(body)
      })
  }, [open, ticket, url, initialComposeMode, ticketId, sheetOpenToken, setEmailBody, setLetterBody])

  const runTicketSubmission = async (task: () => Promise<boolean>): Promise<boolean> => {
    if (submittingRef.current) return false
    submittingRef.current = true
    setSubmitting(true)
    try {
      return await task()
    } catch {
      toast.add({ title: 'Impossible d’enregistrer la modification', type: 'error' })
      return false
    } finally {
      submittingRef.current = false
      setSubmitting(false)
    }
  }

  const postNoteAndRefresh = async (content: string) => {
    return runTicketSubmission(async () => {
      const activityId = await onPostNote(content)
      if (!activityId) return false
      toast.add({
        title: 'Note enregistrée dans l’historique',
        type: 'success'
      })
      await refreshAll()
      resetCompose()
      return true
    })
  }

  const letterKey = useRef({ fingerprint: '', value: '' })
  const sendAndRefresh = async (
    params: { idempotencyKey?: string } & (
      | { channel: 'rcs'; recipient: string; content: RcsContenu }
      | { channel: 'email'; recipient: string; content: { subject?: string; body: string } }
      | {
          channel: 'courrier_simple'
          recipient: PostalAddress
          document: MailDocument
          content: { subject?: string; body: string }
        }
    )
  ) => {
    return runTicketSubmission(async () => {
      if (!url || !serverApi.sendCommunication) {
        toast.add({ title: 'Coordonnée du destinataire indisponible', type: 'error' })
        return false
      }
      if (typeof params.recipient === 'string' && !params.recipient.trim()) {
        toast.add({ title: 'Coordonnée du destinataire indisponible', type: 'error' })
        return false
      }
      const { idempotencyKey, ...body } = params
      const response = await serverApi.sendCommunication({
        url,
        idempotencyKey: idempotencyKey ?? crypto.randomUUID(),
        module: 'reclamations',
        targetRef: ticketId,
        ...body,
        recipient: typeof params.recipient === 'string' ? params.recipient.trim() : params.recipient
      } as SendCommunicationPayload)
      if (!response) {
        toast.add({ title: 'Impossible d’envoyer le message', type: 'error' })
        return false
      }
      if ('error' in response) {
        toast.add({ title: response.error.message, type: 'error' })
        if (response.data) await refreshAll()
        return false
      }
      toast.add({ title: 'Message enregistré dans l’historique', type: 'success' })
      await refreshAll()
      resetCompose()
      return true
    })
  }

  const recordExternalAndRefresh = async (
    applicationName: string,
    recipient: string | undefined,
    subject: string,
    message: string
  ) => {
    return runTicketSubmission(async () => {
      if (!url || !serverApi.recordExternalCommunication) return false
      const response = await serverApi.recordExternalCommunication({
        url,
        idempotencyKey: crypto.randomUUID(),
        direction: 'sortante',
        channel: 'email',
        module: 'reclamations',
        targetRef: ticketId,
        ...(recipient?.trim() ? { recipient: recipient.trim() } : {}),
        content: {
          ...(subject ? { subject } : {}),
          body: message,
          action: applicationName
        }
      })
      if (!response?.data?.id) {
        toast.add({ title: 'Impossible d’enregistrer le message', type: 'error' })
        return false
      }
      toast.add({ title: 'Message enregistré dans l’historique', type: 'success' })
      await refreshAll()
      resetCompose()
      return true
    })
  }

  const handleExternalInjection = async () => {
    const application = externalApplication()
    if (!ticket || composeMode !== 'external' || !application) return
    const message = externalBody.trim()
    const subject = externalSubject.trim()
    const recipient = recipientEmail
    const externalUrl = resolveExternalApplicationTarget(application, ticket)
    if (!externalUrl || !message || !window.api?.openExternalApplication) {
      toast.add({
        title: 'Impossible d’ouvrir',
        type: 'error'
      })
      return
    }

    let opened: boolean
    try {
      opened = await window.api.openExternalApplication({
        transport: application.transport,
        url: externalUrl,
        ...(application.clipboard ? { clipboard: message } : {}),
        ...(application.selector ? { selector: application.selector } : {})
      })
    } catch {
      opened = false
    }
    if (!opened) {
      toast.add({
        title: application.selector ? 'Impossible d’injecter la réponse' : 'Impossible d’ouvrir',
        type: 'error'
      })
      return
    }
    setExternalConfirmation({
      applicationName: application.name,
      subject,
      message,
      ...(recipient.trim() ? { recipient: recipient.trim() } : {})
    })
  }

  const openBucketEditor = useCallback(() => {
    setDraftBucket(currentBucket)
    setBucketComment('')
    setComposeMode('bucket')
    scrollComposeIntoView()
  }, [currentBucket, scrollComposeIntoView])

  const openTagsEditor = useCallback(() => {
    setDraftTags(currentTags)
    setTagComment('')
    setComposeMode('tags')
    scrollComposeIntoView()
  }, [currentTags, scrollComposeIntoView])

  const openReferentEditor = useCallback(() => {
    setTagComment('')
    setComposeMode('assignment')
    scrollComposeIntoView()
  }, [scrollComposeIntoView])

  if (!ticket) return null

  const activeHighlightId = lastHighlightId ?? highlightActivityId
  const historyLoading =
    initialLoading && leaseTimelineLoading && mergedTimelineEntries.length === 0

  const drawerBody = (
    <InspectorSplit
      leftRef={scrollRef}
      rightRef={historyScrollRef}
      left={
        <div className="flex min-h-full flex-col gap-3">
          <TicketSummaryCard
            ticket={ticket}
            tags={currentTags}
            referent={currentReferent.handle}
            bucket={currentBucket}
            leaseClientId={leaseTimeline?.bail?.id_client}
          />
          <OpenActionsCard
            actions={openActions}
            saving={caseActions.submitting === 'action'}
            userLogin={userLogin}
            url={url}
            onComplete={(id) => void caseActions.patchAction(id, { operation: 'completeTask' })}
            onIgnore={(id, motif) =>
              void caseActions.patchAction(id, {
                operation: 'ignoreTask',
                ...(motif.trim() ? { reason: motif.trim() } : {})
              })
            }
            onEdit={(id, values) =>
              void caseActions.patchAction(id, {
                operation: 'updateTask',
                subject: values.action,
                assignees: [values.assignee],
                dueOn: values.dueOn,
                ...(values.note.trim() ? { content: values.note.trim() } : {})
              })
            }
            onDelete={setDeleteActivityId}
          />
          {initialLoading ? (
            <InspectorTimelineSkeleton variant="ticket" pane="present" />
          ) : (
            <TicketComposeBlock
              ticket={ticket}
              composeMode={composeMode}
              hasTimelineHistory={hasTimelineHistory}
              aiBusy={false}
              comment={comment}
              onCommentChange={setComment}
              rcsCompose={rcsCompose}
              onRcsComposeChange={setRcsCompose}
              emailSubject={emailSubject}
              onEmailSubjectChange={setEmailSubject}
              emailBody={emailBody}
              onEmailBodyChange={setEmailBody}
              letterSubject={letterSubject}
              onLetterSubjectChange={setLetterSubject}
              letterBody={letterBody}
              onLetterBodyChange={setLetterBody}
              externalSubject={externalSubject}
              onExternalSubjectChange={setExternalSubject}
              externalBody={externalBody}
              onExternalBodyChange={setExternalBody}
              onStartComment={() => {
                setComment('')
                setEditingNoteId(null)
                setComposeMode('comment')
                scrollComposeIntoView()
              }}
              onStartTodo={() => {
                setComposeMode('todo')
                scrollComposeIntoView()
              }}
              onStartAction={() => {
                setComposeMode('action')
                scrollComposeIntoView()
              }}
              onStartBucket={openBucketEditor}
              onStartTags={openTagsEditor}
              onStartAssignment={openReferentEditor}
              onStartReply={() => {
                if (externalApplication()) {
                  setExternalSubject('')
                  setExternalBody('')
                  setComposeMode('external')
                } else {
                  setEmailSubject('')
                  setEmailBody('')
                  setComposeMode('email')
                }
                scrollComposeIntoView()
              }}
              onReplyFormatChange={(format: TicketReplyFormat) => {
                if (format === 'rcs') seedRcsFromTicket()
                setComposeMode(format)
              }}
              onCancelCompose={resetCompose}
              onSubmitComment={() => {
                if (!comment.trim()) return
                if (editingNoteId != null) {
                  void caseActions.editNote(editingNoteId, comment).then((ok) => {
                    if (ok) resetCompose()
                  })
                } else {
                  void postNoteAndRefresh(comment.trim())
                }
              }}
              onSubmitAction={(draft: ActionDraft) =>
                caseActions.createAction(draft).then((ok) => {
                  if (ok) resetCompose()
                  return ok
                })
              }
              draftBucket={draftBucket}
              currentBucket={currentBucket}
              onDraftBucketChange={setDraftBucket}
              bucketComment={bucketComment}
              onBucketCommentChange={setBucketComment}
              onSubmitBucket={() => {
                if (!draftBucket) return
                void caseActions
                  .saveBucket(draftBucket, currentBucket, bucketComment)
                  .then(async (ok) => {
                    if (!ok) return
                    resetCompose()
                    await onCaseStateChange?.()
                  })
              }}
              draftTags={draftTags}
              currentTags={currentTags}
              onDraftTagsChange={setDraftTags}
              tagComment={tagComment}
              onTagCommentChange={setTagComment}
              onSubmitTags={() => {
                void caseActions
                  .saveTags(draftTags, currentTags, tagComment, ticketTagOptions())
                  .then((ok) => {
                    if (ok) resetCompose()
                  })
              }}
              onAssignReferent={(user: OrgUser) => {
                void caseActions.assignReferent(user, tagComment).then((ok) => {
                  if (ok) resetCompose()
                })
              }}
              onImportEml={(file) => void caseActions.importEml(file)}
              url={url}
              submitting={submitting || caseActions.submitting != null}
              onRcsSend={() => {
                const payload = rcsComposePayload(rcsCompose)
                if (!payload) return
                void sendAndRefresh({
                  channel: 'rcs',
                  recipient: payload.destinataire,
                  content: payload.contenu
                })
              }}
              onEmailSend={() => {
                const trimmed = emailBody.trim()
                if (!trimmed) return
                void sendAndRefresh({
                  channel: 'email',
                  recipient: recipientEmail,
                  content: {
                    ...(emailSubject.trim() ? { subject: emailSubject.trim() } : {}),
                    body: trimmed
                  }
                })
              }}
              onLetterExportWord={() => {
                const trimmed = letterBody.trim()
                if (!trimmed) return
                void downloadDocx(trimmed, 'replies', {
                  subject: letterSubject,
                  adresse: ticket ? getTicketCellText(ticket, 'pierre_adresse') : '',
                  codePostal: ticket ? getTicketCellText(ticket, 'pierre_code_postal') : '',
                  ville: ticket ? getTicketCellText(ticket, 'pierre_ville') : ''
                })
              }}
              onLetterSend={() => {
                const trimmed = letterBody.trim()
                const readFile = serverApi.getSetupFile
                if (!trimmed || !ticket || !url || !readFile) return
                const address = postalAddress(ticket, recipientAddress)
                if (!address) {
                  toast.add({ title: 'Adresse postale incomplète', type: 'error' })
                  return
                }
                void (async () => {
                  const template = await readFile({ url, id: 'tickets/letter.docx' })
                  if (!template) {
                    toast.add({ title: 'Modèle de courrier absent', type: 'error' })
                    return
                  }
                  const bytes = await generateDocxFromTemplate(template, {
                    SUBJECT: letterSubject,
                    BODY: trimmed,
                    ADRESSE: getTicketCellText(ticket, 'pierre_adresse'),
                    CODE_POSTAL: getTicketCellText(ticket, 'pierre_code_postal'),
                    VILLE: getTicketCellText(ticket, 'pierre_ville')
                  })
                  const fingerprint = `${letterSubject}\n${trimmed}\n${address.line6}`
                  if (letterKey.current.fingerprint !== fingerprint) {
                    letterKey.current = { fingerprint, value: crypto.randomUUID() }
                  }
                  const sent = await sendAndRefresh({
                    channel: 'courrier_simple',
                    idempotencyKey: letterKey.current.value,
                    recipient: address,
                    document: {
                      name: `${generateDocxFilename()}.docx`,
                      mediaType:
                        'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
                      contentBase64: encodeBase64(bytes)
                    },
                    content: {
                      ...(letterSubject.trim() ? { subject: letterSubject.trim() } : {}),
                      body: trimmed
                    }
                  })
                  if (sent) letterKey.current = { fingerprint: '', value: '' }
                })()
              }}
              onExternalInject={() => void handleExternalInjection()}
            />
          )}
        </div>
      }
      rightHeader={
        <InspectorTimelineFilterBar
          entries={mergedTimelineEntries}
          filter={timelineFilter}
          onFilterChange={setTimelineFilter}
          caseLabel="Cette réclamation"
          activeLeaseId={activeLeaseId}
          relatedLeases={leaseTimeline?.autres_baux}
          onSelectLease={selectLease}
        />
      }
      right={
        historyLoading ? (
          <InspectorTimelineSkeleton variant="ticket" pane="history" />
        ) : (
          <InspectorTimelineList
            key={`${ticketId}:${activeLeaseId ?? ''}`}
            entries={mergedTimelineEntries}
            filter={timelineFilter}
            scrollRootRef={historyScrollElRef}
            highlightActivityId={activeHighlightId}
            agentBusy={agentBusy}
            alerts={leaseTimeline?.alertes}
            renderEntry={(entry, index, meta) => (
              <InspectorTimelineEntryItem
                key={entry.id}
                entry={entry}
                index={index}
                userLogin={userLogin}
                highlightActivityId={activeHighlightId}
                showDay={meta?.showDay}
                newDay={meta?.newDay}
                weldedInbound={meta?.weldedInbound}
                workOrderMeta={meta?.workOrderMeta}
                onBoost={(id, emoji) => caseActions.boostActivity(id, emoji)}
                onReply={(row) => {
                  setComment(replyAuthorMentionSeed(row.author, userLogin))
                  setComposeMode('comment')
                  scrollComposeIntoView()
                }}
                onEditNote={(row) => {
                  setEditingNoteId(row.id)
                  setComment(row.content ?? '')
                  setComposeMode('comment')
                  scrollComposeIntoView()
                }}
                onDeleteActivity={setDeleteActivityId}
                onReportAiNote={(id, reason) => caseActions.reportAiNote(id, reason)}
                onReopenAction={(id, assignee, dueOn) =>
                  void caseActions.patchAction(id, {
                    operation: 'reopenTask',
                    assignees: [assignee],
                    dueOn: dueOn
                  })
                }
              />
            )}
          />
        )
      }
    />
  )

  return (
    <InspectorDrawerShell
      title={ticketId}
      open={open}
      embedded={embedded}
      onOpenChange={onOpenChange}
      body={drawerBody}
      dialogs={
        <>
          <ConfirmDialog
            open={externalConfirmation != null}
            title="Avez-vous envoyé cette réponse ?"
            description={
              externalConfirmation?.subject
                ? `Objet : ${externalConfirmation.subject}`
                : 'Confirmez l’envoi pour l’enregistrer dans l’historique du dossier.'
            }
            confirmLabel="Oui, enregistrer"
            cancelLabel="Non"
            onCancel={() => setExternalConfirmation(null)}
            onConfirm={() => {
              if (!externalConfirmation) return
              const { applicationName, subject, message, recipient } = externalConfirmation
              void recordExternalAndRefresh(applicationName, recipient, subject, message)
            }}
          />
          <InspectorDeleteActivityDialog
            open={deleteActivityId != null}
            onCancel={() => setDeleteActivityId(null)}
            onConfirm={() => {
              if (deleteActivityId == null) return
              void caseActions.deleteActivity(deleteActivityId).then((ok) => {
                if (ok) setDeleteActivityId(null)
              })
            }}
          />
        </>
      }
    />
  )
}
