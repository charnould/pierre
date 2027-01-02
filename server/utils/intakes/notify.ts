import { Database } from 'bun:sqlite'

import {
  type IntakeField,
  intakeFieldColumnName,
  type IntakeRecord,
  intakeTableName,
  isIntakeInputField
} from '../../../shared/intakes'
import { isRecurrenceSchedule } from '../../../shared/schedule'
import { createTrustedActivity } from '../activities/write'
import { notificationRecipients, parseMentionsJson } from '../collaborator-access'
import { openDatastore } from '../datastore-db'
import { computeNextOccurrence, nextMinuteBoundary } from '../schedule'
import { timezone } from '../setup-store'
import { type IntakeSubmittedFile, parseIntakeFileColumn } from './files'
import { parseStoredIntakeConfig } from './schemas'
import { intakeBusinessColumns, parseIntakeJsonArray, quoteSqlIdent } from './table'

export type IntakeActivityValue = null | string | number | boolean | string[]

export type SubmittedRowSummary = {
  id: string
  dateCreation: string
  values: Record<string, IntakeActivityValue>
  files: IntakeSubmittedFile[]
}

function scalarText(raw: unknown): string {
  if (typeof raw === 'string') return raw
  if (typeof raw === 'number' || typeof raw === 'boolean') return String(raw)
  return ''
}

function formatFieldActivityValue(field: IntakeField, raw: unknown): IntakeActivityValue {
  if (raw === null || raw === undefined || raw === '') return null
  if (field.type === 'checkbox') return Number(raw) === 1 ? 'Oui' : 'Non'
  if (field.type === 'file') {
    const refs = parseIntakeFileColumn(raw)
    return refs.length > 0 ? refs.map((ref) => ref.nom_fichier) : null
  }
  if (field.type === 'multiple_choice') {
    return parseIntakeJsonArray(raw) ?? scalarText(raw)
  }
  if (field.type === 'number') {
    return typeof raw === 'number' ? raw : Number(raw)
  }
  return scalarText(raw)
}

export function buildSubmissionActivityValues(
  submissionId: string,
  fields: readonly IntakeField[],
  columnValues: Record<string, unknown>
): Record<string, IntakeActivityValue> {
  const values: Record<string, IntakeActivityValue> = {
    Référence: submissionId
  }
  for (const field of fields) {
    if (!isIntakeInputField(field)) continue
    const col = intakeFieldColumnName(field.label)
    const formatted = formatFieldActivityValue(field, columnValues[col])
    if (formatted !== null) values[field.label] = formatted
  }
  return values
}

type IntakeNotificationInput = {
  subject: string
  content?: string | null
  details: {
    id_soumission?: string
    valeurs?: Record<string, IntakeActivityValue>
    fichiers?: IntakeSubmittedFile[]
  }
}

function buildSingleSubmissionInput(
  title: string,
  submission: SubmittedRowSummary
): IntakeNotificationInput {
  return {
    subject: title,
    details: {
      id_soumission: submission.id,
      valeurs: submission.values,
      ...(submission.files.length > 0 ? { fichiers: submission.files } : {})
    }
  }
}

function emitIntakeActivity(
  intake: Pick<IntakeRecord, 'id' | 'owner' | 'mentions'>,
  input: IntakeNotificationInput,
  db?: Database
): void {
  const recipients = notificationRecipients(intake.owner, intake.mentions)
  if (recipients.length === 0) return
  createTrustedActivity(
    {
      module: 'collectes',
      targetRef: intake.id,
      type: 'collecte',
      subject: input.subject,
      content: input.content ?? null,
      details: input.details,
      author: 'systeme',
      recipients
    },
    db
  )
}

export function notifyImmediateIntakeSubmission(
  intake: Pick<IntakeRecord, 'id' | 'name' | 'owner' | 'mentions' | 'config'>,
  submission: SubmittedRowSummary,
  db?: Database
): void {
  if (intake.config.notifications.frequency !== 'immediate') return
  emitIntakeActivity(intake, buildSingleSubmissionInput(intake.name, submission), db)
}

function formatPeriodDate(iso: string, timeZone: string): string {
  return new Intl.DateTimeFormat('fr-FR', {
    timeZone,
    dateStyle: 'short',
    timeStyle: 'short'
  }).format(new Date(iso))
}

