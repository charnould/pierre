import { Database } from 'bun:sqlite'

import {
  type CreateIntakeBody,
  INTAKE_MAX_LOGO_BYTES,
  type IntakeConfig,
  type IntakeNotificationSchedule,
  type IntakeRecord,
  intakeStatusFromDates,
  intakeTableName,
  isIntakeInputField,
  type PatchIntakeBody,
  validateIntakeTableName,
  validateTransparentPng
} from '../../../shared/intakes'
import { pngTooLargeMessage } from '../../../shared/png'
import { isRecurrenceSchedule } from '../../../shared/schedule'
import {
  canManageCollaboratorResource,
  canonicalMentions,
  canSeeCollaboratorResource,
  type CollaboratorActor,
  normalizeCollaboratorPrincipal,
  parseMentionsJson
} from '../collaborator-access'
import { openDatastore } from '../datastore-db'
import { computeNextOccurrence } from '../schedule'
import { timezone } from '../setup-store'
import { IntakesError } from './errors'
import {
  removeIntakeKnowledgeInDb,
  syncIntakeKnowledgeRowInDb,
  triggerIntakeKnowledgeRebuild
} from './knowledge'
import {
  diffPublishedIntakeFields,
  fieldsToColumnTypes,
  IntakeConfigSchema,
  parseColumnTypesJson,
  parseStoredIntakeConfig
} from './schemas'
import {
  addIntakeColumns,
  createIntakeTable,
  intakeTableExists,
  intakeTableStats,
  quoteSqlIdent
} from './table'

export const INTAKE_META_COLUMNS =
  'id, name, description, table_name, is_published, created_by, mentions, token, payload, column_types, created_at, published_at, closed_at, last_notified_at, next_notify_at, logo_version'

export type IntakeDbRow = {
  id: string
  name: string
  description: string
  table_name: string
  is_published: number
  created_by: string
  mentions: string
  token: string | null
  payload: string
  column_types: string
  created_at: string
  published_at: string | null
  closed_at: string | null
  last_notified_at: string | null
  next_notify_at: string | null
  logo_version: string | null
}

const MAX_LOGO_BASE64_LENGTH = Math.ceil((INTAKE_MAX_LOGO_BYTES * 4) / 3) + 64

function decodeAndValidateLogo(raw: string): {
  bytes: Uint8Array
  version: string
} {
  const trimmed = raw.trim()
  if (trimmed.length > MAX_LOGO_BASE64_LENGTH) {
    throw new IntakesError(pngTooLargeMessage(INTAKE_MAX_LOGO_BYTES), 'invalid')
  }
  let bytes: Uint8Array
  try {
    bytes = Uint8Array.fromBase64(trimmed)
  } catch {
    throw new IntakesError('Le logo doit être encodé en base64 valide.', 'invalid')
  }
  const checked = validateTransparentPng(bytes)
  if (!checked.ok) {
    throw new IntakesError(checked.message, 'invalid')
  }
  const version = new Bun.CryptoHasher('sha256').update(bytes).digest('hex').slice(0, 12)
  return { bytes, version }
}

function computeIntakeNextNotifyAt(
  notifications: IntakeNotificationSchedule,
  now: Date
): string | null {
  return isRecurrenceSchedule(notifications)
    ? computeNextOccurrence(notifications, timezone(), now)
    : null
}

export type PublicIntake = Pick<
  IntakeRecord,
  'id' | 'name' | 'description' | 'tableName' | 'token' | 'config' | 'logoVersion'
>

export function getIntakeRowById(db: Database, id: string): IntakeDbRow | null {
  return (
    db
      .query<IntakeDbRow, [string]>(
        `SELECT ${INTAKE_META_COLUMNS} FROM intakes WHERE id = ? LIMIT 1`
      )
      .get(id) ?? null
  )
}

