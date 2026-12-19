import { firstListLine } from '@pierre/shared/core-data'
import {
  type InsuranceCaseDetail,
  type InsuranceCaseRow,
  isInsuranceRenewedStatus
} from '@pierre/shared/insurance'
import { type InsuranceMessage, moduleMessageKey } from '@pierre/shared/module-messages'
import {
  Check,
  CheckCircle2,
  ListTodo,
  type LucideIcon,
  MessageSquare,
  PauseCircle,
  PlayCircle,
  RotateCcw,
  Send,
  ShieldCheck,
  Tag,
  Upload,
  UserPlus,
  XCircle
} from 'lucide-react'
import { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react'

import { useResolvedUiSettings } from '@/contexts/ui-settings-context'
import { useNotificationTimeline } from '@/features/activity/hooks/use-notification-timeline'
import { serverApi } from '@/shared/api'
import { ActionPicker } from '@/shared/components/inspector/action-picker'
import { CaseTagsForm } from '@/shared/components/inspector/case-tags-form'
import { CollaboratorChip } from '@/shared/components/inspector/collaborator-chip'
import { CopyableId } from '@/shared/components/inspector/copy-id-button'
import { EmlFileInput } from '@/shared/components/inspector/eml-file-input'
import { InspectorComposeField } from '@/shared/components/inspector/inspector-compose-field'
import {
  InspectorComposeFooter,
  InspectorComposeShell
} from '@/shared/components/inspector/inspector-compose-shell'
import { InspectorDrawerShell } from '@/shared/components/inspector/inspector-drawer-shell'
import { InspectorNoteForm } from '@/shared/components/inspector/inspector-note-form'
import {
  InspectorSnapshotCard,
  InspectorSnapshotFact,
  InspectorSnapshotPills
} from '@/shared/components/inspector/inspector-snapshot-card'
import { InspectorSplit } from '@/shared/components/inspector/inspector-split'
import {
  InspectorDeleteActivityDialog,
  InspectorTimelineEntryItem,
  InspectorTimelineFilterBar,
  InspectorTimelineList
} from '@/shared/components/inspector/inspector-timeline-pane'
import { InspectorTimelineSkeleton } from '@/shared/components/inspector/inspector-timeline-skeleton'
import { MentionTextarea } from '@/shared/components/inspector/mention-textarea'
import { OpenActionsCard } from '@/shared/components/inspector/open-actions-card'
import { ReferentAssignmentForm } from '@/shared/components/inspector/referent-assignment-form'
import {
  formatSignedDaysParts,
  SignedMetricPill
} from '@/shared/components/table/signed-metric-pill'
import {
  TimelineActionMenuRow,
  TimelineActionRow
} from '@/shared/components/timeline/timeline-action-row'
import { Badge } from '@/shared/components/ui/badge'
import { Button } from '@/shared/components/ui/button'
import { Checkbox } from '@/shared/components/ui/checkbox'
import { DatePicker, toLocalIsoDate } from '@/shared/components/ui/date-picker'
import {
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator
} from '@/shared/components/ui/dropdown-menu'
import { Input } from '@/shared/components/ui/input'
import { Tabs, TabsList, TabsTrigger } from '@/shared/components/ui/tabs'
import { Textarea } from '@/shared/components/ui/textarea'
import { toast } from '@/shared/components/ui/toast'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/shared/components/ui/tooltip'
import { useCaseActivityActions } from '@/shared/hooks/use-case-activity-actions'
import { useInspectorComposeFocus } from '@/shared/hooks/use-inspector-compose-focus'
import { useInspectorScroll } from '@/shared/hooks/use-inspector-scroll'
import { useInspectorTimeline } from '@/shared/hooks/use-inspector-timeline'
import { listOpenActions } from '@/shared/lib/activities/action-activity'
import { replyAuthorMentionSeed } from '@/shared/lib/activities/mentions'
import { insuranceSetup } from '@/shared/lib/instance-customization'
import {
  type InspectorTimelineFilter,
  mergeInspectorTimeline
} from '@/shared/lib/timeline/inspector-timeline'
import { resolveInsuranceSettings } from '@/shared/lib/ui-settings/schema'
import type { Activity } from '@/shared/types/activities'
import type { OrgUser } from '@/shared/types/users'

import {
  formatInsuranceDate,
  InsuranceStatusPill,
  InsuranceWorkflowFlow
} from './insurance-columns'
import { InsuranceContactDraft, type InsuranceContactSendRequest } from './insurance-contact-draft'
import { InsuranceDocumentViewer } from './insurance-document-viewer'

type InsuranceComposeMode =
  | 'validate'
  | 'reject'
  | 'contact'
  | 'note'
  | 'edit_note'
  | 'todo'
  | 'action'
  | 'pause'
  | 'tags'
  | 'assignment'
  | null

type RightTab = 'history' | 'document'

function defaultMotifFor(detail: InsuranceCaseDetail): string {
  const fromTechnique = detail.attestation?.technique?.motif?.trim()
  if (fromTechnique) return fromTechnique
  const failed = (detail.attestation?.details.controles ?? [])
    .filter((ctrl) => ctrl.statut === 'fail' || ctrl.statut === 'warn')
    .map((ctrl) => ctrl.libelle)
  return failed.join(' ; ')
}

function rowToFallbackDetail(row: InsuranceCaseRow): InsuranceCaseDetail {
  return {
    ...row,
    en_pause: row.workflow.en_pause,
    emails_titulaires: null,
    telephones_titulaires: null,
    piece_id: null,
    attestation: null
  }
}

function composeMeta(
  mode: Exclude<InsuranceComposeMode, null>,
  opts: { isPaused: boolean; hasReferent: boolean }
): { icon: LucideIcon; title: string } {
  if (mode === 'validate') return { icon: CheckCircle2, title: 'Valider l’attestation' }
  if (mode === 'reject') return { icon: XCircle, title: 'Rejeter et relancer' }
  if (mode === 'contact') return { icon: Send, title: 'Contacter le locataire' }
  if (mode === 'note') return { icon: MessageSquare, title: 'Ajouter une note' }
  if (mode === 'edit_note') return { icon: MessageSquare, title: 'Modifier la note' }
  if (mode === 'todo') return { icon: ListTodo, title: 'Créer une tâche' }
  if (mode === 'action') return { icon: Check, title: 'Consigner une action réalisée' }
  if (mode === 'pause') {
    return opts.isPaused
      ? { icon: PlayCircle, title: 'Reprendre les relances' }
      : { icon: PauseCircle, title: 'Mettre en pause les relances' }
  }
  if (mode === 'tags') return { icon: Tag, title: 'Changer les tags' }
  return {
    icon: UserPlus,
    title: opts.hasReferent ? 'Réaffecter à un référent' : 'Affecter à un référent'
  }
}

function isEditableKeyboardTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false
  const tag = target.tagName
  if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return true
  if (target.isContentEditable) return true
  return target.closest('[contenteditable="true"]') !== null
}

