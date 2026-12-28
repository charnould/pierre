import { DATASTORE_TABLES } from './core-data'
import { normalizeKnowledgeName } from './knowledge'
import { validateTransparentPng as validatePngBytes } from './png'
import type { IntakeNotificationSchedule } from './schedule'

export type { IntakeNotificationSchedule }

export const INTAKE_MAX_FIELDS = 50
export const INTAKE_SHORT_TEXT_MAX = 500
export const INTAKE_LONG_TEXT_MAX = 10_000
export const INTAKE_MAX_FILES_PER_FIELD = 10
export const INTAKE_MAX_FILE_BYTES = 10 * 1024 * 1024
export const INTAKE_MAX_TOTAL_BYTES = 25 * 1024 * 1024
export const INTAKE_DEFAULT_SESSION_MINUTES = 15
export const INTAKE_MIN_SESSION_MINUTES = 1
export const INTAKE_MAX_SESSION_MINUTES = 1440
export const INTAKE_MAX_LOGO_BYTES = 512 * 1024

export const INTAKE_ALLOWED_MIMES = [
  'application/pdf',
  'image/jpeg',
  'image/png',
  'image/webp'
] as const

export const INTAKE_LIFECYCLE_ACTIONS = ['publish', 'revoke', 'close', 'reopen', 'purge'] as const
export type IntakeLifecycleAction = (typeof INTAKE_LIFECYCLE_ACTIONS)[number]

export type IntakeAllowedMime = (typeof INTAKE_ALLOWED_MIMES)[number]

export const INTAKE_MIME_LABELS: Record<IntakeAllowedMime, string> = {
  'application/pdf': 'PDF',
  'image/jpeg': 'JPEG',
  'image/png': 'PNG',
  'image/webp': 'WebP'
}

const INTAKE_RESERVED_COLUMNS = [
  'id',
  'date_creation',
  'rattachement',
  'id_client',
  'id_bail',
  'id_lot',
  '_files'
] as const

export const INTAKE_FIELD_TYPES = [
  'section',
  'short_text',
  'long_text',
  'number',
  'date',
  'datetime',
  'email',
  'phone',
  'single_choice',
  'multiple_choice',
  'checkbox',
  'file'
] as const

export type IntakeFieldType = (typeof INTAKE_FIELD_TYPES)[number]

export const INTAKE_FIELD_TYPE_LABELS: Record<IntakeFieldType, string> = {
  section: 'Section (séparateur)',
  short_text: 'Texte court',
  long_text: 'Texte long',
  number: 'Nombre',
  date: 'Date',
  datetime: 'Date et heure',
  email: 'Courriel',
  phone: 'Téléphone',
  single_choice: 'Choix unique',
  multiple_choice: 'Choix multiple',
  checkbox: 'Case à cocher',
  file: 'Fichier'
}

type IntakeSectionField = {
  type: 'section'
  label: string
  description?: string
}

export type IntakeTextField = {
  type: 'short_text' | 'long_text' | 'number' | 'date' | 'datetime' | 'email' | 'phone'
  label: string
  description?: string
  required?: boolean
}

type IntakeCheckboxField = {
  type: 'checkbox'
  label: string
  description?: string
  required?: boolean
}

export type IntakeSingleChoiceField = {
  type: 'single_choice'
  label: string
  description?: string
  required?: boolean
  display?: 'select' | 'radio'
  options: string[]
}

type IntakeMultipleChoiceField = {
  type: 'multiple_choice'
  label: string
  description?: string
  required?: boolean
  options: string[]
}

export type IntakeFileField = {
  type: 'file'
  label: string
  description?: string
  required?: boolean
  accept: IntakeAllowedMime[]
  maxFiles?: number
  maxFileBytes?: number
}

export type IntakeField =
  | IntakeSectionField
  | IntakeTextField
  | IntakeCheckboxField
  | IntakeSingleChoiceField
  | IntakeMultipleChoiceField
  | IntakeFileField