function rowToRecord(db: Database, row: IntakeDbRow): IntakeRecord {
  const config = parseStoredIntakeConfig(row.payload)
  const published = row.published_at !== null
  const stats = published
    ? intakeTableStats(db, row.table_name)
    : { count: 0, lastSubmissionAt: null }
  const lockedColumns = published ? Object.keys(parseColumnTypesJson(row.column_types)) : []
  return {
    id: row.id,
    name: row.name,
    description: row.description,
    tableName: row.table_name,
    publishToKnowledge: row.is_published === 1,
    owner: row.created_by,
    mentions: parseMentionsJson(row.mentions),
    token: row.token,
    config,
    status: intakeStatusFromDates(row.published_at, row.closed_at),
    createdAt: row.created_at,
    publishedAt: row.published_at,
    closedAt: row.closed_at,
    lastNotifiedAt: row.last_notified_at,
    nextNotifyAt: row.next_notify_at,
    submissionCount: stats.count,
    lastSubmissionAt: stats.lastSubmissionAt,
    lockedColumns,
    logoVersion: row.logo_version
  }
}

function requireManagedRow(db: Database, id: string, actor: CollaboratorActor): IntakeDbRow {
  const row = getIntakeRowById(db, id)
  if (!row) throw new IntakesError('Collecte introuvable', 'not_found')
  const mentions = parseMentionsJson(row.mentions)
  if (!canSeeCollaboratorResource(row.created_by, mentions, actor)) {
    throw new IntakesError('Collecte introuvable', 'not_found')
  }
  if (!canManageCollaboratorResource(row.created_by, actor)) {
    throw new IntakesError('Action réservée au créateur ou à un administrateur', 'forbidden')
  }
  return row
}

function withManagedIntake<T>(
  id: string,
  actor: CollaboratorActor,
  fn: (db: Database, existing: IntakeDbRow) => T
): T {
  using db = openDatastore()
  return db
    .transaction(() => {
      const existing = requireManagedRow(db, id, actor)
      return fn(db, existing)
    })
    .immediate()
}

function assertTableNameFreeInDb(db: Database, tableName: string, ignoreId?: string): void {
  const existing = db
    .query<{ id: string }, [string]>('SELECT id FROM intakes WHERE table_name = ? LIMIT 1')
    .get(tableName)
  if (existing && existing.id !== ignoreId) {
    throw new IntakesError(`Le nom de table « ${tableName} » est déjà utilisé`, 'conflict')
  }
}

export function listIntakes(actor: CollaboratorActor): IntakeRecord[] {
  using db = openDatastore({ readonly: true })
  return db
    .query<IntakeDbRow, []>(`SELECT ${INTAKE_META_COLUMNS} FROM intakes ORDER BY created_at DESC`)
    .all()
    .filter((row) =>
      canSeeCollaboratorResource(row.created_by, parseMentionsJson(row.mentions), actor)
    )
    .map((row) => rowToRecord(db, row))
}

export function getIntake(id: string, actor: CollaboratorActor): IntakeRecord | null {
  using db = openDatastore({ readonly: true })
  const row = getIntakeRowById(db, id)
  if (!row || !canSeeCollaboratorResource(row.created_by, parseMentionsJson(row.mentions), actor)) {
    return null
  }
  return rowToRecord(db, row)
}

export function getIntakeLogo(
  id: string,
  actor: CollaboratorActor
): { bytes: Uint8Array; version: string } | null {
  using db = openDatastore({ readonly: true })
  const row = db
    .query<
      {
        created_by: string
        mentions: string
        logo: Uint8Array | null
        logo_version: string | null
      },
      [string]
    >('SELECT created_by, mentions, logo, logo_version FROM intakes WHERE id = ? LIMIT 1')
    .get(id)
  if (!row || !canSeeCollaboratorResource(row.created_by, parseMentionsJson(row.mentions), actor)) {
    return null
  }
  if (!row.logo || !row.logo_version) return null
  return { bytes: row.logo, version: row.logo_version }
}

/** Public lookup: returns only fields needed to render and validate an open public intake. */
export function getActiveIntakeByToken(token: string): PublicIntake | null {
  const trimmed = token.trim()
  if (!trimmed) return null
  using db = openDatastore({ readonly: true })
  const row = db
    .query<
      Pick<
        IntakeDbRow,
        'id' | 'name' | 'description' | 'table_name' | 'token' | 'payload' | 'logo_version'
      >,
      [string]
    >(
      `SELECT id, name, description, table_name, token, payload, logo_version FROM intakes
       WHERE token = ? AND published_at IS NOT NULL AND closed_at IS NULL
       LIMIT 1`
    )
    .get(trimmed)
  if (!row) return null
  return {
    id: row.id,
    name: row.name,
    description: row.description,
    tableName: row.table_name,
    token: row.token,
    config: parseStoredIntakeConfig(row.payload),
    logoVersion: row.logo_version
  }
}

