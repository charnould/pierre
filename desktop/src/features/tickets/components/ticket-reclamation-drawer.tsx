import type * as act from '@pierre/shared/activities'
import * as extAppLib from '@pierre/shared/external-application'
import * as rcsLib from '@pierre/shared/rcs-message'
import type { TicketRow } from '@pierre/shared/tickets'
import * as icons from 'lucide-react'
import { type ReactNode, useEffect, useId, useRef, useState } from 'react'

import { useResolvedUiSettings } from '@/contexts/ui-settings-context'
import { useNotificationTimeline } from '@/features/activity/hooks/use-notification-timeline'
import { buildTicketTimeline } from '@/features/tickets/lib/build-ticket-timeline'
import * as docx from '@/features/tickets/lib/generate-docx'
import * as bucketLib from '@/features/tickets/lib/ticket-bucket'
import {
  canonicalizeTicketTags,
  ticketRowTags,
  ticketTagOptions
} from '@/features/tickets/lib/ticket-tags'
import { serverApi } from '@/shared/api'
import { ConfirmDialog } from '@/shared/components/confirm-dialog'
import { ActionPicker } from '@/shared/components/inspector/action-picker'
import { CaseBucketBadge } from '@/shared/components/inspector/case-bucket-badge'
import { CaseBucketForm } from '@/shared/components/inspector/case-bucket-form'
import { CaseInspectorDrawer } from '@/shared/components/inspector/case-inspector-drawer'
import { CaseTagsForm } from '@/shared/components/inspector/case-tags-form'
import { CollaboratorChip } from '@/shared/components/inspector/collaborator-chip'
import { CopyableId } from '@/shared/components/inspector/copy-id-button'
import { EmlFileInput } from '@/shared/components/inspector/eml-file-input'
import { InspectorComposeField } from '@/shared/components/inspector/inspector-compose-field'
import * as shell from '@/shared/components/inspector/inspector-compose-shell'
import { InspectorNoteForm } from '@/shared/components/inspector/inspector-note-form'
import { InspectorRcsFieldset } from '@/shared/components/inspector/inspector-rcs-compose-fields'
import * as snap from '@/shared/components/inspector/inspector-snapshot-card'
import { InspectorTimelineSkeleton } from '@/shared/components/inspector/inspector-timeline-skeleton'
import { MentionTextarea } from '@/shared/components/inspector/mention-textarea'
import { ReferentAssignmentForm } from '@/shared/components/inspector/referent-assignment-form'
import { SelectItems } from '@/shared/components/select-items'
import { TableCellValue } from '@/shared/components/table/table-cell-value'
import { TimelineActionRow } from '@/shared/components/timeline/timeline-action-row'
import { Badge } from '@/shared/components/ui/badge'
import { Button } from '@/shared/components/ui/button'
import { toLocalIsoDate } from '@/shared/components/ui/date-picker'
import { Input } from '@/shared/components/ui/input'
import { Select, SelectContent, SelectTrigger, SelectValue } from '@/shared/components/ui/select'
import { toast } from '@/shared/components/ui/toast'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/shared/components/ui/tooltip'
import { useCaseActivityActions } from '@/shared/hooks/use-case-activity-actions'
import { useInspectorComposeFocus } from '@/shared/hooks/use-inspector-compose-focus'
import { useInspectorTimeline } from '@/shared/hooks/use-inspector-timeline'
import * as caseAct from '@/shared/lib/activities/case-activities'
import * as carl from '@/shared/lib/carl-format'
import {
  instanceCustomization,
  moduleActionsFor,
  ticketsSetup
} from '@/shared/lib/instance-customization'
import { PANEL_IDENTITY } from '@/shared/lib/tab-registry'
import { getTicketCellText } from '@/shared/lib/ticket-row'
import { formatInspectorTimelineDateline } from '@/shared/lib/timeline/activity-notification-date'
import { mergeInspectorTimeline } from '@/shared/lib/timeline/inspector-timeline'
import { resolveTicketValueDisplay } from '@/shared/lib/ui-settings/tickets-table'
import { cn } from '@/shared/lib/utils'

import { CarlInlineIcon } from './tickets-columns'

export type TicketReplyFormat = 'rcs' | 'email' | 'letter' | 'external' | 'erp'
export type TicketComposeMode =
  'comment' | 'todo' | 'action' | 'bucket' | 'tags' | 'assignment' | TicketReplyFormat | null
type TicketTextDraft = { subject: string; body: string }
export type TicketOutboundDraft = { rcs: rcsLib.RcsComposeValue } & Record<
  'email' | 'letter' | 'external' | 'erp',
  TicketTextDraft
