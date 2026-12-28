import {
  effectiveRelocationBuckets,
  RELOCATION_DATE_COLUMNS,
  type RelocationConfig,
  type RelocationDateColumn,
  type RelocationRotation,
  resolveRelocationBucket
} from '@pierre/shared/relocation'
import type { OrgUser } from '@pierre/shared/users'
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
import { CaseBucketForm } from '@/shared/components/inspector/case-bucket-form'
import { CaseTagsForm } from '@/shared/components/inspector/case-tags-form'
import { EmlFileInput } from '@/shared/components/inspector/eml-file-input'
import { InspectorComposeField as Field } from '@/shared/components/inspector/inspector-compose-field'
import {
  InspectorComposeFooter as Footer,
  InspectorComposeShell
} from '@/shared/components/inspector/inspector-compose-shell'
import { InspectorNoteForm } from '@/shared/components/inspector/inspector-note-form'
import { MentionTextarea } from '@/shared/components/inspector/mention-textarea'
import { ReferentAssignmentForm } from '@/shared/components/inspector/referent-assignment-form'
import { SelectItems } from '@/shared/components/select-items'
import {
  TimelineActionMenuRow,
  TimelineActionRow as Row
} from '@/shared/components/timeline/timeline-action-row'
import { Button } from '@/shared/components/ui/button'
import { DatePicker } from '@/shared/components/ui/date-picker'
import { Select, SelectContent, SelectTrigger, SelectValue } from '@/shared/components/ui/select'
import { useInspectorComposeFocus } from '@/shared/hooks/use-inspector-compose-focus'
import type { ActionDraft } from '@/shared/lib/activities/action-activity'

import { RELOCATION_DATE_FIELD_LABELS } from '../lib/relocation-format'

type RelocationEditableDateField = 'disponibilite_du_logement_le' | RelocationDateColumn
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

const META: Record<string, [LucideIcon, string]> = {
  note: [MessageSquare, 'Ajouter une note'],
  edit_note: [MessageSquare, 'Modifier la note'],
  todo: [ListTodo, 'Créer une tâche'],
  action: [Check, 'Consigner une action réalisée'],
  tags: [Tag, 'Changer les tags'],
  contact: [Send, 'Contacter'],
  bucket: [FolderKanban, 'Changer de panier']
}
const BASIC_VERBS = ['note', 'todo', 'action'] as const

function DateEditForm(p: {
  rotation: RelocationRotation
  pierreCols: readonly RelocationDateColumn[]
  dis: boolean
  onCancel: () => void
  onSubmit: (field: RelocationEditableDateField, value: string | null, comment: string) => void
}) {
  const id = useId()
  const fields: RelocationEditableDateField[] = ['disponibilite_du_logement_le', ...p.pierreCols]
  const [field, setField] = useState<RelocationEditableDateField>('disponibilite_du_logement_le')
  const [date, setDate] = useState(p.rotation.disponibilite_manuelle_le ?? '')
  const [comment, setComment] = useState('')
  const items = fields.map((f) => ({
    value: f,
    label: RELOCATION_DATE_FIELD_LABELS[f]
  }))
  function onField(next: RelocationEditableDateField | null) {
    if (!next) return
    setField(next)
    setDate(
      next === 'disponibilite_du_logement_le' ? (p.rotation.disponibilite_manuelle_le ?? '') : ''
    )
  }

  return (
    <>
      {fields.length > 1 && (
        <Field htmlFor={`${id}-f`} label="Date à enregistrer">
          <Select items={items} value={field} disabled={p.dis} onValueChange={onField}>
            <SelectTrigger id={`${id}-f`} size="sm" className="w-full">
              <SelectValue />
            </SelectTrigger>
            <SelectContent align="start">
              <SelectItems items={items} />
            </SelectContent>
          </Select>
        </Field>
      )}
      <Field htmlFor={`${id}-d`} label="Date">
        <DatePicker id={`${id}-d`} size="sm" value={date} onChange={setDate} disabled={p.dis} />
      </Field>
      <Field htmlFor={`${id}-n`} label="Note (optionnel)">
        <MentionTextarea
          id={`${id}-n`}
          value={comment}
          onChange={setComment}
          placeholder="Précision éventuelle… Tapez @ pour mentionner un collègue"
          disabled={p.dis}
        />
      </Field>
      <Footer
        onCancel={p.onCancel}
        pending={p.dis}
        extra={
          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={p.dis}
            onClick={() => p.onSubmit(field, null, comment)}
          >
            Effacer
          </Button>
        }
      >
        <Button
          type="button"
          size="sm"
          disabled={p.dis || !date}
          onClick={() => p.onSubmit(field, date, comment)}
        >
          Enregistrer
        </Button>
      </Footer>
    </>
  )
}

function BucketSection(p: {
  current: string | null
  buckets: readonly string[]
  dis: boolean
  onCancel: () => void
  onSubmit: (b: string, c: string) => void
}) {
  const resolved = resolveRelocationBucket(p.current, p.buckets)
  const [bucket, setBucket] = useState<string | null>(resolved)
  const [comment, setComment] = useState('')
  return (
    <CaseBucketForm
      bucket={bucket}
      options={p.buckets.map((id) => ({ id, label: id }))}
      onBucketChange={setBucket}
      comment={comment}
      onCommentChange={setComment}
      onCancel={p.onCancel}
      onSave={() => bucket && p.onSubmit(bucket, comment)}
      canSave={Boolean(bucket) && (bucket !== resolved || Boolean(comment.trim()))}
      saving={p.dis}
    />
  )
}