export function getActiveIntakeLogoByToken(
  token: string
): { bytes: Uint8Array; version: string } | null {
  const trimmed = token.trim()
  if (!trimmed) return null
  using db = openDatastore({ readonly: true })
  const row = db
    .query<{ logo: Uint8Array | null; logo_version: string | null }, [string]>(
      `SELECT logo, logo_version FROM intakes
       WHERE token = ? AND published_at IS NOT NULL AND closed_at IS NULL
       LIMIT 1`
    )
    .get(trimmed)
  if (!row?.logo || !row.logo_version) return null
  return { bytes: row.logo, version: row.logo_version }
}

export function createIntake(owner: string, body: CreateIntakeBody): IntakeRecord {
  const tableName = validateIntakeTableName(body.tableName)
  if (!tableName) {
    throw new IntakesError('Nom de table invalide ou réservé', 'invalid')
  }
  const config = IntakeConfigSchema.parse(body.config)
  const decodedLogo = typeof body.logo === 'string' ? decodeAndValidateLogo(body.logo) : null
  const canonicalOwner = normalizeCollaboratorPrincipal(owner)
  const id = Bun.randomUUIDv7()
  const createdAt = new Date().toISOString()

  using db = openDatastore()
  return db
    .transaction(() => {
      assertTableNameFreeInDb(db, tableName)
      const mentions = canonicalMentions(
        db,
        body.mentions ?? [],
        (message) => new IntakesError(message, 'invalid')
      )
      const inserted = db
        .query<
          IntakeDbRow,
          [
            string,
            string,
            string,
            string,
            number,
            string,
            string,
            string,
            string,
            Uint8Array | null,
            string | null
          ]
        >(
          `INSERT INTO intakes (
             id, name, description, table_name, is_published,
             created_by, mentions, token, payload, created_at,
             published_at, closed_at, last_notified_at, next_notify_at,
             logo, logo_version
           ) VALUES (?, ?, ?, ?, ?, ?, ?, NULL, ?, ?, NULL, NULL, NULL, NULL, ?, ?)
           RETURNING ${INTAKE_META_COLUMNS}`
        )
        .get(
          id,
          body.name.trim(),
          (body.description ?? '').trim(),
          tableName,
          body.publishToKnowledge ? 1 : 0,
          canonicalOwner,
          JSON.stringify(mentions),
          JSON.stringify(config),
          createdAt,
          decodedLogo?.bytes ?? null,
          decodedLogo?.version ?? null
        )!
      return rowToRecord(db, inserted)
    })
    .immediate()
}

