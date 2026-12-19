import type { RcsComposeValue } from '@pierre/shared/rcs-message'
import {
  Check,
  FolderKanban,
  ListTodo,
  type LucideIcon,
  MessageSquare,
  Send,
  Tag,
  Upload,
  UserPlus
} from 'lucide-react'
import { useRef, useState } from 'react'

import { useResolvedUiSettings } from '@/contexts/ui-settings-context'
import type { AgentWorkPart } from '@/shared/components/agent-work-trace'
import { ActionPicker } from '@/shared/components/inspector/action-picker'
import { CaseBucketBadge } from '@/shared/components/inspector/case-bucket-badge'
import { CaseBucketForm } from '@/shared/components/inspector/case-bucket-form'
import { CaseTagsForm } from '@/shared/components/inspector/case-tags-form'
import { CollaboratorChip } from '@/shared/components/inspector/collaborator-chip'
import { CopyableId } from '@/shared/components/inspector/copy-id-button'
import { EmlFileInput } from '@/shared/components/inspector/eml-file-input'
import { InspectorComposeShell } from '@/shared/components/inspector/inspector-compose-shell'
import { InspectorNoteForm } from '@/shared/components/inspector/inspector-note-form'
import {
  InspectorSnapshotCard,
  InspectorSnapshotFact,
  InspectorSnapshotPills
} from '@/shared/components/inspector/inspector-snapshot-card'
import { ReferentAssignmentForm } from '@/shared/components/inspector/referent-assignment-form'
import { TableCellValue } from '@/shared/components/table/table-cell-value'
import { TimelineActionRow } from '@/shared/components/timeline/timeline-action-row'
import { Badge } from '@/shared/components/ui/badge'
import { toLocalIsoDate } from '@/shared/components/ui/date-picker'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/shared/components/ui/tooltip'
import { useInspectorComposeFocus } from '@/shared/hooks/use-inspector-compose-focus'
import type { ActionDraft } from '@/shared/lib/activities/action-activity'
import {
  CARL_FIELD_LABELS,
  carlBadgeTone,
  type CarlField,
  carlFieldIcon,
  formatCarlValue
} from '@/shared/lib/carl-format'
import { readExternalApplication } from '@/shared/lib/external-application'
import { moduleActionsFor, ticketsSetup } from '@/shared/lib/instance-customization'
import { PANEL_IDENTITY } from '@/shared/lib/tab-registry'
import { getTicketCellText } from '@/shared/lib/ticket-row'
import { formatInspectorTimelineDateline } from '@/shared/lib/timeline/activity-notification-date'
import { resolveTicketValueDisplay } from '@/shared/lib/ui-settings/tickets-table'
import { cn } from '@/shared/lib/utils'
import type { TicketRow } from '@/shared/types/tickets'
import type { OrgUser } from '@/shared/types/users'

import type { TicketComposeMode } from '../hooks/use-tickets-view-data'
import { getTicketBucketMeta, type TicketBucketId, ticketBucketOptions } from '../lib/ticket-bucket'
import { ticketTagOptions } from '../lib/ticket-tags'
import { type TicketReplyFormat, TicketTenantReplyDraft } from './ticket-tenant-reply-draft'

const CONTEXT_CARL_FIELDS: readonly CarlField[] = [
  'domaine',
  'sous_domaine',
  'integrite_physique',
  'lieu',
  'obligation_reglementaire',
  'ton'
]

type TicketAiComposeMode = Extract<TicketComposeMode, 'rcs' | 'email' | 'letter' | 'external'>

function externalApplication() {
  return readExternalApplication(ticketsSetup())
}

function ticketCaseActionLabels() {
  return [...moduleActionsFor('reclamations').dossier]
}

function formatDateDisplay(raw: string): string {
  if (!raw) return ''
  return /^\d{4}-\d{2}-\d{2}/.test(raw) ? formatInspectorTimelineDateline(raw) : raw
}

