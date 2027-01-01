import type { Activity } from '@pierre/shared/activities'
import type { RcsComposeValue } from '@pierre/shared/rcs-message'
import type { OrgUser } from '@pierre/shared/users'
import {
  Check,
  FolderKanban,
  ListTodo,
  type LucideIcon,
  MessageSquare,
  PiggyBank,
  Send,
  Tag,
  Upload,
  UserPlus
} from 'lucide-react'
import { useRef, useState } from 'react'

import { ActionPicker } from '@/shared/components/inspector/action-picker'
import { CaseBucketForm } from '@/shared/components/inspector/case-bucket-form'
import { CaseTagsForm } from '@/shared/components/inspector/case-tags-form'
import { ContactDraftForm } from '@/shared/components/inspector/contact-draft-form'
import { EmlFileInput } from '@/shared/components/inspector/eml-file-input'
import { InspectorComposeShell } from '@/shared/components/inspector/inspector-compose-shell'
import { InspectorNoteForm } from '@/shared/components/inspector/inspector-note-form'
import { InspectorRcsComposeFields } from '@/shared/components/inspector/inspector-rcs-compose-fields'
import { OutboundTemplateMenuItems } from '@/shared/components/inspector/outbound-template-menu'
import { ReferentAssignmentForm } from '@/shared/components/inspector/referent-assignment-form'
import {
  TimelineActionMenuRow,
  TimelineActionRow
} from '@/shared/components/timeline/timeline-action-row'
import { DropdownMenuItem } from '@/shared/components/ui/dropdown-menu'
import { useInspectorComposeFocus } from '@/shared/hooks/use-inspector-compose-focus'
import type { ActionDraft } from '@/shared/lib/activities/action-activity'
import { repaymentSetup } from '@/shared/lib/instance-customization'
import {
  type ResolvedRepaymentEmail,
  type ResolvedRepaymentRcs,
  resolveRepaymentEmail,
  resolveRepaymentRcs
} from '@/shared/lib/module-messages'
import type { ColumnValuesConfig } from '@/shared/lib/ui-settings/tickets-table'

import type { TenantRepaymentRow } from '../lib/classify-tenants'
import { repaymentActionOptions } from '../lib/repayment-action'
import type { RepaymentGestionnaireAssignment } from '../lib/repayment-advancement'
import { type RepaymentBucketId, repaymentBucketOptions } from '../lib/repayment-bucket'
import { repaymentTagOptions, sameRepaymentTagSet } from '../lib/repayment-tags'

export type RepaymentComposeMode =
  | 'note'
  | 'edit_note'
  | 'advancement'
  | 'assign_gestionnaire'
  | 'todo'
  | 'action'
  | 'rcs'
  | 'email'
  | 'tags'
  | null
type ActiveMode = Exclude<RepaymentComposeMode, null>
export type RepaymentOutboundPick =
  | { kind: 'rcs'; data: ResolvedRepaymentRcs }
  | { kind: 'email' | 'mailto'; data: ResolvedRepaymentEmail }

const META: Record<ActiveMode, { icon: LucideIcon; title: string }> = {
  note: { icon: MessageSquare, title: 'Ajouter une note' },
  edit_note: { icon: MessageSquare, title: 'Modifier la note' },
  todo: { icon: ListTodo, title: 'Créer une tâche' },
  action: { icon: Check, title: 'Consigner une action réalisée' },
  rcs: { icon: Send, title: 'Contacter un tiers' },
  email: { icon: Send, title: 'Contacter un tiers' },
  tags: { icon: Tag, title: 'Changer les tags' },
  assign_gestionnaire: { icon: UserPlus, title: 'Affecter à un référent' },
  advancement: { icon: FolderKanban, title: 'Changer la phase' }
}