export function updateIntake(
  id: string,
  actor: CollaboratorActor,
  patch: PatchIntakeBody
): IntakeRecord {
  const logoChanged = patch.logo !== undefined

  const { record, rebuild } = withManagedIntake(id, actor, (db, existing) => {
    const decodedLogo = typeof patch.logo === 'string' ? decodeAndValidateLogo(patch.logo) : null
    const isPublished = existing.published_at !== null
    const prevConfig = parseStoredIntakeConfig(existing.payload)
    const existingColumnTypes = parseColumnTypesJson(existing.column_types)

    let tableName = existing.table_name
    if (patch.tableName !== undefined) {
      const normalized = validateIntakeTableName(patch.tableName)
      if (!normalized) throw new IntakesError('Nom de table invalide ou réservé', 'invalid')
      if (isPublished && normalized !== existing.table_name) {
        throw new IntakesError(
          'Le nom de la table SQLite ne peut plus être modifié après publication',
          'conflict'
        )
      }
      if (normalized !== existing.table_name) {
        assertTableNameFreeInDb(db, normalized, id)
        tableName = normalized
      }
    }

    const nextConfig: IntakeConfig =
      patch.config !== undefined ? IntakeConfigSchema.parse(patch.config) : prevConfig

    let addedFields: IntakeConfig['form']['fields'] = []
    if (isPublished && patch.config !== undefined) {
      if (!nextConfig.form.fields.some(isIntakeInputField)) {
        throw new IntakesError(
          'Une collecte publiée doit conserver au moins un champ saisissable',
          'invalid'
        )
      }
      const existingCols = new Set(Object.keys(existingColumnTypes))
      const diff = diffPublishedIntakeFields(prevConfig, nextConfig, existingCols)
      if ('error' in diff) throw new IntakesError(diff.error, 'conflict')
      addedFields = diff.addedFields
    }

    const nextPublishToKnowledge =
      patch.publishToKnowledge !== undefined
        ? patch.publishToKnowledge
        : existing.is_published === 1

    const nextMentions =
      patch.mentions !== undefined
        ? canonicalMentions(db, patch.mentions, (message) => new IntakesError(message, 'invalid'))
        : parseMentionsJson(existing.mentions)

    const now = new Date()
    const nowIso = now.toISOString()
    const wasRecurring = isRecurrenceSchedule(prevConfig.notifications)
    const isRecurring = isRecurrenceSchedule(nextConfig.notifications)
    const notifChanged =
      JSON.stringify(prevConfig.notifications) !== JSON.stringify(nextConfig.notifications)
    const nextLastNotifiedAt =
      isPublished && !wasRecurring && isRecurring ? nowIso : existing.last_notified_at

    let nextNotifyAt: string | null = null
    if (isPublished && isRecurring) {
      if (existing.closed_at === null) {
        nextNotifyAt =
          notifChanged || existing.next_notify_at === null
            ? computeIntakeNextNotifyAt(nextConfig.notifications, now)
            : existing.next_notify_at
      } else if (existing.next_notify_at !== null) {
        nextNotifyAt = notifChanged
          ? computeIntakeNextNotifyAt(nextConfig.notifications, now)
          : existing.next_notify_at
      }
    }

    let nextColumnTypes = existingColumnTypes
    if (isPublished && addedFields.length > 0) {
      addIntakeColumns(db, tableName, addedFields)
      nextColumnTypes = {
        ...existingColumnTypes,
        ...fieldsToColumnTypes(addedFields)
      }
    }

    const nextName = patch.name !== undefined ? patch.name.trim() : existing.name
    const nextDescription =
      patch.description !== undefined ? patch.description.trim() : existing.description

    if (logoChanged) {
      db.run('UPDATE intakes SET logo = ?, logo_version = ? WHERE id = ?', [
        decodedLogo?.bytes ?? null,
        decodedLogo?.version ?? null,
        id
      ])
    }

    const updated = db
      .query<
        IntakeDbRow,
        [
          string,
          string,
          string,
          number,
          string,
          string,
          string,
          string | null,
          string | null,
          string
        ]
      >(
        `UPDATE intakes
         SET name = ?, description = ?, table_name = ?, is_published = ?,
             mentions = ?, payload = ?, column_types = ?, last_notified_at = ?, next_notify_at = ?
         WHERE id = ?
         RETURNING ${INTAKE_META_COLUMNS}`
      )
      .get(
        nextName,
        nextDescription,
        tableName,
        nextPublishToKnowledge ? 1 : 0,
        JSON.stringify(nextMentions),
        JSON.stringify(nextConfig),
        JSON.stringify(nextColumnTypes),
        nextLastNotifiedAt,
        nextNotifyAt,
        id
      )!

    return {
      record: rowToRecord(db, updated),
      rebuild: isPublished ? syncIntakeKnowledgeRowInDb(db, updated) : ('none' as const)
    }
  })

  triggerIntakeKnowledgeRebuild(rebuild, actor.email)
  return record
}

export function publishIntake(id: string, actor: CollaboratorActor): IntakeRecord {
  return withManagedIntake(id, actor, (db, existing) => {
    if (existing.published_at !== null) {
      throw new IntakesError('Cette collecte est déjà publiée', 'conflict')
    }
    const config = parseStoredIntakeConfig(existing.payload)
    const columnTypes = fieldsToColumnTypes(config.form.fields)
    if (Object.keys(columnTypes).length === 0) {
      throw new IntakesError('Ajoutez au moins un champ saisissable avant de publier', 'invalid')
    }
    if (intakeTableExists(db, existing.table_name)) {
      throw new IntakesError(
        `La table SQLite « intake_${existing.table_name} » existe déjà`,
        'conflict'
      )
    }

    createIntakeTable(db, existing.table_name, config.form.fields)
    const token = crypto.randomUUID()
    const now = new Date()
    const nowIso = now.toISOString()
    const nextNotifyAt = computeIntakeNextNotifyAt(config.notifications, now)

    const published = db
      .query<IntakeDbRow, [string, string, string, string | null, string, string]>(
        `UPDATE intakes
         SET token = ?, published_at = ?, last_notified_at = ?, next_notify_at = ?, column_types = ?
         WHERE id = ?
         RETURNING ${INTAKE_META_COLUMNS}`
      )
      .get(token, nowIso, nowIso, nextNotifyAt, JSON.stringify(columnTypes), id)!

    if (published.is_published === 1) {
      syncIntakeKnowledgeRowInDb(db, published)
    }

    return rowToRecord(db, published)
  })
}

