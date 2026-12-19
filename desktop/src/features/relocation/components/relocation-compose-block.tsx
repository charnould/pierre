import {
  effectiveRelocationBuckets,
  RELOCATION_DATE_COLUMNS,
  type RelocationConfig,
  type RelocationDateColumn,
  type RelocationRotation,
  resolveRelocationBucket
} from '@pierre/shared/relocation'
import {
  Calendar,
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
import { type ReactNode, useId, useRef, useState } from 'react'

import { ActionPicker } from '@/shared/components/inspector/action-picker'
import { CaseTagsForm } from '@/shared/components/inspector/case-tags-form'
import { EmlFileInput } from '@/shared/components/inspector/eml-file-input'
import { InspectorComposeField } from '@/shared/components/inspector/inspector-compose-field'
import {
  InspectorComposeFooter,
  InspectorComposeShell
} from '@/shared/components/inspector/inspector-compose-shell'
import { InspectorNoteForm } from '@/shared/components/inspector/inspector-note-form'
import { MentionTextarea } from '@/shared/components/inspector/mention-textarea'
import { ReferentAssignmentForm } from '@/shared/components/inspector/referent-assignment-form'
import { SelectItems } from '@/shared/components/select-items'
import {
  TimelineActionMenuRow,
  TimelineActionRow
} from '@/shared/components/timeline/timeline-action-row'
import { Button } from '@/shared/components/ui/button'
import { DatePicker } from '@/shared/components/ui/date-picker'
import { Select, SelectContent, SelectTrigger, SelectValue } from '@/shared/components/ui/select'
import { useInspectorComposeFocus } from '@/shared/hooks/use-inspector-compose-focus'
import type { ActionDraft } from '@/shared/lib/activities/action-activity'
import type { OrgUser } from '@/shared/types/users'

import { RELOCATION_DATE_FIELD_LABELS } from '../lib/relocation-format'

export type RelocationEditableDateField = 'disponibilite_du_logement_le' | RelocationDateColumn

export type RelocationComposeMode =
  | 'note'
  | 'edit_note'
  | 'todo'
  | 'action'
  | 'date'
  | 'tags'
  | 'assignment'
  | 'bucket'
  | 'contact'
  | null

type RelocationComposeBlockProps = {
  rotation: RelocationRotation
  config: RelocationConfig
  userLogin: string
  todayIso: string
  url: string | undefined
  composeMode: RelocationComposeMode
  submitting: boolean
  draftComment: string
  onDraftCommentChange: (value: string) => void
  draftTags: string[]
  onDraftTagsChange: (tags: string[]) => void
  onStartMode: (mode: Exclude<RelocationComposeMode, null>) => void
  onCancelCompose: () => void
  onSubmitNote: (comment?: string) => void
  onSubmitAction: (draft: ActionDraft) => void | Promise<boolean | void>
  onSubmitDate: (field: RelocationEditableDateField, value: string | null, comment: string) => void
  onSubmitTags: () => void
  onAssignReferent: (user: OrgUser) => void
  onSubmitBucket: (bucket: string, comment: string) => void
  onImportEml: (file: File) => void
  contactMenuItems?: ReactNode
  contactDraft?: ReactNode
}

function composeMeta(
  mode: Exclude<RelocationComposeMode, null>,
  opts: { hasPierreDates: boolean; hasReferent: boolean }
): { icon: LucideIcon; title: string } {
  if (mode === 'note') return { icon: MessageSquare, title: 'Ajouter une note' }
  if (mode === 'edit_note') return { icon: MessageSquare, title: 'Modifier la note' }
  if (mode === 'todo') return { icon: ListTodo, title: 'Créer une tâche' }
  if (mode === 'action') return { icon: Check, title: 'Consigner une action réalisée' }
  if (mode === 'date') {
    return {
      icon: Calendar,
      title: opts.hasPierreDates ? 'Enregistrer une date' : 'Modifier la disponibilité'
    }
  }
  if (mode === 'tags') return { icon: Tag, title: 'Changer les tags' }
  if (mode === 'assignment') {
    return {
      icon: UserPlus,
      title: opts.hasReferent ? 'Réaffecter à un référent' : 'Affecter à un référent'
    }
  }
  if (mode === 'contact') return { icon: Send, title: 'Contacter' }
  return { icon: FolderKanban, title: 'Changer de panier' }
}

function DateEditForm({
  rotation,
  pierreDateColumns,
  saving,
  onCancel,
  onSubmit
}: {
  rotation: RelocationRotation
  pierreDateColumns: readonly RelocationDateColumn[]
  saving: boolean
  onCancel: () => void
  onSubmit: (field: RelocationEditableDateField, value: string | null, comment: string) => void
}) {
  const fieldId = useId()
  const dateId = useId()
  const noteId = useId()
  const editableFields: RelocationEditableDateField[] = [
    'disponibilite_du_logement_le',
    ...pierreDateColumns
  ]
  const [selectedField, setSelectedField] = useState<RelocationEditableDateField>(
    'disponibilite_du_logement_le'
  )
  const [dateValue, setDateValue] = useState(rotation.disponibilite_manuelle_le ?? '')
  const [comment, setComment] = useState('')
  const items = editableFields.map((field) => ({
    value: field,
    label: RELOCATION_DATE_FIELD_LABELS[field]
  }))

  return (
    <>
      {editableFields.length > 1 ? (
        <InspectorComposeField htmlFor={fieldId} label="Date à enregistrer">
          <Select
            items={items}
            value={selectedField}
            disabled={saving}
            onValueChange={(next) => {
              if (!next) return
              const field = next
              setSelectedField(field)
              setDateValue(
                field === 'disponibilite_du_logement_le'
                  ? (rotation.disponibilite_manuelle_le ?? '')
                  : ''
              )
            }}
          >
            <SelectTrigger id={fieldId} size="sm" className="w-full">
              <SelectValue />
            </SelectTrigger>
            <SelectContent align="start">
              <SelectItems items={items} />
            </SelectContent>
          </Select>
        </InspectorComposeField>
      ) : null}

      <InspectorComposeField htmlFor={dateId} label="Date">
        <DatePicker
          id={dateId}
          size="sm"
          value={dateValue}
          onChange={setDateValue}
          disabled={saving}
        />
      </InspectorComposeField>

      <InspectorComposeField htmlFor={noteId} label="Note (optionnel)">
        <MentionTextarea
          id={noteId}
          value={comment}
          onChange={setComment}
          placeholder="Précision éventuelle… Tapez @ pour mentionner un collègue"
          disabled={saving}
        />
      </InspectorComposeField>

      <InspectorComposeFooter
        onCancel={onCancel}
        pending={saving}
        extra={
          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={saving}
            onClick={() => onSubmit(selectedField, null, comment)}
          >
            Effacer
          </Button>
        }
      >
        <Button
          type="button"
          size="sm"
          disabled={saving || !dateValue}
          onClick={() => onSubmit(selectedField, dateValue, comment)}
        >
          Enregistrer
        </Button>
      </InspectorComposeFooter>
    </>
  )
}

function BucketForm({
  currentBucket,
  buckets,
  saving,
  onCancel,
  onSubmit
}: {
  currentBucket: string | null
  buckets: readonly string[]
  saving: boolean
  onCancel: () => void
  onSubmit: (bucket: string, comment: string) => void
}) {
  const selectId = useId()
  const noteId = useId()
  const resolvedCurrent = resolveRelocationBucket(currentBucket, buckets)
  const [bucket, setBucket] = useState(resolvedCurrent)
  const [comment, setComment] = useState('')
  const items = buckets.map((entry) => ({ value: entry, label: entry }))
  const canSave = Boolean(bucket) && (bucket !== resolvedCurrent || comment.trim().length > 0)

  return (
    <>
      <InspectorComposeField htmlFor={selectId} label="Panier">
        <Select
          items={items}
          value={bucket}
          disabled={saving}
          onValueChange={(next) => setBucket(next ?? '')}
        >
          <SelectTrigger id={selectId} size="sm" className="w-full">
            <SelectValue placeholder="Choisir un panier" />
          </SelectTrigger>
          <SelectContent align="start">
            <SelectItems items={items} />
          </SelectContent>
        </Select>
      </InspectorComposeField>

      <InspectorComposeField htmlFor={noteId} label="Note (optionnel)">
        <MentionTextarea
          id={noteId}
          value={comment}
          onChange={setComment}
          placeholder="Contexte… Tapez @ pour mentionner un collègue"
          disabled={saving}
        />
      </InspectorComposeField>

      <InspectorComposeFooter onCancel={onCancel} pending={saving}>
        <Button
          type="button"
          size="sm"
          disabled={saving || !canSave}
          onClick={() => onSubmit(bucket, comment)}
        >
          Enregistrer
        </Button>
      </InspectorComposeFooter>
    </>
  )
}

export function RelocationComposeBlock(props: RelocationComposeBlockProps) {
  const { composeMode, config, rotation } = props
  const emlInputRef = useRef<HTMLInputElement>(null)
  const draftRef = useInspectorComposeFocus(composeMode != null)

  const pierreDateColumns = RELOCATION_DATE_COLUMNS.filter(
    (col) => config.dateSources[col] === 'pierre'
  )
  const hasPierreDates = pierreDateColumns.length > 0
  const hasReferent = rotation.referents.length > 0
  const allBuckets = effectiveRelocationBuckets(config.buckets)
  const canSwitchBucket = allBuckets.length > 1
  const meta =
    composeMode != null ? composeMeta(composeMode, { hasPierreDates, hasReferent }) : null

  const tagsChanged =
    props.draftTags.join('\0') !== rotation.etiquettes.join('\0') ||
    props.draftComment.trim().length > 0

  return (
    <div className="relative overflow-hidden">
      {composeMode != null && meta ? (
        <div ref={draftRef} data-inspector-compose-presence="">
          <InspectorComposeShell icon={meta.icon} title={meta.title} pending={props.submitting}>
            {composeMode === 'note' || composeMode === 'edit_note' ? (
              <InspectorNoteForm
                value={props.draftComment}
                onChange={props.onDraftCommentChange}
                onCancel={props.onCancelCompose}
                onSave={() => props.onSubmitNote()}
                saveLabel={composeMode === 'edit_note' ? 'Enregistrer' : 'Ajouter'}
                placeholder={
                  composeMode === 'edit_note'
                    ? 'Modifier la note… Tapez @ pour mentionner un collègue'
                    : undefined
                }
                saving={props.submitting}
              />
            ) : composeMode === 'todo' || composeMode === 'action' ? (
              <ActionPicker
                intent={composeMode === 'todo' ? 'todo' : 'done'}
                actionLabels={[...config.actions.dossier]}
                url={props.url}
                defaultAssignee={props.userLogin}
                todayIso={props.todayIso}
                saving={props.submitting}
                onCancel={props.onCancelCompose}
                onSave={props.onSubmitAction}
              />
            ) : composeMode === 'date' ? (
              <DateEditForm
                rotation={rotation}
                pierreDateColumns={pierreDateColumns}
                saving={props.submitting}
                onCancel={props.onCancelCompose}
                onSubmit={props.onSubmitDate}
              />
            ) : composeMode === 'tags' ? (
              <CaseTagsForm
                tags={props.draftTags}
                options={config.tags}
                onTagsChange={props.onDraftTagsChange}
                comment={props.draftComment}
                onCommentChange={props.onDraftCommentChange}
                onCancel={props.onCancelCompose}
                onSave={props.onSubmitTags}
                canSave={tagsChanged}
                saving={props.submitting}
              />
            ) : composeMode === 'assignment' ? (
              <ReferentAssignmentForm
                url={props.url}
                comment={props.draftComment}
                onCommentChange={props.onDraftCommentChange}
                onCancel={props.onCancelCompose}
                onSave={props.onAssignReferent}
                saving={props.submitting}
              />
            ) : composeMode === 'contact' ? (
              (props.contactDraft ?? null)
            ) : (
              <BucketForm
                currentBucket={rotation.etape}
                buckets={allBuckets}
                saving={props.submitting}
                onCancel={props.onCancelCompose}
                onSubmit={props.onSubmitBucket}
              />
            )}
          </InspectorComposeShell>
        </div>
      ) : (
        <ul
          data-inspector-compose-verbs=""
          className="m-0 flex w-full list-none flex-col gap-1 p-0"
        >
          <TimelineActionRow
            icon={MessageSquare}
            label="Ajouter une note"
            onClick={() => props.onStartMode('note')}
          />
          <TimelineActionRow
            icon={ListTodo}
            label="Créer une tâche"
            onClick={() => props.onStartMode('todo')}
          />
          <TimelineActionRow
            icon={Check}
            label="Consigner une action réalisée"
            onClick={() => props.onStartMode('action')}
          />
          <TimelineActionRow
            icon={Calendar}
            label={hasPierreDates ? 'Enregistrer une date' : 'Modifier la disponibilité'}
            onClick={() => props.onStartMode('date')}
          />
          {props.contactMenuItems ? (
            <TimelineActionMenuRow icon={Send} label="Contacter">
              {props.contactMenuItems}
            </TimelineActionMenuRow>
          ) : null}
          {canSwitchBucket ? (
            <TimelineActionRow
              icon={FolderKanban}
              label="Changer de panier"
              onClick={() => props.onStartMode('bucket')}
            />
          ) : null}
          <TimelineActionRow
            icon={Upload}
            label="Importer un email"
            onClick={() => emlInputRef.current?.click()}
          />
          {config.tags.length > 0 ? (
            <TimelineActionRow
              icon={Tag}
              label="Changer les tags"
              onClick={() => props.onStartMode('tags')}
            />
          ) : null}
          <TimelineActionRow
            icon={UserPlus}
            label={hasReferent ? 'Réaffecter à un référent' : 'Affecter à un référent'}
            onClick={() => props.onStartMode('assignment')}
          />
        </ul>
      )}
      <EmlFileInput inputRef={emlInputRef} disabled={props.submitting} onFile={props.onImportEml} />
    </div>
  )
}