>
export type TicketReplyAction = 'rcs' | 'email' | 'letter' | 'docx' | 'external' | 'erp'
type ExternalConfirm = {
  applicationName: string
  subject: string
  message: string
  recipient?: string
}
type SendParams<T = act.SendCommunicationPayload> = T extends unknown
  ? Omit<T, 'url' | 'module' | 'targetRef' | 'idempotencyKey'> & {
      idempotencyKey?: string
    }
  : never

const EMPTY_TEXT: TicketTextDraft = { subject: '', body: '' }
export function createEmptyOutboundDraft(phone = ''): TicketOutboundDraft {
  return {
    rcs: rcsLib.emptyRcsCompose(phone),
    email: EMPTY_TEXT,
    letter: EMPTY_TEXT,
    external: EMPTY_TEXT,
    erp: EMPTY_TEXT
  }
}
const CARL_FIELDS: readonly carl.CarlField[] = [
  'domaine',
  'integrite',
  'ton',
  'metiers',
  'ouvrages',
  'lieux',
  'espaces',
  'imputations',
  'signaux'
]
const DIRECT_FORMATS: { value: TicketReplyFormat; label: string }[] = [
  { value: 'rcs', label: 'SMS / RCS' },
  { value: 'email', label: 'Courriel' },
  { value: 'letter', label: 'Via la poste' }
]
const VERBS: [icons.LucideIcon, string, 'reply' | 'eml' | Exclude<TicketComposeMode, null>][] = [
  [icons.Send, 'Répondre au locataire', 'reply'],
  [icons.MessageSquare, 'Ajouter une note', 'comment'],
  [icons.ListTodo, 'Créer une tâche', 'todo'],
  [icons.Check, 'Consigner une action réalisée', 'action'],
  [icons.FolderKanban, 'Changer de panier', 'bucket'],
  [icons.Upload, 'Importer un email', 'eml'],
  [icons.Tag, 'Changer les tags', 'tags'],
  [icons.UserPlus, 'Affecter à un référent', 'assignment']
]
const TEXTAREA_CLS = 'field-sizing-fixed h-full min-h-32 overflow-auto'
function isReplyMode(m: TicketComposeMode): m is TicketReplyFormat {
  return m === 'rcs' || m === 'email' || m === 'letter' || m === 'external' || m === 'erp'
}
function formatDate(raw: string) {
  return /^\d{4}-\d{2}-\d{2}/.test(raw) ? formatInspectorTimelineDateline(raw) : raw
}
function toastErr(title: string): false {
  return (toast.add({ title, type: 'error' }), false)
}
function postalAddress(ticket: TicketRow): act.PostalAddress | null {
  const street = getTicketCellText(ticket, 'pierre_adresse').trim()
  const m = street.match(/(\d{5})\s+(.+)$/)
  const cp = getTicketCellText(ticket, 'pierre_code_postal').trim() || m?.[1] || ''
  const city = getTicketCellText(ticket, 'pierre_ville').trim() || m?.[2]?.trim() || ''
  const line6 = `${cp} ${city}`.replace(/\s+/g, ' ').trim()
  return street && /^\d{5}\s+\S/.test(line6) && line6.length <= 38
    ? { line2: street.slice(0, 38), line6, country: 'FR' }
    : null
}
function pill(key: string, tip: string, child: ReactNode) {
  return (
    <Tooltip key={key}>
      <TooltipTrigger render={<span className="inline-flex max-w-full min-w-0">{child}</span>} />
      <TooltipContent>{tip}</TooltipContent>
    </Tooltip>
  )
}

