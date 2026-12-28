import {
  INTAKE_ALLOWED_MIMES,
  INTAKE_DEFAULT_SESSION_MINUTES,
  INTAKE_MAX_FIELDS,
  INTAKE_MAX_FILE_BYTES,
  INTAKE_MAX_SESSION_MINUTES,
  INTAKE_MIN_SESSION_MINUTES,
  type IntakeConfig,
  type IntakeField,
  intakeFieldColumnName,
  type IntakeFieldType,
  type IntakeLifecycleAction,
  type IntakeRecord,
  type IntakeStatus,
  isIntakeInputField,
  isReservedIntakeColumn,
  validateIntakeTableName
} from '@pierre/shared/intakes'
import { normalizeKnowledgeName } from '@pierre/shared/knowledge'

import { compareLocale } from '@/shared/lib/sort-directory'

export type IntakeMenuAction = IntakeLifecycleAction | 'delete'
export type IntakeSortKey = 'recent' | 'name' | 'submissions' | 'status'
export type DraftIntakeField = {
  key: string
  locked: boolean
  field: IntakeField
}
export type IntakePreviewLogo =
  | { kind: 'none' }
  | { kind: 'dataUrl'; url: string }
  | { kind: 'remote'; intakeId: string; version: string }
export type IntakePreviewDraft = {
  logo: IntakePreviewLogo
  name: string
  config: IntakeConfig
}

export function remotePreviewLogo(
  intake: Pick<IntakeRecord, 'id' | 'logoVersion'>
): IntakePreviewLogo {
  return intake.logoVersion
    ? { kind: 'remote', intakeId: intake.id, version: intake.logoVersion }
    : { kind: 'none' }
}

export const INTAKE_SORT_OPTIONS = [
  { value: 'recent', label: 'Dernière réponse' },
  { value: 'name', label: 'Nom (A–Z)' },
  { value: 'submissions', label: 'Nombre de réponses' },
  { value: 'status', label: 'Statut' }
] as const satisfies readonly { value: IntakeSortKey; label: string }[]

export const INTAKE_STATUS_META: Record<
  IntakeStatus,
  { label: string; variant: 'default' | 'secondary' | 'outline'; order: number }
> = {
  published: { label: 'Publiée', variant: 'default', order: 0 },
  draft: { label: 'Brouillon', variant: 'secondary', order: 1 },
  closed: { label: 'Clôturée', variant: 'outline', order: 2 }
}

export function intakePublicUrl(serverUrl: string | undefined, token: string | null) {
  return serverUrl && token ? `${serverUrl.replace(/\/+$/, '')}/repondre/${token}` : null
}

export function matchesIntakeQuery(i: IntakeRecord, q: string) {
  return `${i.name}\0${i.description}\0${i.tableName}`.toLowerCase().includes(q)
}

function intakeTime(r: IntakeRecord) {
  return Date.parse(r.lastSubmissionAt ?? r.publishedAt ?? r.createdAt)
}

export function compareIntakes(a: IntakeRecord, b: IntakeRecord, key: IntakeSortKey) {
  return (
    (key === 'submissions'
      ? b.submissionCount - a.submissionCount
      : key === 'status'
        ? INTAKE_STATUS_META[a.status].order - INTAKE_STATUS_META[b.status].order
        : key === 'recent'
          ? intakeTime(b) - intakeTime(a)
          : 0) || compareLocale(a.name, b.name)
  )
}

export function filterAndSortIntakes(
  intakes: readonly IntakeRecord[],
  query: string,
  sortKey: IntakeSortKey
): IntakeRecord[] {
  const q = query.trim().toLowerCase()
  return (q ? intakes.filter((i) => matchesIntakeQuery(i, q)) : [...intakes]).toSorted((a, b) =>
    compareIntakes(a, b, sortKey)
  )
}

export function createDefaultField(type: IntakeFieldType): IntakeField {
  if (type === 'section') return { type: 'section', label: 'Nouvelle section', description: '' }
  const base = { label: '', description: '', required: false }
  if (type === 'single_choice')
    return {
      type,
      ...base,
      display: 'select',
      options: ['Option 1', 'Option 2']
    }
  if (type === 'multiple_choice') return { type, ...base, options: ['Option 1', 'Option 2'] }
  if (type === 'file') {
    return {
      type,
      ...base,
      accept: [...INTAKE_ALLOWED_MIMES],
      maxFiles: 3,
      maxFileBytes: INTAKE_MAX_FILE_BYTES
    }
  }
  return { type, ...base }
}

let draftSeq = 0
function nextKey() {
  return `draft-field-${(draftSeq += 1)}`
}

export function toDraftIntakeFields(
  fields: readonly IntakeField[],
  isPublished: boolean
): DraftIntakeField[] {
  return fields.map((f) => ({
    key: nextKey(),
    locked: isPublished && isIntakeInputField(f),
    field: structuredClone(f)
  }))
}