export type IntakeInputField = Exclude<IntakeField, IntakeSectionField>

export type IntakeConfig = {
  form: {
    title: string
    description?: string
    notice?: string
    fields: IntakeField[]
  }
  access: {
    passwords: string[]
    sessionMinutes?: number
  }
  notifications: IntakeNotificationSchedule
}

export type IntakeStatus = 'draft' | 'published' | 'closed'

export type IntakeRecord = {
  id: string
  name: string
  description: string
  tableName: string
  publishToKnowledge: boolean
  owner: string
  mentions: string[]
  token: string | null
  config: IntakeConfig
  status: IntakeStatus
  createdAt: string
  publishedAt: string | null
  closedAt: string | null
  lastNotifiedAt: string | null
  nextNotifyAt: string | null
  submissionCount: number
  lastSubmissionAt: string | null
  /** Column names locked in `intake_{table_name}` after publication (including removed fields). */
  lockedColumns: string[]
  logoVersion: string | null
}

export type CreateIntakeBody = {
  name: string
  description?: string
  tableName: string
  publishToKnowledge?: boolean
  mentions?: string[]
  config: IntakeConfig
  logo?: string | null
}

export type PatchIntakeBody = {
  name?: string
  description?: string
  tableName?: string
  publishToKnowledge?: boolean
  mentions?: string[]
  config?: IntakeConfig
  logo?: string | null
}

type IntakePublicBootBase = {
  title: string
  logoUrl: string | null
  actionUrl: string
  unlockUrl: string
}

export type IntakeUnlockedPayload = {
  form: IntakeConfig['form']
  speechUrl: string | null
  initialSubmissionId: string
}

export type IntakePublicBoot =
  | (IntakePublicBootBase & { locked: true })
  | (IntakePublicBootBase & { locked: false } & IntakeUnlockedPayload)

type IntakePublicErrorEnvelope = {
  error: {
    code: string
    message: string
    fields?: Record<string, string>
  }
}

export type IntakeUnlockResponse = { data: IntakeUnlockedPayload } | IntakePublicErrorEnvelope

export type IntakeSubmitResponse = { data: { id: string } } | IntakePublicErrorEnvelope

export function validateTransparentPng(
  bytes: Uint8Array
): { ok: true } | { ok: false; message: string } {
  return validatePngBytes(bytes, { maxBytes: INTAKE_MAX_LOGO_BYTES })
}

const INTAKE_KNOWLEDGE_PREFIX = 'intake:'

export function intakeTableName(tableName: string): string {
  return `intake_${tableName}`
}

export function intakeKnowledgeOriginalName(tableName: string): string {
  return `${INTAKE_KNOWLEDGE_PREFIX}${tableName}`
}

export function intakeTableNameFromOriginalName(originalName: string): string | null {
  return originalName.startsWith(INTAKE_KNOWLEDGE_PREFIX)
    ? originalName.slice(INTAKE_KNOWLEDGE_PREFIX.length) || null
    : null
}

export function isIntakeInputField(field: IntakeField): field is IntakeInputField {
  return field.type !== 'section'
}

export function intakeFieldColumnName(label: string): string {
  return normalizeKnowledgeName(label)
}

const RESERVED_INTAKE_TABLE_NAMES = new Set<string>(['documents', 'communes', ...DATASTORE_TABLES])

export function validateIntakeTableName(raw: string): string | null {
  const normalized = normalizeKnowledgeName(raw)
  if (
    !normalized ||
    normalized.startsWith('sqlite_') ||
    RESERVED_INTAKE_TABLE_NAMES.has(normalized)
  ) {
    return null
  }
  return normalized
}

export function isReservedIntakeColumn(name: string): boolean {
  return (INTAKE_RESERVED_COLUMNS as readonly string[]).includes(name)
}

export function intakeStatusFromDates(
  publishedAt: string | null,
  closedAt: string | null
): IntakeStatus {
  if (!publishedAt) return 'draft'
  if (closedAt) return 'closed'
  return 'published'
}