export function TicketSummaryCard(p: {
  ticket: TicketRow
  tags?: string[]
  referent?: string | null
  bucket?: bucketLib.TicketBucketId
  leaseClientId?: string | null
}) {
  const { ticket, tags = [], bucket } = p
  const ts = useResolvedUiSettings().tickets?.table
  function txt(k: string) {
    return getTicketCellText(ticket, k)
  }
  const id = txt('id_reclamation')
  const lotTitle =
    [txt('pierre_adresse'), `${txt('pierre_code_postal')} ${txt('pierre_ville')}`.trim()]
      .filter(Boolean)
      .join(' · ') || undefined
  const ref = p.referent || txt('email_collaborateur_en_charge')
  const client = txt('id_client_declarant') || p.leaseClientId?.trim() || ''
  function dateEl(k: string) {
    const f = txt(k) ? formatDate(txt(k)) : ''
    return f ? (
      <span className="text-foreground truncate tabular-nums" title={f}>
        {f}
      </span>
    ) : null
  }
  const facts: [string, ReactNode][] = [
    ['Locataire', txt('id_bail') && <CopyableId value={txt('id_bail')} />],
    ['Client', client && <CopyableId value={client} />],
    ['Lot', txt('id_lot') && <CopyableId value={txt('id_lot')} title={lotTitle} />],
    ['Reçue le', dateEl('date_heure_creation')],
    ['Clôturée le', dateEl('date_heure_cloture')],
    ['Référent', ref && <CollaboratorChip identity={ref} compact />]
  ]
  const carlRows = CARL_FIELDS.flatMap((field) =>
    carl.readCarlFieldValues(ticket, field).map((raw) => ({ field, raw }))
  )
  return (
    <snap.InspectorSnapshotCard
      icon={PANEL_IDENTITY.tickets.icon}
      title={id || 'Réclamation'}
      copyValue={id || undefined}
    >
      {facts.map(([label, node]) =>
        node ? (
          <snap.InspectorSnapshotFact key={label} label={label}>
            {node}
          </snap.InspectorSnapshotFact>
        ) : null
      )}
      {(bucket || tags.length > 0) && (
        <snap.InspectorSnapshotPills title="Classement">
          {bucket &&
            pill(
              'bucket',
              `Panier : ${bucketLib.getTicketBucketMeta(bucket).label}`,
              <CaseBucketBadge
                bucket={bucketLib.getTicketBucketMeta(bucket)}
                icon={<icons.FolderKanban data-icon="inline-start" aria-hidden />}
              />
            )}
          {tags.map((t) =>
            pill(
              t,
              `Tag : ${t}`,
              <Badge variant="secondary" className="max-w-full">
                <icons.Tag data-icon="inline-start" aria-hidden />
                <span className="truncate">{t}</span>
              </Badge>
            )
          )}
        </snap.InspectorSnapshotPills>
      )}
      {carlRows.length > 0 && (
        <snap.InspectorSnapshotPills title="Qualification CARL">
          {carlRows.map(({ field, raw }) => {
            const text = carl.formatCarlValue(raw)
            const icon = <CarlInlineIcon icon={carl.carlFieldIcon(field, raw)} />
            const d = resolveTicketValueDisplay(field, raw, ts?.columnValues, ts?.columnValueBadge)
            return pill(
              `${field}:${raw}`,
              `${carl.CARL_FIELD_LABELS[field]} : ${text}`,
              d.badgeStyle ? (
                <TableCellValue display={{ ...d, text }} icon={icon} className="max-w-full" />
              ) : (
                <Badge
                  variant={carl.carlBadgeTone(field, raw) ?? 'secondary'}
                  className="max-w-full"
                >
                  {icon}
                  <span className="truncate">{text}</span>
                </Badge>
              )
            )
          })}
        </snap.InspectorSnapshotPills>
      )}
    </snap.InspectorSnapshotCard>
  )
}