export type TicketAiGenerationProps = {
  target: TicketAiComposeMode
  isStreaming: boolean
  workParts: AgentWorkPart[]
  reasoningDuration?: number
  output: string
  showReasoning: boolean
}

type TicketSummaryCardProps = {
  ticket: TicketRow
  composeMode: TicketComposeMode
  hasTimelineHistory: boolean
  aiBusy?: boolean
  submitting?: boolean
  aiGeneration?: TicketAiGenerationProps | null
  comment: string
  onCommentChange: (value: string) => void
  rcsCompose: RcsComposeValue
  onRcsComposeChange: (value: RcsComposeValue) => void
  emailSubject: string
  onEmailSubjectChange: (value: string) => void
  emailBody: string
  onEmailBodyChange: (value: string) => void
  letterSubject: string
  onLetterSubjectChange: (value: string) => void
  letterBody: string
  onLetterBodyChange: (value: string) => void
  externalSubject: string
  onExternalSubjectChange: (value: string) => void
  externalBody: string
  onExternalBodyChange: (value: string) => void
  onStartComment: () => void
  onStartTodo: () => void
  onStartAction: () => void
  onStartBucket: () => void
  onStartTags: () => void
  onStartAssignment: () => void
  onStartReply: () => void
  onReplyFormatChange: (format: TicketReplyFormat) => void
  onCancelCompose: () => void
  onSubmitComment: () => void
  onSubmitAction: (draft: ActionDraft) => void | Promise<boolean | void>
  draftBucket: TicketBucketId | null
  currentBucket: TicketBucketId
  onDraftBucketChange: (bucket: TicketBucketId | null) => void
  bucketComment: string
  onBucketCommentChange: (comment: string) => void
  onSubmitBucket: () => void
  draftTags: string[]
  currentTags: string[]
  onDraftTagsChange: (tags: string[]) => void
  tagComment: string
  onTagCommentChange: (comment: string) => void
  onSubmitTags: () => void
  onAssignReferent: (user: OrgUser) => void
  onImportEml: (file: File) => void
  url?: string
  onRcsSend: () => void
  onEmailSend: () => void
  onLetterExportWord: () => void
  onLetterSend: () => void
  onExternalInject: () => void
}

function composeMeta(mode: Exclude<TicketComposeMode, null>): { icon: LucideIcon; title: string } {
  if (mode === 'comment') return { icon: MessageSquare, title: 'Ajouter une note' }
  if (mode === 'todo') return { icon: ListTodo, title: 'Créer une tâche' }
  if (mode === 'action') return { icon: Check, title: 'Consigner une action réalisée' }
  if (mode === 'bucket') return { icon: FolderKanban, title: 'Changer de panier' }
  if (mode === 'tags') return { icon: Tag, title: 'Changer les tags' }
  if (mode === 'assignment') return { icon: UserPlus, title: 'Affecter à un référent' }
  return { icon: Send, title: 'Répondre au locataire' }
}