export function createDraftIntakeField(type: IntakeFieldType): DraftIntakeField {
  return {
    key: nextKey(),
    locked: false,
    field: createDefaultField(type)
  }
}

export function duplicateDraftIntakeField(entry: DraftIntakeField): DraftIntakeField {
  const field = structuredClone(entry.field)
  field.label = entry.field.label ? `${entry.field.label} (copie)` : ''
  return { key: nextKey(), locked: false, field }
}

export function createEmptyIntakeConfig(): IntakeConfig {
  return {
    form: {
      title: '',
      description: '',
      notice: '',
      fields: [{ type: 'short_text', label: 'Nom', description: '', required: true }]
    },
    access: { passwords: [], sessionMinutes: INTAKE_DEFAULT_SESSION_MINUTES },
    notifications: { frequency: 'immediate' }
  }
}

function cleanOpts(o: readonly string[]) {
  return o.map((s) => s.trim()).filter(Boolean)
}

export function validateIntakeDraft(p: {
  name: string
  tableName: string
  entries: readonly DraftIntakeField[]
  isPublished: boolean
  lockedColumns: readonly string[]
  passwords?: readonly string[]
  sessionMinutes?: string
}): string | null {
  if (!p.name.trim()) return 'Le nom de la collecte est obligatoire.'
  const table = normalizeKnowledgeName(p.tableName)
  if (!table) return 'Le nom de table est obligatoire.'
  if (!p.isPublished && !validateIntakeTableName(p.tableName))
    return `Le nom de table « ${table} » est réservé.`
  if ((p.passwords?.length ?? 0) > 0 && p.sessionMinutes !== undefined) {
    const raw = p.sessionMinutes.trim()
    const mins = Number(raw)
    if (
      !/^\d+$/.test(raw) ||
      mins < INTAKE_MIN_SESSION_MINUTES ||
      mins > INTAKE_MAX_SESSION_MINUTES
    ) {
      return `La durée de session doit être un nombre entier entre ${INTAKE_MIN_SESSION_MINUTES} et ${INTAKE_MAX_SESSION_MINUTES} minutes.`
    }
  }
  if (p.entries.length === 0) return 'Ajoutez au moins un champ au formulaire.'
  if (p.entries.length > INTAKE_MAX_FIELDS)
    return `Une collecte ne peut pas dépasser ${INTAKE_MAX_FIELDS} champs.`
  if (!p.entries.some((e) => isIntakeInputField(e.field)))
    return 'Ajoutez au moins un champ de saisie.'

  const seen = new Set<string>()
  const locked = new Set(p.lockedColumns)
  for (const [i, { field, locked: isLocked }] of p.entries.entries()) {
    const label = field.label.trim()
    if (!label) return `Le libellé du champ #${i + 1} est obligatoire.`
    if (!isIntakeInputField(field)) continue
    const col = intakeFieldColumnName(label)
    if (!col) return `Le libellé « ${label} » ne produit pas de nom de colonne valide.`
    if (isReservedIntakeColumn(col)) return `Le nom de colonne « ${col} » est réservé.`
    if (seen.has(col)) return `Deux champs produisent la même colonne « ${col} ».`
    if (p.isPublished && !isLocked && locked.has(col)) {
      return `La colonne « ${col} » a déjà été utilisée sur cette collecte et ne peut pas être réutilisée.`
    }
    seen.add(col)
    if (field.type === 'single_choice' || field.type === 'multiple_choice') {
      const opts = cleanOpts(field.options)
      if (opts.length === 0) return `Le champ « ${label} » doit contenir au moins une option.`
      if (new Set(opts).size !== opts.length)
        return `Le champ « ${label} » contient des options en doublon.`
    }
    if (field.type === 'file' && field.accept.length === 0) {
      return `Le champ « ${label} » doit accepter au moins un format de fichier.`
    }
  }
  return null
}

export function cleanIntakeFields(fields: readonly IntakeField[]): IntakeField[] {
  return fields.map((f) => {
    const label = f.label.trim()
    const description = f.description?.trim() || undefined
    if (f.type === 'section') return { type: 'section', label, description }
    const base = { label, description, required: Boolean(f.required) }
    if (f.type === 'single_choice') {
      return {
        type: 'single_choice',
        ...base,
        display: f.display === 'radio' ? 'radio' : 'select',
        options: cleanOpts(f.options)
      }
    }
    if (f.type === 'multiple_choice')
      return {
        type: 'multiple_choice',
        ...base,
        options: cleanOpts(f.options)
      }
    if (f.type === 'file') {
      return {
        type: 'file',
        ...base,
        accept: f.accept,
        maxFiles: f.maxFiles,
        maxFileBytes: f.maxFileBytes
      }
    }
    return { type: f.type, ...base }
  })
}