export function TicketComposeBlock(p: {
  composeMode: TicketComposeMode
  url?: string
  submitting?: boolean
  phone?: string
  initialComment?: string
  initialOutbound?: TicketOutboundDraft
  draftPrefill?: { format: 'email' | 'letter'; body: string } | null
  currentBucket: bucketLib.TicketBucketId
  currentTags: string[]
  caseActions?: ReturnType<typeof useCaseActivityActions>
  onModeChange: (mode: TicketComposeMode) => void
  onCommitted?: (kind?: 'bucket') => void
  onSubmitComment: (content: string) => void
  onReplyAction: (action: TicketReplyAction, draft: TicketOutboundDraft) => void
}) {
  const { composeMode: mode, submitting = false, phone = '', caseActions } = p
  const [formatId, subjectId, messageId] = [useId(), useId(), useId()]
  const emlInputRef = useRef<HTMLInputElement>(null)
  const draftRef = useInspectorComposeFocus(mode != null)
  const [todayIso] = useState(() => toLocalIsoDate(new Date()))
  const [state, setState] = useState(() => ({
    comment: p.initialComment ?? '',
    outbound: p.initialOutbound ?? createEmptyOutboundDraft(phone),
    bucket: p.currentBucket || null,
    tags: p.currentTags,
    meta: ''
  }))
  const [prev, setPrev] = useState({
    mode,
    comment: p.initialComment,
    prefill: p.draftPrefill
  })
  if (prev.comment !== p.initialComment || prev.prefill !== p.draftPrefill || prev.mode !== mode) {
    setPrev({ mode, comment: p.initialComment, prefill: p.draftPrefill })
    setState((c) => ({
      comment:
        prev.comment !== p.initialComment
          ? (p.initialComment ?? '')
          : mode === null
            ? ''
            : c.comment,
      outbound:
        prev.prefill !== p.draftPrefill && p.draftPrefill
          ? {
              ...c.outbound,
              [p.draftPrefill.format]: {
                ...c.outbound[p.draftPrefill.format],
                body: p.draftPrefill.body
              }
            }
          : prev.mode !== mode && mode === null
            ? (p.initialOutbound ?? createEmptyOutboundDraft(phone))
            : c.outbound,
      bucket: prev.mode !== mode && mode === 'bucket' ? p.currentBucket : c.bucket,
      tags: prev.mode !== mode && mode === 'tags' ? p.currentTags : c.tags,
      meta:
        prev.mode !== mode && (mode === 'bucket' || mode === 'tags' || mode === 'assignment')
          ? ''
          : c.meta
    }))
  }
  const reply = isReplyMode(mode)
  const extApp = extAppLib.readExternalApplication(ticketsSetup())
  const erpReady = Boolean(instanceCustomization().erpOutboundReady)
  const shared = { onCancel: () => p.onModeChange(null), saving: submitting }
  const metaProps = {
    ...shared,
    comment: state.meta,
    onCommentChange: (meta: string) => setState((c) => ({ ...c, meta }))
  }
  const [shellIcon, shellTitle] = VERBS.find(([, , a]) => a === (reply ? 'reply' : mode)) ?? [
    icons.Send,
    ''
  ]
  const formatItems = [
    ...(extApp ? [{ value: 'external' as const, label: extApp.name }] : []),
    ...(erpReady ? [{ value: 'erp' as const, label: 'ERP' }] : []),
    ...DIRECT_FORMATS
  ]
  function patchOut(patch: Partial<TicketOutboundDraft>) {
    return setState((c) => ({ ...c, outbound: { ...c.outbound, ...patch } }))
  }
  function after(task: Promise<boolean> | undefined, kind?: 'bucket') {
    return task?.then((ok) => {
      if (ok) p.onCommitted?.(kind)
      return ok
    })
  }

  function renderReply(fmt: TicketReplyFormat) {
    const ob = state.outbound
    const disabled =
      submitting || !(fmt === 'rcs' ? rcsLib.rcsComposeReady(ob.rcs) : ob[fmt].body.trim())
    const ph =
      fmt === 'rcs'
        ? 'Rédigez votre RCS…'
        : fmt === 'letter'
          ? 'Rédigez votre courrier…'
          : fmt === 'erp'
            ? 'Rédigez votre réponse pour l’ERP…'
            : 'Rédigez votre courriel…'
    const bodyField = (
      <MentionTextarea
        id={messageId}
        value={fmt === 'rcs' ? ob.rcs.body : ob[fmt].body}
        onChange={(body) =>
          patchOut(fmt === 'rcs' ? { rcs: { ...ob.rcs, body } } : { [fmt]: { ...ob[fmt], body } })
        }
        placeholder={ph}
        rows={fmt === 'rcs' ? 5 : 6}
        disabled={submitting}
        className={TEXTAREA_CLS}
      />
    )
    return (
      <div className="flex min-h-0 flex-1 flex-col gap-4">
        <InspectorComposeField htmlFor={formatId} label="Format">
          <Select
            items={formatItems}
            value={fmt}
            disabled={submitting}
            onValueChange={(v) => v && p.onModeChange(v)}
          >
            <SelectTrigger id={formatId} className="w-full min-w-0">
              <SelectValue />
            </SelectTrigger>
            <SelectContent align="start">
              <SelectItems items={formatItems} />
            </SelectContent>
          </Select>
        </InspectorComposeField>
        {fmt === 'rcs' ? (
          <InspectorRcsFieldset
            value={ob.rcs}
            onChange={(rcs) => patchOut({ rcs })}
            disabled={submitting}
            bodyId={messageId}
            fillBody
            body={bodyField}
          />
        ) : (
          <>
            {fmt !== 'external' && (
              <InspectorComposeField htmlFor={subjectId} label="Objet">
                <Input
                  id={subjectId}
                  value={ob[fmt].subject}
                  onChange={(e) => patchOut({ [fmt]: { ...ob[fmt], subject: e.target.value } })}
                  placeholder={
                    fmt === 'email'
                      ? 'Objet du courriel'
                      : fmt === 'erp'
                        ? 'Objet (optionnel)'
                        : 'Objet du courrier'
                  }
                  disabled={submitting}
                />
              </InspectorComposeField>
            )}
            <InspectorComposeField
              htmlFor={messageId}
              label="Message"
              className="min-h-0 flex-1"
              contentClassName="min-h-0 flex-1"
            >
              {bodyField}
            </InspectorComposeField>
          </>
        )}
        <shell.InspectorComposeFooter
          onCancel={shared.onCancel}
          pending={submitting}
          extra={
            fmt === 'letter' && (
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={disabled}
                onClick={() => p.onReplyAction('docx', ob)}
              >
                Exporter en DOCX
              </Button>
            )
          }
        >
          <Button
            type="button"
            size="sm"
            disabled={disabled}
            onClick={() => p.onReplyAction(fmt, ob)}
          >
            {fmt === 'external' && extApp
              ? extApp.name
              : fmt === 'erp'
                ? 'Transmettre à l’ERP'
                : 'Envoyer'}
          </Button>
        </shell.InspectorComposeFooter>
      </div>
    )
  }

  const draft =
    mode === 'comment' ? (
      <InspectorNoteForm
        {...shared}
        value={state.comment}
        onChange={(comment) => setState((c) => ({ ...c, comment }))}
        onSave={() => p.onSubmitComment(state.comment)}
        placeholder="Votre note… Tapez @ pour mentionner un collègue"
        rows={4}
        textareaClassName="min-h-24"
      />
    ) : mode === 'todo' || mode === 'action' ? (
      <ActionPicker
        {...shared}
        intent={mode === 'todo' ? 'todo' : 'done'}
        actionLabels={[...moduleActionsFor('reclamations').dossier]}
        url={p.url}
        todayIso={todayIso}
        onSave={(d) => after(caseActions?.createAction(d))}
      />
    ) : mode === 'tags' ? (
      <CaseTagsForm
        {...metaProps}
        tags={state.tags}
        options={ticketTagOptions()}
        onTagsChange={(tags) => setState((c) => ({ ...c, tags }))}
        onSave={() =>
          void after(
            caseActions?.saveTags(state.tags, p.currentTags, state.meta, ticketTagOptions())
          )
        }
        canSave={state.tags.join('\0') !== p.currentTags.join('\0') || Boolean(state.meta.trim())}
      />
    ) : mode === 'bucket' ? (
      <CaseBucketForm
        {...metaProps}
        bucket={state.bucket}
        options={bucketLib.ticketBucketOptions()}
        onBucketChange={(bucket) => setState((c) => ({ ...c, bucket }))}
        onSave={() =>
          state.bucket &&
          void after(caseActions?.saveBucket(state.bucket, p.currentBucket, state.meta), 'bucket')
        }
        canSave={
          (state.bucket != null && state.bucket !== p.currentBucket) || Boolean(state.meta.trim())
        }
      />
    ) : mode === 'assignment' ? (
      <ReferentAssignmentForm
        {...metaProps}
        url={p.url}
        onSave={(user) => void after(caseActions?.assignReferent(user, state.meta))}
      />
    ) : reply ? (
      renderReply(mode)
    ) : null

  return (
    <div className={cn('relative overflow-hidden', reply && 'flex min-h-0 flex-1 flex-col')}>
      {mode != null ? (
        <div
          ref={draftRef}
          data-inspector-compose-presence=""
          className={cn(reply && 'min-h-0 flex-1')}
        >
          <shell.InspectorComposeShell
            icon={shellIcon}
            title={shellTitle}
            pending={submitting}
            className={cn(reply && 'flex h-full min-h-0 flex-col')}
            contentClassName={cn(reply && 'min-h-0 flex-1')}
          >
            {draft}
          </shell.InspectorComposeShell>
        </div>
      ) : (
        <ul
          data-inspector-compose-verbs=""
          className="m-0 flex w-full list-none flex-col gap-1 p-0"
        >
          {VERBS.map(([icon, label, action]) => (
            <TimelineActionRow
              key={label}
              icon={icon}
              label={label}
              onClick={() =>
                action === 'eml'
                  ? emlInputRef.current?.click()
                  : p.onModeChange(action === 'reply' ? (extApp ? 'external' : 'email') : action)
              }
            />
          ))}
        </ul>
      )}
      <EmlFileInput
        inputRef={emlInputRef}
        disabled={submitting}
        onFile={(f) => void caseActions?.importEml(f)}
      />
    </div>
  )
}