function ComposeBody(
  p: RelocationComposeBlockProps & {
    pierreCols: readonly RelocationDateColumn[]
    allBuckets: readonly string[]
  }
) {
  const { composeMode: mode, config, rotation, submitting: dis } = p
  const shared = {
    comment: p.draftComment,
    onCommentChange: p.onDraftCommentChange,
    onCancel: p.onCancelCompose,
    saving: dis
  }
  if (mode === 'note' || mode === 'edit_note') {
    const isEdit = mode === 'edit_note'
    return (
      <InspectorNoteForm
        value={p.draftComment}
        onChange={p.onDraftCommentChange}
        onCancel={p.onCancelCompose}
        onSave={() => p.onSubmitNote()}
        saveLabel={isEdit ? 'Enregistrer' : 'Ajouter'}
        placeholder={isEdit ? 'Modifier la note… Tapez @ pour mentionner un collègue' : undefined}
        saving={dis}
      />
    )
  }
  if (mode === 'todo' || mode === 'action') {
    return (
      <ActionPicker
        intent={mode === 'todo' ? 'todo' : 'done'}
        actionLabels={[...config.actions.dossier]}
        url={p.url}
        defaultAssignee={p.userLogin}
        todayIso={p.todayIso}
        saving={dis}
        onCancel={p.onCancelCompose}
        onSave={p.onSubmitAction}
      />
    )
  }
  if (mode === 'date')
    return (
      <DateEditForm
        rotation={rotation}
        pierreCols={p.pierreCols}
        dis={dis}
        onCancel={p.onCancelCompose}
        onSubmit={p.onSubmitDate}
      />
    )
  if (mode === 'tags') {
    return (
      <CaseTagsForm
        {...shared}
        tags={p.draftTags}
        options={config.tags}
        onTagsChange={p.onDraftTagsChange}
        onSave={p.onSubmitTags}
        canSave={
          p.draftTags.join('\0') !== rotation.etiquettes.join('\0') ||
          Boolean(p.draftComment.trim())
        }
      />
    )
  }
  if (mode === 'assignment')
    return <ReferentAssignmentForm {...shared} url={p.url} onSave={p.onAssignReferent} />
  if (mode === 'contact') return p.contactDraft ?? null
  return (
    <BucketSection
      current={rotation.etape}
      buckets={p.allBuckets}
      dis={dis}
      onCancel={p.onCancelCompose}
      onSubmit={p.onSubmitBucket}
    />
  )
}

export function RelocationComposeBlock(p: RelocationComposeBlockProps) {
  const { composeMode: mode, config, rotation } = p
  const emlRef = useRef<HTMLInputElement>(null)
  const draftRef = useInspectorComposeFocus(mode != null)
  const pierreCols = RELOCATION_DATE_COLUMNS.filter((c) => config.dateSources[c] === 'pierre')
  const dateLabel = pierreCols.length > 0 ? 'Enregistrer une date' : 'Modifier la disponibilité'
  const refLabel =
    rotation.referents.length > 0 ? 'Réaffecter à un référent' : 'Affecter à un référent'
  const allBuckets = effectiveRelocationBuckets(config.buckets)
  const meta: [LucideIcon, string] | null = !mode
    ? null
    : mode === 'date'
      ? [Calendar, dateLabel]
      : mode === 'assignment'
        ? [UserPlus, refLabel]
        : (META[mode] ?? null)

  return (
    <div className="relative overflow-hidden">
      {mode && meta ? (
        <div ref={draftRef} data-inspector-compose-presence="">
          <InspectorComposeShell icon={meta[0]} title={meta[1]} pending={p.submitting}>
            <ComposeBody {...p} pierreCols={pierreCols} allBuckets={allBuckets} />
          </InspectorComposeShell>
        </div>
      ) : (
        <ul
          data-inspector-compose-verbs=""
          className="m-0 flex w-full list-none flex-col gap-1 p-0"
        >
          {BASIC_VERBS.map((m) => {
            const verbMeta = META[m]
            return verbMeta ? (
              <Row
                key={m}
                icon={verbMeta[0]}
                label={verbMeta[1]}
                onClick={() => p.onStartMode(m)}
              />
            ) : null
          })}
          <Row icon={Calendar} label={dateLabel} onClick={() => p.onStartMode('date')} />
          {p.contactMenuItems && (
            <TimelineActionMenuRow icon={Send} label="Contacter">
              {p.contactMenuItems}
            </TimelineActionMenuRow>
          )}
          {allBuckets.length > 1 && (
            <Row
              icon={FolderKanban}
              label="Changer de panier"
              onClick={() => p.onStartMode('bucket')}
            />
          )}
          <Row icon={Upload} label="Importer un email" onClick={() => emlRef.current?.click()} />
          {config.tags.length > 0 && (
            <Row icon={Tag} label="Changer les tags" onClick={() => p.onStartMode('tags')} />
          )}
          <Row icon={UserPlus} label={refLabel} onClick={() => p.onStartMode('assignment')} />
        </ul>
      )}
      <EmlFileInput inputRef={emlRef} disabled={p.submitting} onFile={p.onImportEml} />
    </div>
  )
}