type InsuranceCaseDrawerProps = {
  url: string | undefined
  userLogin: string
  open: boolean
  onOpenChange: (open: boolean) => void
  sheetOpenToken: number
  embedded?: boolean
  caseRow: InsuranceCaseRow | null
  initialDetail?: InsuranceCaseDetail | null
  highlightActivityId?: number
  onMutated?: () => void
  onAdvanceAfterDecision?: (decidedBailId: string) => void
  onNavigateCase?: (direction: 'next' | 'prev') => void
}

export function InsuranceCaseDrawer({
  url,
  userLogin,
  open,
  onOpenChange,
  sheetOpenToken,
  embedded = false,
  caseRow,
  initialDetail = null,
  highlightActivityId,
  onMutated,
  onAdvanceAfterDecision,
  onNavigateCase
}: InsuranceCaseDrawerProps) {
  const { config, messages } = insuranceSetup()
  const uiSettings = resolveInsuranceSettings(useResolvedUiSettings().insurance)
  const activeBailId = initialDetail?.id_bail ?? caseRow?.id_bail ?? null
  const [fetchedDetail, setFetchedDetail] = useState<InsuranceCaseDetail | null>(initialDetail)
  const [composeMode, setComposeMode] = useState<InsuranceComposeMode>(null)
  const [selectedTemplate, setSelectedTemplate] = useState<InsuranceMessage | null>(null)
  const [draftComment, setDraftComment] = useState('')
  const [draftTags, setDraftTags] = useState<string[]>([])
  const [editingNoteId, setEditingNoteId] = useState<number | null>(null)
  const [deleteTarget, setDeleteTarget] = useState<number | null>(null)
  const [deleting, setDeleting] = useState(false)
  const [customSubmitting, setCustomSubmitting] = useState(false)
  const [timelineFilter, setTimelineFilter] = useState<InspectorTimelineFilter>({ mode: 'all' })
  const [selectedLeaseId, setSelectedLeaseId] = useState<string | null>(null)
  const [rightTabOverride, setRightTabOverride] = useState<{
    bailId: string
    tab: RightTab
  } | null>(null)
  const [selectedPieceOverride, setSelectedPieceOverride] = useState<{
    bailId: string
    pieceId: string
  } | null>(null)
  const [pageCount, setPageCount] = useState(0)
  const [todayIso] = useState(() => toLocalIsoDate(new Date()))

  // Validate / reject form states
  const [valAssureur, setValAssureur] = useState('')
  const [valDebut, setValDebut] = useState('')
  const [valFin, setValFin] = useState('')
  const [valNotify, setValNotify] = useState(config.decisions.on_validate.message_action !== null)
  const [rejectMotif, setRejectMotif] = useState('')
  const [rejectNotify, setRejectNotify] = useState(
    config.decisions.on_reject.message_action !== null
  )

  const emlInputRef = useRef<HTMLInputElement | null>(null)
  const seenBailRef = useRef<string | null>(activeBailId)
  const validateAssureurId = useId()
  const validateDebutId = useId()
  const validateFinId = useId()
  const validateNotifyId = useId()
  const rejectMotifId = useId()
  const rejectNotifyId = useId()
  const pauseNoteId = useId()

  const detail: InsuranceCaseDetail | null = useMemo(() => {
    if (fetchedDetail && fetchedDetail.id_bail === activeBailId) return fetchedDetail
    if (initialDetail && initialDetail.id_bail === activeBailId) return initialDetail
    if (caseRow) return rowToFallbackDetail(caseRow)
    return null
  }, [activeBailId, caseRow, fetchedDetail, initialDetail])

  const loadDetail = useCallback(async () => {
    if (!url || !activeBailId || !serverApi.getInsuranceCase) return
    const response = await serverApi.getInsuranceCase({ url, id_bail: activeBailId })
    if (response?.data) setFetchedDetail(response.data)
  }, [activeBailId, url])

  useEffect(() => {
    if (!open || !url || !activeBailId || !serverApi.getInsuranceCase) return
    let cancelled = false
    void serverApi.getInsuranceCase({ url, id_bail: activeBailId }).then((response) => {
      if (!cancelled && response?.data) setFetchedDetail(response.data)
    })
    return () => {
      cancelled = true
    }
  }, [activeBailId, open, sheetOpenToken, url])

  useEffect(() => {
    if (seenBailRef.current === activeBailId) return
    seenBailRef.current = activeBailId
    setComposeMode(null)
    setSelectedTemplate(null)
    setDraftComment('')
    setEditingNoteId(null)
    setTimelineFilter({ mode: 'all' })
    setSelectedLeaseId(null)
    setPageCount(0)
  }, [activeBailId])

  // Keyboard navigation J / K
  useEffect(() => {
    if (!open || embedded || !onNavigateCase) return
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.metaKey || event.ctrlKey || event.altKey) return
      if (isEditableKeyboardTarget(event.target)) return
      if (event.key === 'j' || event.key === 'J') {
        event.preventDefault()
        onNavigateCase('next')
      } else if (event.key === 'k' || event.key === 'K') {
        event.preventDefault()
        onNavigateCase('prev')
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [embedded, onNavigateCase, open])

  const effectiveLeaseId = selectedLeaseId ?? activeBailId ?? undefined

  const { timeline: leaseTimeline, refresh: refreshLeaseTimeline } = useInspectorTimeline({
    url,
    leaseId: effectiveLeaseId,
    enabled: open && Boolean(effectiveLeaseId)
  })

  const {
    rows,
    agentBusy,
    initialLoading,
    refresh: refreshActivities
  } = useNotificationTimeline(
    url,
    'assurances',
    activeBailId ?? undefined,
    open && Boolean(activeBailId),
    refreshLeaseTimeline
  )

  const refreshAll = useCallback(async () => {
    await Promise.all([refreshActivities(), loadDetail()])
    refreshLeaseTimeline()
    onMutated?.()
  }, [loadDetail, onMutated, refreshActivities, refreshLeaseTimeline])

  const caseActions = useCaseActivityActions({
    url,
    module: 'assurances',
    ref: activeBailId ?? '',
    userLogin,
    refresh: refreshAll
  })

  const openActions = useMemo(() => listOpenActions(rows), [rows])

  const mergedTimelineEntries = useMemo(() => {
    const caseActivities = rows.map((row) => ({
      id: `activity:${row.id}`,
      date: row.occurredAt,
      row
    }))
    return mergeInspectorTimeline({
      currentRef: activeBailId ?? '',
      currentModule: 'assurances',
      caseActivities,
      timelineEvents: leaseTimeline?.evenements
    })
  }, [activeBailId, leaseTimeline?.evenements, rows])

  const rightTab: RightTab =
    rightTabOverride && rightTabOverride.bailId === activeBailId ? rightTabOverride.tab : 'history'

  const activePieceId =
    selectedPieceOverride && selectedPieceOverride.bailId === activeBailId
      ? selectedPieceOverride.pieceId
      : (detail?.piece_id ?? null)

  const { leftRef, rightRef, historyScrollElRef, scrollComposeIntoView } = useInspectorScroll({
    open: open && detail != null,
    resetKey: detail != null ? `${detail.id_bail}:${sheetOpenToken}` : null,
    highlightActivityId,
    historyLoading: initialLoading,
    entryCount: mergedTimelineEntries.length
  })

  const draftRef = useInspectorComposeFocus(composeMode != null)

  const resetCompose = useCallback(() => {
    setComposeMode(null)
    setSelectedTemplate(null)
    setDraftComment('')
    setEditingNoteId(null)
  }, [])

  const startCompose = useCallback(
    (mode: Exclude<InsuranceComposeMode, null>) => {
      if (!detail) return
      if (mode === 'validate') {
        setValAssureur(detail.attestation?.details.assureur ?? detail.assureur ?? '')
        setValDebut(detail.attestation?.details.couverture_debut_le ?? todayIso)
        setValFin(detail.attestation?.details.couverture_fin_le ?? detail.couverture_fin_le ?? '')
        setValNotify(config.decisions.on_validate.message_action !== null)
      } else if (mode === 'reject') {
        setRejectMotif(defaultMotifFor(detail))
        setRejectNotify(config.decisions.on_reject.message_action !== null)
      } else if (mode === 'tags') {
        setDraftTags([...detail.etiquettes])
      } else if (mode === 'pause' || mode === 'note') {
        setDraftComment('')
      }
      setComposeMode(mode)
      scrollComposeIntoView()
    },
    [config.decisions, detail, scrollComposeIntoView, todayIso]
  )

  const handleOpenDocument = useCallback(
    (pieceId: string) => {
      if (!activeBailId) return
      setSelectedPieceOverride({ bailId: activeBailId, pieceId })
      setRightTabOverride({ bailId: activeBailId, tab: 'document' })
    },
    [activeBailId]
  )

  const handleDecision = useCallback(
    async (
      decision: 'valide' | 'rejete' | 'rouvert',
      payload: {
        assureur?: string | null
        couverture_debut_le?: string | null
        couverture_fin_le?: string | null
        motif?: string | null
        notifyTenant?: boolean
      } = {}
    ) => {
      if (!url || !detail || !serverApi.postInsuranceDecision) return
      const wasPending = detail.statut === 'a_valider'
      setCustomSubmitting(true)
      try {
        const res = await serverApi.postInsuranceDecision({
          url,
          id_bail: detail.id_bail,
          body: {
            decision,
            ...payload
          }
        })
        if (!res?.data) {
          toast.add({
            title: res?.error?.message ?? 'Impossible d’enregistrer la décision',
            type: 'error'
          })
          return
        }
        setFetchedDetail(res.data)
        toast.add({
          title:
            decision === 'valide'
              ? 'Attestation validée'
              : decision === 'rejete'
                ? 'Attestation rejetée'
                : 'Arbitrage rouvert',
          type: 'success'
        })
        resetCompose()
        await refreshAll()
        if (wasPending && (decision === 'valide' || decision === 'rejete')) {
          onAdvanceAfterDecision?.(detail.id_bail)
        }
      } finally {
        setCustomSubmitting(false)
      }
    },
    [detail, onAdvanceAfterDecision, refreshAll, resetCompose, url]
  )

  const handleSendContact = useCallback(
    async (request: InsuranceContactSendRequest) => {
      if (!url || !detail || !serverApi.postInsuranceContact) return
      setCustomSubmitting(true)
      try {
        const res = await serverApi.postInsuranceContact({
          url,
          id_bail: detail.id_bail,
          body: request
        })
        if (!res?.data) {
          toast.add({
            title: res?.error?.message ?? 'Impossible d’enregistrer le contact',
            type: 'error'
          })
          return
        }
        setFetchedDetail(res.data.caseDetail)
        toast.add({ title: 'Message enregistré dans la chronologie (mode démo)', type: 'success' })
        resetCompose()
        await refreshAll()
      } finally {
        setCustomSubmitting(false)
      }
    },
    [detail, refreshAll, resetCompose, url]
  )

  const handleTogglePause = useCallback(async () => {
    if (!url || !detail) return
    setCustomSubmitting(true)
    try {
      const nextValue = detail.en_pause ? 'non' : 'oui'
      const res = await serverApi.createActivity({
        url,
        module: 'assurances',
        targetRef: detail.id_bail,
        type: 'changement',
        field: 'pause',
        after: nextValue,
        content: draftComment.trim() || null
      })
      if (!res?.data) {
        toast.add({ title: 'Impossible de mettre à jour la pause', type: 'error' })
        return
      }
      toast.add({
        title: nextValue === 'oui' ? 'Relances mises en pause' : 'Relances reprises',
        type: 'success'
      })
      resetCompose()
      await refreshAll()
    } finally {
      setCustomSubmitting(false)
    }
  }, [detail, draftComment, refreshAll, resetCompose, url])

  const handleSubmitTags = useCallback(async () => {
    if (!detail) return
    const ok = await caseActions.saveTags(draftTags, detail.etiquettes, draftComment, config.tags)
    if (ok) resetCompose()
  }, [caseActions, config.tags, detail, draftComment, draftTags, resetCompose])

  const handleAssignReferent = useCallback(
    async (user: OrgUser) => {
      const ok = await caseActions.assignReferent(user, draftComment)
      if (ok) resetCompose()
    },
    [caseActions, draftComment, resetCompose]
  )

  const handleSubmitNote = useCallback(
    async (explicitComment?: string) => {
      const text = (explicitComment ?? draftComment).trim()
      if (!text || !detail || !url) return
      if (composeMode === 'edit_note' && editingNoteId != null) {
        const ok = await caseActions.editNote(editingNoteId, text)
        if (ok) resetCompose()
        return
      }
      setCustomSubmitting(true)
      try {
        const res = await serverApi.createActivity?.({
          url,
          module: 'assurances',
          targetRef: detail.id_bail,
          type: 'note',
          content: text
        })
        if (!res?.data?.id) {
          toast.add({ title: 'Impossible d’enregistrer la note', type: 'error' })
          return
        }
        toast.add({ title: 'Note enregistrée', type: 'success' })
        resetCompose()
        await refreshAll()
      } finally {
        setCustomSubmitting(false)
      }
    },
    [caseActions, composeMode, detail, draftComment, editingNoteId, refreshAll, resetCompose, url]
  )

  const handleDeleteActivity = useCallback(async () => {
    if (deleteTarget == null) return
    setDeleting(true)
    try {
      await caseActions.deleteActivity(deleteTarget)
    } finally {
      setDeleting(false)
      setDeleteTarget(null)
    }
  }, [caseActions, deleteTarget])

  const contactMenuItems = useMemo(() => {
    if (messages.length === 0) return undefined
    const groups: Array<{ group: string; items: InsuranceMessage[] }> = []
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
              {entry.items.map((msg) => (
                <DropdownMenuItem
                  key={moduleMessageKey(msg)}
                  onClick={() => {
                    setSelectedTemplate(msg)
                    setComposeMode('contact')
                    scrollComposeIntoView()
                  }}
                >
                  {msg.label}
                </DropdownMenuItem>
              ))}
            </DropdownMenuGroup>
          </div>
        ))}
      </>
    )
  }, [messages, scrollComposeIntoView])

  const submitting = caseActions.submitting != null || customSubmitting

  if (!detail) {
    return (
      <InspectorDrawerShell
        title="Dossier assurance"
        open={open}
        embedded={embedded}
        onOpenChange={onOpenChange}
        body={
          <InspectorSplit
            left={<InspectorTimelineSkeleton variant="ticket" pane="present" />}
            right={<InspectorTimelineSkeleton variant="ticket" pane="history" />}
          />
        }
      />
    )
  }

  const titulaire = firstListLine(detail.noms_titulaires)
  const fullAddress = [detail.adresse_voie, detail.nom_commune].filter(Boolean).join(', ')
  const primaryReferent = detail.referents[0] ?? null
  const activeMeta = composeMode
    ? composeMeta(composeMode, {
        isPaused: detail.en_pause,
        hasReferent: primaryReferent !== null
      })
    : null
  const tagsChanged =
    draftTags.join('\0') !== detail.etiquettes.join('\0') || draftComment.trim().length > 0

  const leftPane = (
    <div className="flex flex-col gap-3">
      <InspectorSnapshotCard icon={ShieldCheck} title={detail.id_bail} copyValue={detail.id_bail}>
        {detail.jours_expiration !== null ? (
          <InspectorSnapshotFact label="exp/j">
            <SignedMetricPill
              value={detail.jours_expiration}
              parts={formatSignedDaysParts(detail.jours_expiration)}
              thresholds={uiSettings.expiryThresholds}
            />
          </InspectorSnapshotFact>
        ) : null}

        {titulaire ? (
          <InspectorSnapshotFact label="Titulaire">
            <span className="text-foreground truncate" title={detail.noms_titulaires ?? titulaire}>
              {titulaire}
            </span>
          </InspectorSnapshotFact>
        ) : null}

        {detail.id_lot_principal ? (
          <InspectorSnapshotFact label="Lot">
            <CopyableId value={detail.id_lot_principal} />
          </InspectorSnapshotFact>
        ) : null}

        {fullAddress ? (
          <InspectorSnapshotFact label="Adresse">
            <span className="text-foreground truncate" title={fullAddress}>
              {fullAddress}
            </span>
          </InspectorSnapshotFact>
        ) : null}

        <InspectorSnapshotFact label="Échéance">
          <span className="text-foreground truncate tabular-nums">
            {formatInsuranceDate(detail.echeance_assurance_habitation_le)}
          </span>
        </InspectorSnapshotFact>

        {detail.workflow.derniere || detail.workflow.prochaine || detail.workflow.en_pause ? (
          <InspectorSnapshotFact label="Workflow">
            <InsuranceWorkflowFlow
              workflow={detail.workflow}
              statut={detail.statut}
              timelineDateFormat={uiSettings.timelineDateFormat}
            />
          </InspectorSnapshotFact>
        ) : null}

        {primaryReferent ? (
          <InspectorSnapshotFact label="Référent">
            <CollaboratorChip identity={primaryReferent} compact />
          </InspectorSnapshotFact>
        ) : null}

        <InspectorSnapshotPills title="Classement">
          <InsuranceStatusPill status={detail.statut} />
          {detail.etiquettes.map((tag) => (
            <Tooltip key={tag}>
              <TooltipTrigger
                render={
                  <span className="inline-flex max-w-full min-w-0">
                    <Badge variant="secondary" className="max-w-full">
                      <Tag data-icon="inline-start" aria-hidden />
                      <span className="truncate">{tag}</span>
                    </Badge>
                  </span>
                }
              />
              <TooltipContent>{`Tag : ${tag}`}</TooltipContent>
            </Tooltip>
          ))}
        </InspectorSnapshotPills>
      </InspectorSnapshotCard>

      <OpenActionsCard
        actions={openActions}
        formatDate={(val) => formatInsuranceDate(val)}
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

      <div className="w-full">
        {composeMode && activeMeta ? (
          <div ref={draftRef} data-inspector-compose-presence="">
            <InspectorComposeShell
              icon={activeMeta.icon}
              title={activeMeta.title}
              pending={submitting}
            >
              {composeMode === 'validate' ? (
                <>
                  <InspectorComposeField htmlFor={validateAssureurId} label="Assureur">
                    <Input
                      id={validateAssureurId}
                      value={valAssureur}
                      disabled={submitting}
                      placeholder="Ex. MAIF, Allianz…"
                      onChange={(event) => setValAssureur(event.target.value)}
                    />
                  </InspectorComposeField>
                  <InspectorComposeField htmlFor={validateDebutId} label="Début de couverture">
                    <DatePicker
                      id={validateDebutId}
                      size="sm"
                      value={valDebut}
                      disabled={submitting}
                      onChange={setValDebut}
                    />
                  </InspectorComposeField>
                  <InspectorComposeField htmlFor={validateFinId} label="Fin de couverture">
                    <DatePicker
                      id={validateFinId}
                      size="sm"
                      value={valFin}
                      disabled={submitting}
                      onChange={setValFin}
                    />
                  </InspectorComposeField>
                  <label
                    htmlFor={validateNotifyId}
                    className="flex cursor-pointer items-center gap-2 text-xs leading-4"
                  >
                    <Checkbox
                      id={validateNotifyId}
                      checked={valNotify}
                      disabled={submitting}
                      onCheckedChange={(next) => setValNotify(next === true)}
                    />
                    <span>
                      Notifier le locataire
                      {config.decisions.on_validate.message_action
                        ? ` (${config.decisions.on_validate.message_action})`
                        : ''}
                    </span>
                  </label>
                  {config.decisions.on_validate.create_task ? (
                    <p className="text-muted-foreground m-0 text-xs leading-4">
                      Tâche créée : {config.decisions.on_validate.create_task}
                    </p>
                  ) : null}
                  <InspectorComposeFooter onCancel={resetCompose} pending={submitting}>
                    <Button
                      type="button"
                      size="sm"
                      disabled={submitting}
                      onClick={() =>
                        void handleDecision('valide', {
                          assureur: valAssureur.trim() || null,
                          couverture_debut_le: valDebut || null,
                          couverture_fin_le: valFin || null,
                          notifyTenant: valNotify
                        })
                      }
                    >
                      Valider
                    </Button>
                  </InspectorComposeFooter>
                </>
              ) : composeMode === 'reject' ? (
                <>
                  <InspectorComposeField htmlFor={rejectMotifId} label="Motif du rejet">
                    <Textarea
                      id={rejectMotifId}
                      value={rejectMotif}
                      disabled={submitting}
                      rows={4}
                      placeholder="Indiquer le motif communiqué au locataire…"
                      onChange={(event) => setRejectMotif(event.target.value)}
                    />
                  </InspectorComposeField>
                  <label
                    htmlFor={rejectNotifyId}
                    className="flex cursor-pointer items-center gap-2 text-xs leading-4"
                  >
                    <Checkbox
                      id={rejectNotifyId}
                      checked={rejectNotify}
                      disabled={submitting}
                      onCheckedChange={(next) => setRejectNotify(next === true)}
                    />
                    <span>
                      Notifier le locataire et relancer
                      {config.decisions.on_reject.message_action
                        ? ` (${config.decisions.on_reject.message_action})`
                        : ''}
                    </span>
                  </label>
                  {config.decisions.on_reject.resume_workflow && detail.en_pause ? (
                    <p className="text-muted-foreground m-0 text-xs leading-4">
                      Le workflow automatique reprendra après le rejet.
                    </p>
                  ) : null}
                  {config.decisions.on_reject.create_task ? (
                    <p className="text-muted-foreground m-0 text-xs leading-4">
                      Tâche créée : {config.decisions.on_reject.create_task}
                    </p>
                  ) : null}
                  <InspectorComposeFooter onCancel={resetCompose} pending={submitting}>
                    <Button
                      type="button"
                      size="sm"
                      disabled={submitting || !rejectMotif.trim()}
                      onClick={() =>
                        void handleDecision('rejete', {
                          motif: rejectMotif.trim(),
                          notifyTenant: rejectNotify
                        })
                      }
                    >
                      Rejeter
                    </Button>
                  </InspectorComposeFooter>
                </>
              ) : composeMode === 'contact' && selectedTemplate ? (
                <InsuranceContactDraft
                  key={moduleMessageKey(selectedTemplate)}
                  template={selectedTemplate}
                  caseDetail={detail}
                  sending={submitting}
                  onCancel={resetCompose}
                  onSend={(req) => void handleSendContact(req)}
                />
              ) : composeMode === 'note' || composeMode === 'edit_note' ? (
                <InspectorNoteForm
                  value={draftComment}
                  onChange={setDraftComment}
                  saving={submitting}
                  saveLabel={composeMode === 'edit_note' ? 'Enregistrer' : 'Ajouter'}
                  onCancel={resetCompose}
                  onSave={(text) => void handleSubmitNote(text)}
                />
              ) : composeMode === 'todo' || composeMode === 'action' ? (
                <ActionPicker
                  intent={composeMode === 'todo' ? 'todo' : 'done'}
                  actionLabels={[...config.actions.dossier]}
                  url={url}
                  defaultAssignee={userLogin}
                  todayIso={todayIso}
                  saving={submitting}
                  onCancel={resetCompose}
                  onSave={async (draft) => {
                    const ok = await caseActions.createAction(draft)
                    if (ok) resetCompose()
                    return ok
                  }}
                />
              ) : composeMode === 'pause' ? (
                <>
                  <InspectorComposeField htmlFor={pauseNoteId} label="Commentaire (facultatif)">
                    <MentionTextarea
                      id={pauseNoteId}
                      value={draftComment}
                      onChange={setDraftComment}
                      disabled={submitting}
                      placeholder="Motif de la mise en pause ou de la reprise…"
                      rows={3}
                    />
                  </InspectorComposeField>
                  <InspectorComposeFooter onCancel={resetCompose} pending={submitting}>
                    <Button
                      type="button"
                      size="sm"
                      disabled={submitting}
                      onClick={() => void handleTogglePause()}
                    >
                      {detail.en_pause ? 'Reprendre' : 'Mettre en pause'}
                    </Button>
                  </InspectorComposeFooter>
                </>
              ) : composeMode === 'tags' ? (
                <CaseTagsForm
                  tags={draftTags}
                  options={config.tags}
                  onTagsChange={setDraftTags}
                  comment={draftComment}
                  onCommentChange={setDraftComment}
                  canSave={tagsChanged}
                  saving={submitting}
                  onCancel={resetCompose}
                  onSave={() => void handleSubmitTags()}
                />
              ) : composeMode === 'assignment' ? (
                <ReferentAssignmentForm
                  url={url}
                  comment={draftComment}
                  onCommentChange={setDraftComment}
                  saving={submitting}
                  onCancel={resetCompose}
                  onSave={(user) => void handleAssignReferent(user)}
                />
              ) : null}
            </InspectorComposeShell>
          </div>
        ) : (
          <ul className="flex w-full flex-col gap-1">
            {detail.statut === 'a_valider' ? (
              <>
                <TimelineActionRow
                  icon={CheckCircle2}
                  label="Valider l’attestation"
                  emphasis="primary"
                  onClick={() => startCompose('validate')}
                />
                <TimelineActionRow
                  icon={XCircle}
                  label="Rejeter et relancer"
                  onClick={() => startCompose('reject')}
                />
              </>
            ) : null}
            {isInsuranceRenewedStatus(detail.statut) ? (
              <TimelineActionRow
                icon={RotateCcw}
                label="Rouvrir l’arbitrage"
                onClick={() => void handleDecision('rouvert')}
              />
            ) : null}
            {contactMenuItems ? (
              <TimelineActionMenuRow icon={Send} label="Contacter le locataire">
                {contactMenuItems}
              </TimelineActionMenuRow>
            ) : null}
            <TimelineActionRow
              icon={MessageSquare}
              label="Ajouter une note"
              onClick={() => startCompose('note')}
            />
            <TimelineActionRow
              icon={ListTodo}
              label="Créer une tâche"
              onClick={() => startCompose('todo')}
            />
            <TimelineActionRow
              icon={Check}
              label="Consigner une action réalisée"
              onClick={() => startCompose('action')}
            />
            <TimelineActionRow
              icon={detail.en_pause ? PlayCircle : PauseCircle}
              label={detail.en_pause ? 'Reprendre les relances' : 'Mettre en pause'}
              onClick={() => startCompose('pause')}
            />
            <TimelineActionRow
              icon={Upload}
              label="Importer un email"
              onClick={() => emlInputRef.current?.click()}
            />
            <TimelineActionRow
              icon={Tag}
              label="Changer les tags"
              onClick={() => startCompose('tags')}
            />
            <TimelineActionRow
              icon={UserPlus}
              label={primaryReferent ? 'Réaffecter à un référent' : 'Affecter à un référent'}
              onClick={() => startCompose('assignment')}
            />
          </ul>
        )}
        <EmlFileInput inputRef={emlInputRef} onFile={(file) => void caseActions.importEml(file)} />
      </div>
    </div>
  )

  const rightHeader = (
    <div className="flex min-w-0 items-center justify-between gap-2">
      <Tabs
        value={rightTab}
        onValueChange={(value: unknown) => {
          if (value === 'history' || value === 'document') {
            setRightTabOverride({ bailId: detail.id_bail, tab: value })
          }
        }}
      >
        <TabsList variant="pill">
          <TabsTrigger value="history">Historique</TabsTrigger>
          <TabsTrigger value="document">Document</TabsTrigger>
        </TabsList>
      </Tabs>
      {rightTab === 'document' && pageCount > 0 ? (
        <span className="text-muted-foreground shrink-0 text-xs tabular-nums">
          {pageCount} {pageCount === 1 ? 'page' : 'pages'}
        </span>
      ) : null}
    </div>
  )

  const rightPane =
    rightTab === 'document' ? (
      <InsuranceDocumentViewer url={url} pieceId={activePieceId} onPageCount={setPageCount} />
    ) : (
      <div className="flex min-w-0 flex-col gap-3">
        <div className="border-border/60 border-b pb-2">
          <InspectorTimelineFilterBar
            entries={mergedTimelineEntries}
            filter={timelineFilter}
            onFilterChange={setTimelineFilter}
            caseLabel="Ce dossier"
            activeLeaseId={effectiveLeaseId}
            relatedLeases={leaseTimeline?.autres_baux}
            onSelectLease={(leaseId) => setSelectedLeaseId(leaseId)}
          />
        </div>
        {initialLoading && mergedTimelineEntries.length === 0 ? (
          <InspectorTimelineSkeleton variant="ticket" pane="history" />
        ) : (
          <InspectorTimelineList
            key={detail.id_bail}
            entries={mergedTimelineEntries}
            filter={timelineFilter}
            scrollRootRef={historyScrollElRef}
            highlightActivityId={highlightActivityId}
            agentBusy={agentBusy}
            alerts={leaseTimeline?.alertes}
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
                allowDeleteTodo
                onOpenDocument={handleOpenDocument}
                onBoost={(id, emoji) => caseActions.boostActivity(id, emoji)}
                onReply={(row: Activity) => {
                  const seed = replyAuthorMentionSeed(row.author, userLogin)
                  setDraftComment(seed ? `${seed} ` : '')
                  setComposeMode('note')
                  scrollComposeIntoView()
                }}
                onEditNote={(row: Activity) => {
                  if (row.type !== 'note') return
                  setEditingNoteId(row.id)
                  setDraftComment(row.content)
                  setComposeMode('edit_note')
                  scrollComposeIntoView()
                }}
                onDeleteActivity={(id) => setDeleteTarget(id)}
                onReportAiNote={(id, reason) => caseActions.reportAiNote(id, reason)}
                onReopenAction={(id, assignee, dueOn) =>
                  void caseActions.patchAction(id, {
                    operation: 'reopenTask',
                    assignees: [assignee],
                    dueOn
                  })
                }
              />
            )}
          />
        )}
      </div>
    )

  return (
    <InspectorDrawerShell
      title={`Assurance ${detail.id_bail}`}
      open={open}
      embedded={embedded}
      onOpenChange={onOpenChange}
      body={
        <InspectorSplit
          leftRef={leftRef}
          rightRef={rightRef}
          left={leftPane}
          rightHeader={rightHeader}
          right={rightPane}
          rightCanvas={rightTab === 'history'}
          rightClassName={rightTab === 'document' ? 'bg-muted/30 p-4' : 'px-5 py-4'}
        />
      }
      dialogs={
        <InspectorDeleteActivityDialog
          open={deleteTarget !== null}
          onCancel={() => {
            if (!deleting) setDeleteTarget(null)
          }}
          onConfirm={() => void handleDeleteActivity()}
        />
      }
    />
  )
}