export function TicketReclamationDrawer(p: {
  url: string | undefined
  userLogin: string
  open: boolean
  onOpenChange: (open: boolean) => void
  sheetOpenToken: number
  embedded?: boolean
  ticket: TicketRow | null
  initialComposeMode: TicketComposeMode
  highlightActivityId?: number
  onPostNote: (content: string) => Promise<number | null>
  onCaseStateChange?: () => void | Promise<void>
}) {
  const { url, ticket, open, initialComposeMode, sheetOpenToken } = p
  function txt(k: string) {
    return ticket ? getTicketCellText(ticket, k) : ''
  }
  const ticketId = txt('id_reclamation')
  const phone = txt('pierre_telephone')
  const recipientEmail = txt('pierre_email')
  const enabled = open && ticket != null
  const [ui, setUi] = useState<{
    mode: TicketComposeMode
    seedComment?: string
    editId: number | null
    confirm: ExternalConfirm | null
    prefill: { format: 'email' | 'letter'; body: string } | null
  }>({ mode: null, editId: null, confirm: null, prefill: null })
  const [submitting, setSubmitting] = useState(false)
  const submittingRef = useRef(false)
  const letterKey = useRef({ fingerprint: '', value: '' })
  function resetCompose(mode: TicketComposeMode = null) {
    return setUi({
      mode,
      seedComment: undefined,
      editId: null,
      confirm: null,
      prefill: null
    })
  }
  const resetKey = `${ticketId}:${sheetOpenToken}:${initialComposeMode ?? ''}:${p.highlightActivityId ?? ''}`
  const [seenResetKey, setSeenResetKey] = useState(resetKey)
  if (seenResetKey !== resetKey) {
    setSeenResetKey(resetKey)
    resetCompose(initialComposeMode)
  }

  const lease = useInspectorTimeline({
    url,
    leaseId: txt('id_bail') || undefined,
    clientId: txt('id_client_declarant') || undefined,
    ticketId: ticketId || undefined,
    enabled
  })
  const notif = useNotificationTimeline(
    url,
    enabled ? 'reclamations' : undefined,
    ticketId || undefined,
    enabled,
    lease.refresh
  )
  async function refreshAll() {
    await notif.refresh()
    lease.refresh()
  }
  const caseActions = useCaseActivityActions({
    url,
    module: 'reclamations',
    ref: ticketId,
    userLogin: p.userLogin,
    refresh: refreshAll
  })

  useEffect(() => {
    const fmt =
      initialComposeMode === 'email' || initialComposeMode === 'letter' ? initialComposeMode : null
    if (!enabled || !url || !fmt) return
    let cancelled = false
    const ch = fmt === 'letter' ? 'courrier_simple' : 'email'
    void serverApi
      .getTicketDraft({ url, id_reclamation: ticketId, id_skill: 'replies' })
      .then((res) => {
        if (cancelled) return
        const list = Array.isArray(res?.data) ? res.data : res?.data ? [res.data] : []
        const draft = list.find((d) => (d.channel ?? 'email') === ch)
        if (draft)
          setUi((c) => ({
            ...c,
            prefill: { format: fmt, body: draft.content }
          }))
      })
      .catch(() => {})
    return () => {
      cancelled = true
    }
  }, [enabled, url, initialComposeMode, ticketId, sheetOpenToken])

  async function runSubmission(task: () => Promise<boolean>) {
    if (submittingRef.current) return false
    submittingRef.current = true
    setSubmitting(true)
    try {
      return await task()
    } catch {
      return toastErr('Impossible d’enregistrer la modification')
    } finally {
      submittingRef.current = false
      setSubmitting(false)
    }
  }
  async function finish(title: string) {
    toast.add({ title, type: 'success' })
    await refreshAll()
    resetCompose()
    return true
  }
  function sendAndRefresh(params: SendParams) {
    return runSubmission(async () => {
      const hasRecipient = 'recipient' in params
      const badRecip =
        hasRecipient && typeof params.recipient === 'string' && !params.recipient.trim()
      if (!url || !serverApi.sendCommunication || badRecip)
        return toastErr('Coordonnée du destinataire indisponible')
      const { idempotencyKey, ...body } = params
      const payload = {
        url,
        idempotencyKey: idempotencyKey ?? crypto.randomUUID(),
        module: 'reclamations',
        targetRef: ticketId,
        ...body,
        ...(hasRecipient
          ? {
              recipient:
                typeof params.recipient === 'string' ? params.recipient.trim() : params.recipient
            }
          : {})
      } as act.SendCommunicationPayload
      const res = await serverApi.sendCommunication(payload)
      if (!res || 'error' in res) {
        if (res && 'error' in res && res.data) await refreshAll()
        return toastErr(
          res && 'error' in res ? res.error.message : 'Impossible d’envoyer le message'
        )
      }
      return finish('Message enregistré dans l’historique')
    })
  }

  async function handleReplyAction(action: TicketReplyAction, outbound: TicketOutboundDraft) {
    const adresse = txt('pierre_adresse')
    const codePostal = txt('pierre_code_postal')
    const ville = txt('pierre_ville')
    if (action === 'docx') {
      const body = outbound.letter.body.trim()
      if (body)
        await docx.downloadTicketLetterDocx(url, body, 'replies', {
          subject: outbound.letter.subject,
          adresse,
          codePostal,
          ville
        })
      return
    }
    if (action === 'rcs') {
      const payload = rcsLib.rcsComposePayload(outbound.rcs)
      if (payload)
        await sendAndRefresh({
          channel: 'rcs',
          recipient: payload.destinataire,
          content: payload.contenu
        })
      return
    }
    if (action === 'external') {
      const app = extAppLib.readExternalApplication(ticketsSetup())
      const message = outbound.external.body.trim()
      const targetUrl =
        ticket && app ? extAppLib.resolveExternalApplicationTarget(app, ticket) : null
      if (!app || !targetUrl || !message || !window.api?.openExternalApplication)
        return void toastErr('Impossible d’ouvrir')
      const opts = {
        transport: app.transport,
        url: targetUrl,
        ...(app.clipboard ? { clipboard: message } : {}),
        ...(app.selector ? { selector: app.selector } : {})
      }
      const opened = await window.api.openExternalApplication(opts).catch(() => false)
      if (!opened)
        return void toastErr(
          app.selector ? 'Impossible d’injecter la réponse' : 'Impossible d’ouvrir'
        )
      const recipient = recipientEmail.trim()
      return setUi((c) => ({
        ...c,
        confirm: {
          applicationName: app.name,
          subject: outbound.external.subject.trim(),
          message,
          ...(recipient ? { recipient } : {})
        }
      }))
    }
    const { subject: rawSubject, body: rawBody } = outbound[action]
    const [body, subject] = [rawBody.trim(), rawSubject.trim()]
    if (!body) return
    const content = { ...(subject ? { subject } : {}), body }
    if (action === 'erp') {
      await sendAndRefresh({
        channel: 'erp',
        content
      })
      return
    }
    if (action === 'email') {
      await sendAndRefresh({
        channel: 'email',
        recipient: recipientEmail,
        content
      })
      return
    }
    const readFile = serverApi.getSetupFile
    if (!ticket || !url || !readFile) return
    const address = postalAddress(ticket)
    if (!address) return void toastErr('Adresse postale incomplète')
    const template = await readFile({ url, id: 'tickets/letter.docx' })
    if (!template) return void toastErr('Modèle de courrier absent')
    const bytes = await docx.generateDocxFromTemplate(template, {
      SUBJECT: rawSubject,
      BODY: body,
      ADRESSE: adresse,
      CODE_POSTAL: codePostal,
      VILLE: ville
    })
    const fp = `${rawSubject}\n${body}\n${address.line6}`
    if (letterKey.current.fingerprint !== fp)
      letterKey.current = { fingerprint: fp, value: crypto.randomUUID() }
    const document: act.MailDocument = {
      name: `${docx.generateDocxFilename()}.docx`,
      mediaType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
      contentBase64: btoa(Array.from(bytes, (b) => String.fromCharCode(b)).join(''))
    }
    const sent = await sendAndRefresh({
      channel: 'courrier_simple',
      idempotencyKey: letterKey.current.value,
      recipient: address,
      document,
      content
    })
    if (sent) letterKey.current = { fingerprint: '', value: '' }
  }

  function confirmExternal() {
    const c = ui.confirm
    const record = serverApi.recordExternalCommunication
    if (!c || !url || !record) return
    void runSubmission(async () => {
      const res = await record({
        url,
        idempotencyKey: crypto.randomUUID(),
        direction: 'sortante',
        channel: 'email',
        module: 'reclamations',
        targetRef: ticketId,
        ...(c.recipient?.trim() ? { recipient: c.recipient.trim() } : {}),
        content: {
          ...(c.subject ? { subject: c.subject } : {}),
          body: c.message,
          action: c.applicationName
        }
      })
      return res?.data?.id
        ? finish('Message enregistré dans l’historique')
        : toastErr('Impossible d’enregistrer le message')
    })
  }
  function submitComment(raw: string) {
    const trimmed = raw.trim()
    if (!trimmed) return
    if (ui.editId != null)
      return void caseActions.editNote(ui.editId, raw).then((ok) => ok && resetCompose())
    void runSubmission(async () =>
      (await p.onPostNote(trimmed)) ? finish('Note enregistrée dans l’historique') : false
    )
  }
  function openNote(seedComment: string, editId: number | null) {
    return setUi((c) => ({ ...c, mode: 'comment', seedComment, editId }))
  }
  if (!ticket) return null

  const timeline = buildTicketTimeline(notif.rows, ticket)
  const mergedEntries = mergeInspectorTimeline({
    currentRef: ticketId,
    currentModule: 'reclamations',
    caseActivities: timeline.filter((i) => i.source === 'activity'),
    fallbackActivity: timeline.find((i) => i.source === 'initial-reception') ?? null,
    timelineEvents: lease.timeline?.evenements
  })
  const sorted = [...notif.rows].toSorted((a, b) => b.occurredAt.localeCompare(a.occurredAt))
  const currentTags = sorted.some((r) => r.type === 'changement' && r.subject === 'etiquettes')
    ? canonicalizeTicketTags(caseAct.deriveCaseTags(sorted))
    : ticketRowTags(ticket)
  const fallbackBucket = bucketLib.resolveTicketBucket(
    typeof ticket.pierre_bucket === 'string' ? ticket.pierre_bucket : undefined
  )
  const currentBucket = bucketLib.resolveTicketBucket(
    caseAct.deriveCaseBucket(sorted, fallbackBucket, bucketLib.isTicketBucketId)
  )
  const activities: act.ActivityListItem[] = notif.rows.map((r) =>
    'read' in r
      ? (r as act.ActivityListItem)
      : { ...r, my: null, read: true, reaction: null, reactions: {} }
  )
  function changeMode(mode: TicketComposeMode) {
    return mode === null
      ? resetCompose()
      : mode === 'comment'
        ? openNote('', null)
        : setUi((c) => ({ ...c, mode }))
  }
  function onCommitted(kind?: 'bucket') {
    resetCompose()
    if (kind === 'bucket') void p.onCaseStateChange?.()
  }
  const confirmDesc = ui.confirm?.subject
    ? `Objet : ${ui.confirm.subject}`
    : 'Confirmez l’envoi pour l’enregistrer dans l’historique du dossier.'
  const referent = caseAct.deriveCaseAssignment(sorted, txt('email_collaborateur_en_charge')).handle
  return (
    <CaseInspectorDrawer
      open={open}
      onOpenChange={p.onOpenChange}
      embedded={p.embedded}
      title={ticketId}
      entityKey={`${ticketId}:${sheetOpenToken}`}
      url={url}
      userLogin={p.userLogin}
      highlightActivityId={p.highlightActivityId}
      activities={activities}
      entries={mergedEntries}
      loading={notif.initialLoading && lease.loading && mergedEntries.length === 0}
      agentBusy={notif.agentBusy}
      caseLabel="Cette réclamation"
      activeLeaseId={lease.activeLeaseId}
      relatedLeases={lease.timeline?.autres_baux}
      onSelectLease={lease.selectLease}
      actions={caseActions}
      alerts={lease.timeline?.alertes}
      onReplyNote={(seed) => openNote(seed, null)}
      onEditNote={(row) => openNote(row.content ?? '', row.id)}
      snapshot={
        <TicketSummaryCard
          ticket={ticket}
          tags={currentTags}
          referent={referent}
          bucket={currentBucket}
          leaseClientId={lease.timeline?.bail?.id_client}
        />
      }
      compose={
        notif.initialLoading ? (
          <InspectorTimelineSkeleton variant="ticket" pane="present" />
        ) : (
          <TicketComposeBlock
            key={`${ticketId}:${sheetOpenToken}`}
            composeMode={ui.mode}
            url={url}
            submitting={submitting || caseActions.submitting != null}
            phone={phone}
            initialComment={ui.seedComment}
            draftPrefill={ui.prefill}
            currentBucket={currentBucket}
            currentTags={currentTags}
            caseActions={caseActions}
            onModeChange={changeMode}
            onCommitted={onCommitted}
            onSubmitComment={submitComment}
            onReplyAction={(action, draft) => void handleReplyAction(action, draft)}
          />
        )
      }
      extraDialogs={
        <ConfirmDialog
          open={ui.confirm != null}
          title="Avez-vous envoyé cette réponse ?"
          description={confirmDesc}
          confirmLabel="Oui, enregistrer"
          cancelLabel="Non"
          onCancel={() => setUi((c) => ({ ...c, confirm: null }))}
          onConfirm={confirmExternal}
        />
      }
    />
  )
}