export function TicketSummaryCard({
  ticket,
  tags = [],
  referent,
  bucket,
  leaseClientId
}: {
  ticket: TicketRow
  tags?: string[]
  referent?: string | null
  bucket?: TicketBucketId
  leaseClientId?: string | null
}) {
  const settings = useResolvedUiSettings()
  const tableSettings = settings.tickets?.table
  const columnValues = tableSettings?.columnValues

  const tenant = getTicketCellText(ticket, 'id_bail')
  const client = getTicketCellText(ticket, 'id_client_declarant') || leaseClientId?.trim() || ''
  const lot = getTicketCellText(ticket, 'id_lot')
  const addressParts = [
    getTicketCellText(ticket, 'pierre_adresse'),
    `${getTicketCellText(ticket, 'pierre_code_postal')} ${getTicketCellText(ticket, 'pierre_ville')}`.trim()
  ].filter(Boolean)
  const lotTitle = addressParts.length > 0 ? addressParts.join(' · ') : undefined

  const ticketId = getTicketCellText(ticket, 'id_reclamation')
  const created = getTicketCellText(ticket, 'date_heure_creation')
  const closed = getTicketCellText(ticket, 'date_heure_cloture')
  const effectiveReferent = referent || getTicketCellText(ticket, 'email_collaborateur_en_charge')

  const carlRows = CONTEXT_CARL_FIELDS.map((field) => ({
    field,
    raw: getTicketCellText(ticket, field)
  })).filter(({ raw }) => raw.length > 0 && raw.toLowerCase() !== 'sans_objet')

  return (
    <InspectorSnapshotCard
      icon={PANEL_IDENTITY.tickets.icon}
      title={ticketId || 'Réclamation'}
      copyValue={ticketId || undefined}
    >
      {tenant ? (
        <InspectorSnapshotFact label="Locataire">
          <CopyableId value={tenant} />
        </InspectorSnapshotFact>
      ) : null}
      {client ? (
        <InspectorSnapshotFact label="Client">
          <CopyableId value={client} />
        </InspectorSnapshotFact>
      ) : null}
      {lot ? (
        <InspectorSnapshotFact label="Lot">
          <CopyableId value={lot} title={lotTitle} />
        </InspectorSnapshotFact>
      ) : null}
      {created ? (
        <InspectorSnapshotFact label="Reçue le">
          <span
            className="text-foreground truncate tabular-nums"
            title={formatDateDisplay(created)}
          >
            {formatDateDisplay(created)}
          </span>
        </InspectorSnapshotFact>
      ) : null}
      {closed ? (
        <InspectorSnapshotFact label="Clôturée le">
          <span className="text-foreground truncate tabular-nums" title={formatDateDisplay(closed)}>
            {formatDateDisplay(closed)}
          </span>
        </InspectorSnapshotFact>
      ) : null}
      {effectiveReferent ? (
        <InspectorSnapshotFact label="Référent">
          <CollaboratorChip identity={effectiveReferent} compact />
        </InspectorSnapshotFact>
      ) : null}
      {bucket || tags.length > 0 ? (
        <InspectorSnapshotPills title="Classement">
          {bucket ? (
            <Tooltip>
              <TooltipTrigger
                render={
                  <span className="inline-flex max-w-full min-w-0">
                    <CaseBucketBadge
                      bucket={getTicketBucketMeta(bucket)}
                      icon={<FolderKanban data-icon="inline-start" aria-hidden />}
                    />
                  </span>
                }
              />
              <TooltipContent>{`Panier : ${getTicketBucketMeta(bucket).label}`}</TooltipContent>
            </Tooltip>
          ) : null}
          {tags.map((tag) => (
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
      ) : null}
      {carlRows.length > 0 ? (
        <InspectorSnapshotPills title="Qualification CARL">
          {carlRows.map(({ field, raw }) => {
            const formatted = formatCarlValue(raw)
            const Icon = carlFieldIcon(field, raw)
            const tableDisplay = resolveTicketValueDisplay(
              field,
              raw,
              columnValues,
              tableSettings?.columnValueBadge
            )
            const tone = carlBadgeTone(field, raw)
            const tooltip = `${CARL_FIELD_LABELS[field]} : ${formatted}`

            return (
              <Tooltip key={field}>
                <TooltipTrigger
                  render={
                    <span className="inline-flex max-w-full min-w-0">
                      {tableDisplay.badgeStyle ? (
                        <TableCellValue
                          display={{ ...tableDisplay, text: formatted }}
                          icon={<Icon data-icon="inline-start" aria-hidden />}
                          className="max-w-full"
                        />
                      ) : (
                        <Badge variant={tone ?? 'secondary'} className="max-w-full">
                          <Icon data-icon="inline-start" aria-hidden />
                          <span className="truncate">{formatted}</span>
                        </Badge>
                      )}
                    </span>
                  }
                />
                <TooltipContent>{tooltip}</TooltipContent>
              </Tooltip>
            )
          })}
        </InspectorSnapshotPills>
      ) : null}
    </InspectorSnapshotCard>
  )
}

function textReplyDraft(props: TicketSummaryCardProps, format: 'email' | 'letter' | 'external') {
  return {
    email: {
      subject: props.emailSubject,
      onSubjectChange: props.onEmailSubjectChange,
      message: props.emailBody,
      onMessageChange: props.onEmailBodyChange,
      onSend: props.onEmailSend
    },
    letter: {
      subject: props.letterSubject,
      onSubjectChange: props.onLetterSubjectChange,
      message: props.letterBody,
      onMessageChange: props.onLetterBodyChange,
      onSend: props.onLetterSend,
      onExportDocx: props.onLetterExportWord
    },
    external: {
      subject: props.externalSubject,
      onSubjectChange: props.onExternalSubjectChange,
      message: props.externalBody,
      onMessageChange: props.onExternalBodyChange
    }
  }[format]
}

function aiSurfaceFor(props: TicketSummaryCardProps, mode: TicketAiComposeMode) {
  const gen = props.aiGeneration
  if (!gen || gen.target !== mode) {
    return {
      aiGenerating: false,
      showReasoning: false,
      workParts: [],
      reasoningDuration: undefined,
      streamOutput: '',
      isStreaming: false
    }
  }
  return {
    aiGenerating: true,
    showReasoning: gen.showReasoning,
    workParts: gen.workParts,
    reasoningDuration: gen.reasoningDuration,
    streamOutput: gen.output,
    isStreaming: gen.isStreaming
  }
}

function ComposeDraft({
  composeMode,
  props
}: {
  composeMode: Exclude<TicketComposeMode, null>
  props: TicketSummaryCardProps
}) {
  const [todayIso] = useState(() => toLocalIsoDate(new Date()))
  if (composeMode === 'comment') {
    return (
      <InspectorNoteForm
        value={props.comment}
        onChange={props.onCommentChange}
        onCancel={props.onCancelCompose}
        onSave={props.onSubmitComment}
        placeholder="Votre note… Tapez @ pour mentionner un collègue"
        rows={4}
        textareaClassName="min-h-24"
        saving={props.submitting}
      />
    )
  }
  if (composeMode === 'todo' || composeMode === 'action') {
    return (
      <ActionPicker
        intent={composeMode === 'todo' ? 'todo' : 'done'}
        actionLabels={ticketCaseActionLabels()}
        url={props.url}
        todayIso={todayIso}
        saving={props.submitting}
        onCancel={props.onCancelCompose}
        onSave={props.onSubmitAction}
      />
    )
  }
  if (composeMode === 'tags') {
    return (
      <CaseTagsForm
        tags={props.draftTags}
        options={ticketTagOptions()}
        onTagsChange={props.onDraftTagsChange}
        comment={props.tagComment}
        onCommentChange={props.onTagCommentChange}
        onCancel={props.onCancelCompose}
        onSave={props.onSubmitTags}
        canSave={
          props.draftTags.join('\0') !== props.currentTags.join('\0') ||
          props.tagComment.trim().length > 0
        }
        saving={props.submitting}
      />
    )
  }
  if (composeMode === 'bucket') {
    return (
      <CaseBucketForm
        bucket={props.draftBucket}
        options={ticketBucketOptions()}
        onBucketChange={(bucket) => props.onDraftBucketChange(bucket)}
        comment={props.bucketComment}
        onCommentChange={props.onBucketCommentChange}
        onCancel={props.onCancelCompose}
        onSave={props.onSubmitBucket}
        canSave={
          (props.draftBucket != null && props.draftBucket !== props.currentBucket) ||
          props.bucketComment.trim().length > 0
        }
        saving={props.submitting}
      />
    )
  }
  if (composeMode === 'assignment') {
    return (
      <ReferentAssignmentForm
        url={props.url}
        comment={props.tagComment}
        onCommentChange={props.onTagCommentChange}
        onCancel={props.onCancelCompose}
        onSave={props.onAssignReferent}
        saving={props.submitting}
      />
    )
  }
  if (composeMode === 'rcs') {
    const ai = aiSurfaceFor(props, 'rcs')
    return (
      <TicketTenantReplyDraft
        format="rcs"
        onFormatChange={props.onReplyFormatChange}
        externalApplication={externalApplication()}
        rcsCompose={props.rcsCompose}
        onRcsComposeChange={props.onRcsComposeChange}
        aiBusy={props.aiBusy}
        {...ai}
        onSend={props.onRcsSend}
        onCancel={props.onCancelCompose}
        saving={props.submitting}
      />
    )
  }
  if (composeMode === 'email' || composeMode === 'letter' || composeMode === 'external') {
    const ai = aiSurfaceFor(props, composeMode)
    const draft = textReplyDraft(props, composeMode)
    return (
      <TicketTenantReplyDraft
        format={composeMode}
        onFormatChange={props.onReplyFormatChange}
        externalApplication={externalApplication()}
        {...draft}
        onInject={props.onExternalInject}
        aiBusy={props.aiBusy}
        {...ai}
        onCancel={props.onCancelCompose}
        saving={props.submitting}
      />
    )
  }
  return null
}

export function TicketComposeBlock(props: TicketSummaryCardProps) {
  const { composeMode } = props
  const emlInputRef = useRef<HTMLInputElement>(null)
  const draftRef = useInspectorComposeFocus(composeMode != null)
  const meta = composeMode != null ? composeMeta(composeMode) : null
  const isTenantReply =
    composeMode === 'rcs' ||
    composeMode === 'email' ||
    composeMode === 'letter' ||
    composeMode === 'external'

  return (
    <div
      className={cn('relative overflow-hidden', isTenantReply && 'flex min-h-0 flex-1 flex-col')}
    >
      {composeMode != null && meta ? (
        <div
          ref={draftRef}
          data-inspector-compose-presence=""
          className={cn(isTenantReply && 'min-h-0 flex-1')}
        >
          <InspectorComposeShell
            icon={meta.icon}
            title={meta.title}
            pending={props.submitting || props.aiBusy}
            className={cn(isTenantReply && 'flex h-full min-h-0 flex-col')}
            contentClassName={cn(isTenantReply && 'min-h-0 flex-1')}
          >
            <ComposeDraft composeMode={composeMode} props={props} />
          </InspectorComposeShell>
        </div>
      ) : (
        <ul
          data-inspector-compose-verbs=""
          className="m-0 flex w-full list-none flex-col gap-1 p-0"
        >
          <TimelineActionRow
            icon={Send}
            label="Répondre au locataire"
            onClick={props.onStartReply}
          />
          <TimelineActionRow
            icon={MessageSquare}
            label="Ajouter une note"
            onClick={props.onStartComment}
          />
          <TimelineActionRow icon={ListTodo} label="Créer une tâche" onClick={props.onStartTodo} />
          <TimelineActionRow
            icon={Check}
            label="Consigner une action réalisée"
            onClick={props.onStartAction}
          />
          <TimelineActionRow
            icon={FolderKanban}
            label="Changer de panier"
            onClick={props.onStartBucket}
          />
          <TimelineActionRow
            icon={Upload}
            label="Importer un email"
            onClick={() => emlInputRef.current?.click()}
          />
          <TimelineActionRow icon={Tag} label="Changer les tags" onClick={props.onStartTags} />
          <TimelineActionRow
            icon={UserPlus}
            label="Affecter à un référent"
            onClick={props.onStartAssignment}
          />
        </ul>
      )}
      <EmlFileInput inputRef={emlInputRef} disabled={props.submitting} onFile={props.onImportEml} />
    </div>
  )
}