export function revokeIntake(id: string, actor: CollaboratorActor): IntakeRecord {
  return withManagedIntake(id, actor, (db, existing) => {
    if (existing.published_at === null) {
      throw new IntakesError('Impossible de révoquer une collecte en brouillon', 'conflict')
    }
    const updated = db
      .query<IntakeDbRow, [string, string]>(
        `UPDATE intakes SET token = ? WHERE id = ? RETURNING ${INTAKE_META_COLUMNS}`
      )
      .get(crypto.randomUUID(), id)!
    return rowToRecord(db, updated)
  })
}

export function closeIntake(id: string, actor: CollaboratorActor): IntakeRecord {
  return withManagedIntake(id, actor, (db, existing) => {
    if (existing.published_at === null) {
      throw new IntakesError('Impossible de clôturer une collecte en brouillon', 'conflict')
    }
    if (existing.closed_at !== null) {
      throw new IntakesError('Cette collecte est déjà clôturée', 'conflict')
    }
    const updated = db
      .query<IntakeDbRow, [string, string]>(
        `UPDATE intakes SET closed_at = ? WHERE id = ? RETURNING ${INTAKE_META_COLUMNS}`
      )
      .get(new Date().toISOString(), id)!
    return rowToRecord(db, updated)
  })
}

export function reopenIntake(id: string, actor: CollaboratorActor): IntakeRecord {
  return withManagedIntake(id, actor, (db, existing) => {
    if (existing.published_at === null || existing.closed_at === null) {
      throw new IntakesError('Cette collecte n’est pas clôturée', 'conflict')
    }
    const config = parseStoredIntakeConfig(existing.payload)
    const nextNotifyAt =
      existing.next_notify_at ?? computeIntakeNextNotifyAt(config.notifications, new Date())
    const updated = db
      .query<IntakeDbRow, [string | null, string]>(
        `UPDATE intakes SET closed_at = NULL, next_notify_at = ? WHERE id = ? RETURNING ${INTAKE_META_COLUMNS}`
      )
      .get(nextNotifyAt, id)!
    return rowToRecord(db, updated)
  })
}

export function purgeIntake(id: string, actor: CollaboratorActor): IntakeRecord {
  const { record, rebuild } = withManagedIntake(id, actor, (db, existing) => {
    if (existing.published_at === null) {
      throw new IntakesError('Impossible de purger une collecte en brouillon', 'conflict')
    }
    db.run(`DELETE FROM ${quoteSqlIdent(intakeTableName(existing.table_name))}`)
    const updated = db
      .query<IntakeDbRow, [string, string]>(
        `UPDATE intakes SET last_notified_at = ? WHERE id = ? RETURNING ${INTAKE_META_COLUMNS}`
      )
      .get(new Date().toISOString(), id)!
    return {
      record: rowToRecord(db, updated),
      rebuild:
        updated.is_published === 1 ? syncIntakeKnowledgeRowInDb(db, updated) : ('none' as const)
    }
  })

  triggerIntakeKnowledgeRebuild(rebuild, actor.email)
  return record
}

export function deleteIntake(id: string, actor: CollaboratorActor): void {
  const rebuild = withManagedIntake(id, actor, (db, existing) => {
    db.run(`DROP TABLE IF EXISTS ${quoteSqlIdent(intakeTableName(existing.table_name))}`)
    db.run('DELETE FROM intakes WHERE id = ?', [id])
    return removeIntakeKnowledgeInDb(db, existing.table_name)
  })

  triggerIntakeKnowledgeRebuild(rebuild, actor.email)
}