function readSingleSubmissionFromDb(
  db: Database,
  tableName: string,
  fields: readonly IntakeField[],
  rowId: string
): SubmittedRowSummary | null {
  const physical = quoteSqlIdent(intakeTableName(tableName))
  const selectCols = ['id', 'date_creation', ...intakeBusinessColumns(fields)]
    .map(quoteSqlIdent)
    .join(', ')
  const row = db
    .query<Record<string, unknown>, [string]>(
      `SELECT ${selectCols} FROM ${physical} WHERE id = ? LIMIT 1`
    )
    .get(rowId)
  if (!row) return null

  const orderedRefs: Array<{ champ: string; id_document: string; nom_fichier: string }> = []
  for (const field of fields) {
    if (field.type !== 'file') continue
    const col = intakeFieldColumnName(field.label)
    for (const ref of parseIntakeFileColumn(row[col])) {
      orderedRefs.push({ champ: col, id_document: ref.id_document, nom_fichier: ref.nom_fichier })
    }
  }

  let files: IntakeSubmittedFile[] = []
  if (orderedRefs.length > 0) {
    const placeholders = orderedRefs.map(() => '?').join(', ')
    const docs = db
      .query<
        { id_document: string; nom_fichier: string; type_mime: string; taille_octets: number },
        string[]
      >(
        `SELECT id_document, nom_fichier, type_mime, taille_octets
         FROM documents
         WHERE id_document IN (${placeholders})`
      )
      .all(...orderedRefs.map((ref) => ref.id_document))
    const byId = new Map(docs.map((doc) => [doc.id_document, doc]))
    files = orderedRefs.flatMap((ref) => {
      const doc = byId.get(ref.id_document)
      if (!doc) return []
      return [
        {
          id_document: doc.id_document,
          champ: ref.champ,
          nom_fichier: doc.nom_fichier,
          type_mime: doc.type_mime,
          taille_octets: doc.taille_octets
        }
      ]
    })
  }

  return {
    id: String(row['id']),
    dateCreation: String(row['date_creation']),
    values: buildSubmissionActivityValues(String(row['id']), fields, row),
    files
  }
}

type DigestIntakeRow = {
  id: string
  name: string
  table_name: string
  created_by: string
  mentions: string
  payload: string
  published_at: string
  closed_at: string | null
  last_notified_at: string | null
}

/**
 * Minute cron job (`* * * * *`) emitting scheduled intake notification digests.
 * Uses persisted `next_notify_at` (same recurrence engine as automations) and advances
 * strictly to `nextMinuteBoundary(now)` so a slot never fires twice.
 */
export function runDueIntakeDigests(now: Date = new Date()): number {
  const zone = timezone()
  const nowIso = now.toISOString()
  using db = openDatastore()
  let emitted = 0

  const candidateIds = db
    .query<{ id: string }, [string]>(
      `SELECT id FROM intakes
       WHERE published_at IS NOT NULL
         AND next_notify_at IS NOT NULL
         AND next_notify_at <= ?`
    )
    .all(nowIso)
    .map((row) => row.id)

  for (const intakeId of candidateIds) {
    try {
      const didEmit = db
        .transaction(() => {
          const row = db
            .query<DigestIntakeRow, [string, string]>(
              `SELECT id, name, table_name, created_by, mentions, payload, published_at, closed_at, last_notified_at
               FROM intakes
               WHERE id = ?
                 AND published_at IS NOT NULL
                 AND next_notify_at IS NOT NULL
                 AND next_notify_at <= ?
               LIMIT 1`
            )
            .get(intakeId, nowIso)
          if (!row) return false

          const config = parseStoredIntakeConfig(row.payload)
          const notif = config.notifications
          if (!isRecurrenceSchedule(notif)) {
            db.run('UPDATE intakes SET next_notify_at = NULL WHERE id = ?', [row.id])
            return false
          }

          const nextNotifyAt =
            row.closed_at !== null
              ? null
              : computeNextOccurrence(notif, zone, nextMinuteBoundary(now))

          const cursor = row.last_notified_at ?? row.published_at
          const physical = quoteSqlIdent(intakeTableName(row.table_name))
          const stats = db
            .query<
              {
                count: number
                first_at: string | null
                last_at: string | null
                single_id: string | null
              },
              [string]
            >(
              `SELECT COUNT(*) AS count,
                      MIN(date_creation) AS first_at,
                      MAX(date_creation) AS last_at,
                      MIN(id) AS single_id
               FROM ${physical}
               WHERE date_creation > ?`
            )
            .get(cursor)

          const count = stats?.count ?? 0
          if (count === 0 || !stats?.last_at) {
            db.run('UPDATE intakes SET next_notify_at = ? WHERE id = ?', [nextNotifyAt, row.id])
            return false
          }

          const nextCursor = stats.last_at > nowIso ? stats.last_at : nowIso
          const intakeRef = {
            id: row.id,
            owner: row.created_by,
            mentions: parseMentionsJson(row.mentions)
          }

          let payload: IntakeNotificationInput | null
          if (count === 1 && stats.single_id) {
            const single = readSingleSubmissionFromDb(
              db,
              row.table_name,
              config.form.fields,
              stats.single_id
            )
            payload = single ? buildSingleSubmissionInput(row.name, single) : null
          } else {
            payload = {
              subject: row.name,
              content: `${count} nouvelles réponses reçues sur le formulaire « ${row.name} ».`,
              details: {
                valeurs: {
                  'Nouvelles réponses': count,
                  Période: `${formatPeriodDate(stats.first_at ?? cursor, zone)} → ${formatPeriodDate(stats.last_at, zone)}`
                }
              }
            }
          }

          if (payload) emitIntakeActivity(intakeRef, payload, db)
          db.run('UPDATE intakes SET last_notified_at = ?, next_notify_at = ? WHERE id = ?', [
            nextCursor,
            nextNotifyAt,
            row.id
          ])
          return payload !== null
        })
        .immediate()
      if (didEmit) emitted += 1
    } catch (error) {
      console.error(`[intakes.digest] failed for ${intakeId}`, error)
    }
  }

  return emitted
}