export function RepaymentComposeBlock(p: {
  tenant: TenantRepaymentRow
  userLogin: string
  todayIso: string
  url?: string
  columnValues?: ColumnValuesConfig
  composeMode: RepaymentComposeMode
  composeEpoch?: number
  currentBucket?: RepaymentBucketId | null
  currentTags?: readonly string[]
  currentGestionnaire: RepaymentGestionnaireAssignment
  initialComment?: string
  gestionnaireAssignable?: boolean
  submitting?: boolean
  caseFileActivity?: Activity | null
  rcsCompose: RcsComposeValue
  onRcsComposeChange: (v: RcsComposeValue) => void
  emailDraft?: { subject: string; body: string }
  onModeChange: (mode: RepaymentComposeMode) => void
  onSelectOutbound: (pick: RepaymentOutboundPick) => void
  onCreateCaseFile: () => void
  onEditCaseFile?: (row: Activity) => void
  onSubmitNote: (comment: string) => void
  onSubmitAdvancement: (bucket: RepaymentBucketId | null, comment: string) => void
  onSubmitTags: (tags: string[], comment: string) => void
  onSubmitAction: (draft: ActionDraft) => void | Promise<boolean | void>
  onAssignGestionnaire?: (user: OrgUser, comment: string) => void
  onSubmitRcs: () => void
  onSubmitEmail: () => void
  onImportEml?: (file: File) => void
}) {
  const { composeMode: mode, currentTags = [], currentBucket = null } = p
  const hasRef = Boolean(p.currentGestionnaire.handle || p.currentGestionnaire.login)
  const cf = p.caseFileActivity ?? null
  const emlRef = useRef<HTMLInputElement>(null)
  const draftRef = useInspectorComposeFocus(mode != null)
  const messages = repaymentSetup().messages

  const resetKey = `${mode ?? ''}:${p.composeEpoch ?? 0}:${p.initialComment ?? ''}`
  const [seenKey, setSeenKey] = useState(resetKey)
  const [bucket, setBucket] = useState<RepaymentBucketId | null>(currentBucket)
  const [tags, setTags] = useState<string[]>([...currentTags])
  const [comment, setComment] = useState(p.initialComment ?? '')
  if (seenKey !== resetKey) {
    setSeenKey(resetKey)
    setBucket(currentBucket)
    setTags([...currentTags])
    setComment(p.initialComment ?? '')
  }

  function cancel() {
    return p.onModeChange(null)
  }
  function metaOf(m: ActiveMode) {
    return m === 'assign_gestionnaire' && hasRef
      ? { icon: UserPlus, title: 'Réaffecter à un référent' }
      : META[m]
  }
  const sub = p.emailDraft?.subject ?? ''
  const body = p.emailDraft?.body ?? ''
  function verbRow(m: ActiveMode) {
    const { icon, title } = metaOf(m)
    return <TimelineActionRow key={m} icon={icon} label={title} onClick={() => p.onModeChange(m)} />
  }

  const draftForm =
    mode === 'note' || mode === 'edit_note' ? (
      <InspectorNoteForm
        value={comment}
        onChange={setComment}
        onCancel={cancel}
        onSave={(t) => p.onSubmitNote(t ?? comment)}
        saveLabel={mode === 'edit_note' ? 'Enregistrer' : 'Ajouter'}
        placeholder={
          mode === 'edit_note' ? 'Modifier la note… Tapez @ pour mentionner un collègue' : undefined
        }
        saving={p.submitting}
      />
    ) : mode === 'assign_gestionnaire' ? (
      <ReferentAssignmentForm
        url={p.url}
        comment={comment}
        onCommentChange={setComment}
        onCancel={cancel}
        onSave={(u) => p.onAssignGestionnaire?.(u, comment)}
        saving={p.submitting}
      />
    ) : mode === 'todo' || mode === 'action' ? (
      <ActionPicker
        key={p.composeEpoch}
        intent={mode === 'todo' ? 'todo' : 'done'}
        actionLabels={repaymentActionOptions().map((o) => o.label)}
        url={p.url}
        defaultAssignee={p.userLogin}
        todayIso={p.todayIso}
        saving={p.submitting}
        onCancel={cancel}
        onSave={p.onSubmitAction}
      />
    ) : mode === 'rcs' ? (
      <InspectorRcsComposeFields
        value={p.rcsCompose}
        onChange={p.onRcsComposeChange}
        onCancel={cancel}
        onSend={p.onSubmitRcs}
        sending={p.submitting}
      />
    ) : mode === 'email' ? (
      <ContactDraftForm
        key={`${sub}\0${body}`}
        kind="email"
        showRecipient={false}
        initialRecipient=""
        initialSubject={sub}
        initialBody={body}
        sending={p.submitting}
        onCancel={cancel}
        onSend={p.onSubmitEmail}
      />
    ) : mode === 'tags' ? (
      <CaseTagsForm
        tags={tags}
        options={repaymentTagOptions()}
        onTagsChange={setTags}
        comment={comment}
        onCommentChange={setComment}
        onCancel={cancel}
        onSave={() => p.onSubmitTags(tags, comment)}
        canSave={!sameRepaymentTagSet(tags, currentTags) || comment.trim().length > 0}
        saving={p.submitting}
      />
    ) : mode === 'advancement' ? (
      <CaseBucketForm
        bucket={bucket}
        options={repaymentBucketOptions()}
        onBucketChange={setBucket}
        comment={comment}
        onCommentChange={setComment}
        columnValues={p.columnValues}
        onCancel={cancel}
        onSave={() => p.onSubmitAdvancement(bucket, comment)}
        canSave={(bucket != null && bucket !== currentBucket) || comment.trim().length > 0}
        saving={p.submitting}
        label="Phase"
      />
    ) : null

  return (
    <div className="relative overflow-hidden">
      {mode != null ? (
        <div ref={draftRef} data-inspector-compose-presence="">
          <InspectorComposeShell {...metaOf(mode)} pending={p.submitting}>
            {draftForm}
          </InspectorComposeShell>
        </div>
      ) : (
        <ul
          data-inspector-compose-verbs=""
          className="m-0 flex w-full list-none flex-col gap-1 p-0"
        >
          {(['note', 'todo', 'action'] as const).map(verbRow)}
          <TimelineActionMenuRow icon={Send} label="Contacter un tiers">
            {messages.length === 0 ? (
              <DropdownMenuItem disabled>Aucun message</DropdownMenuItem>
            ) : (
              <OutboundTemplateMenuItems
                messages={messages}
                onSelect={(sel) => {
                  const msg = messages.find((m) => m === sel)
                  if (!msg) return
                  p.onSelectOutbound(
                    msg.kind === 'rcs'
                      ? {
                          kind: 'rcs',
                          data: resolveRepaymentRcs(msg, p.tenant)
                        }
                      : {
                          kind: msg.to === 'caf' ? 'mailto' : 'email',
                          data: resolveRepaymentEmail(msg, p.tenant)
                        }
                  )
                }}
              />
            )}
          </TimelineActionMenuRow>
          {cf == null || p.onEditCaseFile != null ? (
            <TimelineActionRow
              icon={PiggyBank}
              label={cf == null ? 'Créer un plan d’apurement' : 'Modifier le plan d’apurement'}
              onClick={() => (cf == null ? p.onCreateCaseFile() : p.onEditCaseFile?.(cf))}
            />
          ) : null}
          {p.onImportEml ? (
            <TimelineActionRow
              icon={Upload}
              label="Importer un email"
              onClick={() => emlRef.current?.click()}
            />
          ) : null}
          {verbRow('advancement')}
          {repaymentTagOptions().length > 0 ? verbRow('tags') : null}
          {p.gestionnaireAssignable ? verbRow('assign_gestionnaire') : null}
        </ul>
      )}
      {p.onImportEml ? (
        <EmlFileInput inputRef={emlRef} disabled={p.submitting} onFile={p.onImportEml} />
      ) : null}
    </div>
  )
}
