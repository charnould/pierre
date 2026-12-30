import { Database } from 'bun:sqlite'

import { closeReadonlyDatastore, openDatastore } from '../datastore-db'
import baselineSql from './000.sql' with { type: 'text' }

export type DatastoreMigration = {
  version: number
  name: string
  sql: string
}

export const APP_MIGRATIONS: readonly DatastoreMigration[] = [
  { version: 1, name: 'baseline', sql: baselineSql }
]

const SCHEMA_MIGRATIONS_SQL = `
  CREATE TABLE schema_migrations (
    version INTEGER PRIMARY KEY,
    name TEXT NOT NULL,
    applied_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ', 'now'))
  ) STRICT
`

const MANUAL_REPAIR = 'Add a migration or delete the datastore file manually.'

export class DatastoreVersionError extends Error {
  constructor(current: number, supported: number) {
    super(`Datastore schema version ${current} is newer than supported version ${supported}`)
    this.name = 'DatastoreVersionError'
  }
}

function validateMigrations(migrations: readonly DatastoreMigration[]): void {
  for (const [index, migration] of migrations.entries()) {
    const expected = index + 1
    if (migration.version !== expected) {
      throw new Error(`Datastore migrations must be ordered and contiguous; expected ${expected}`)
    }
  }
}

function runMigration(db: Database, migration: DatastoreMigration): void {
  db.run('BEGIN IMMEDIATE')
  try {
    db.run(migration.sql)
    db.run('INSERT INTO schema_migrations (version, name) VALUES (?, ?)', [
      migration.version,
      migration.name
    ])
    db.run('COMMIT')
  } catch (error) {
    db.run('ROLLBACK')
    throw error
  }
}

function apply(db: Database, migrations: readonly DatastoreMigration[]): number[] {
  for (const migration of migrations) runMigration(db, migration)
  return migrations.map((migration) => migration.version)
}

function recreateMissingTables(db: Database, migrations: readonly DatastoreMigration[]): void {
  const reference = new Database(':memory:')
  try {
    for (const migration of migrations) reference.run(migration.sql)
    const expected = reference
      .query<{ name: string; sql: string }, []>(
        `SELECT name, sql FROM sqlite_master
         WHERE type = 'table' AND name NOT LIKE 'sqlite_%' AND sql IS NOT NULL`
      )
      .all()
    const existing = new Set(
      db
        .query<{ name: string }, []>(
          `SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%'`
        )
        .all()
        .map((row) => row.name)
    )
    const missing = expected.filter((table) => !existing.has(table.name))
    if (missing.length === 0) return
    const placeholders = missing.map(() => '?').join(', ')
    const dependents = reference
      .query<{ sql: string }, string[]>(
        `SELECT sql FROM sqlite_master
         WHERE type IN ('index', 'trigger')
           AND tbl_name IN (${placeholders})
           AND sql IS NOT NULL
         ORDER BY CASE type WHEN 'index' THEN 0 ELSE 1 END`
      )
      .all(...missing.map((table) => table.name))
    db.run('BEGIN IMMEDIATE')
    try {
      for (const table of missing) db.run(table.sql)
      for (const item of dependents) db.run(item.sql)
      db.run('COMMIT')
    } catch (error) {
      db.run('ROLLBACK')
      throw error
    }
  } finally {
    reference.close()
  }
}

function bootstrap(path: string, migrations: readonly DatastoreMigration[]): number[] {
  const db = openDatastore({ path, create: true })
  try {
    db.run('PRAGMA journal_mode = WAL')
    db.run(SCHEMA_MIGRATIONS_SQL)
    return apply(db, migrations)
  } finally {
    db.close()
  }
}

function openExisting(path: string): Database {
  try {
    return openDatastore({ path })
  } catch (error) {
    throw new Error(`Datastore is unreadable. ${MANUAL_REPAIR}`, {
      cause: error
    })
  }
}

function appliedVersion(db: Database, migrations: readonly DatastoreMigration[]): number {
  let applied: Array<{ version: number; name: string }>
  try {
    applied = db
      .query<{ version: number; name: string }, []>(
        'SELECT version, name FROM schema_migrations ORDER BY version'
      )
      .all()
  } catch (error) {
    throw new Error(`Datastore schema_migrations is missing or unreadable. ${MANUAL_REPAIR}`, {
      cause: error
    })
  }

  const current = applied.at(-1)?.version ?? 0
  if (current > migrations.length) throw new DatastoreVersionError(current, migrations.length)

  if (
    applied.length !== current ||
    !applied.every(
      (entry, index) => entry.version === index + 1 && entry.name === migrations[index]?.name
    )
  ) {
    throw new Error(`Datastore schema_migrations does not match APP_MIGRATIONS. ${MANUAL_REPAIR}`)
  }

  return current
}

const OBSOLETE_TABLES = [
  'account',
  'activities',
  'carl_qualifications',
  'cases',
  'session',
  'suivi_dossiers',
  'activity_mentions',
  'activity_user_states',
  'communication_deliveries',
  'setup',
  'telemetry_events',
  'comptes',
  'travaux',
  'verification'
] as const

const REQUIRED_TABLES = [
  'activites',
  'documents',
  'lease_balances',
  'model_qualifications',
  'otto_tokens',
  'sessions',
  'settings',
  'telemetry'
] as const

const REQUIRED_INDEXES = [
  'idx_users_login',
  'idx_sessions_user',
  'idx_sessions_expires',
  'idx_activites_dossier',
  'idx_activites_changements',
  'idx_activites_bail',
  'idx_activites_lot',
  'idx_activites_ouvertes',
  'idx_activites_dossier_impayes_actif',
  'idx_activites_fournisseur',
  'idx_activites_idempotence',
  'idx_activites_modifie_le',
  'idx_documents_dossier',
  'idx_documents_valides_modifie',
  'idx_model_qualifications_date',
  'idx_telemetry_created_at'
] as const

function hasColumn(db: Database, table: string, column: string): boolean {
  return db
    .query<{ name: string }, []>(`PRAGMA table_info("${table}")`)
    .all()
    .some((row) => row.name === column)
}

function assertNoObsoleteTables(db: Database): void {
  const tables = new Set(
    db
      .query<{ name: string }, []>(`SELECT name FROM sqlite_master WHERE type = 'table'`)
      .all()
      .map((row) => row.name)
  )
  const obsolete = OBSOLETE_TABLES.filter((name) => tables.has(name))
  if (obsolete.length > 0) {
    throw new Error('Datastore schema is outdated. Delete datastore.sqlite and restart.')
  }
}

function assertCurrentSchemaBaseline(db: Database): void {
  const tables = new Set(
    db
      .query<{ name: string }, []>(`SELECT name FROM sqlite_master WHERE type = 'table'`)
      .all()
      .map((row) => row.name)
  )
  const indexes = new Set(
    db
      .query<{ name: string }, []>(`SELECT name FROM sqlite_master WHERE type = 'index'`)
      .all()
      .map((row) => row.name)
  )
  const missingTables = REQUIRED_TABLES.filter((name) => !tables.has(name))
  const missingIndexes = REQUIRED_INDEXES.filter((name) => !indexes.has(name))
  if (
    missingTables.length > 0 ||
    missingIndexes.length > 0 ||
    !hasColumn(db, 'users', 'password_hash') ||
    hasColumn(db, 'users', 'chatbot_ids') ||
    hasColumn(db, 'user_profiles', 'chatbot_ids') ||
    !hasColumn(db, 'conversations', 'owner_key') ||
    !hasColumn(db, 'activites', 'id_activite') ||
    !hasColumn(db, 'activites', 'module') ||
    !hasColumn(db, 'activites', 'modifie_le') ||
    !hasColumn(db, 'activites', 'details') ||
    !hasColumn(db, 'activites', 'technique') ||
    hasColumn(db, 'activites', 'rattachement') ||
    !hasColumn(db, 'model_qualifications', 'date_heure') ||
    !hasColumn(db, 'lease_balances', 'id_bail')
  ) {
    throw new Error('Datastore schema is outdated. Delete datastore.sqlite and restart.')
  }
}

function repairBaselineConstraints(db: Database): void {
  const llmRuns = db
    .query<{ sql: string | null }, []>(
      `SELECT sql FROM sqlite_master WHERE type = 'table' AND name = 'llm_runs'`
    )
    .get()
  const needsLlmRunsRepair = Boolean(llmRuns?.sql && !llmRuns.sql.includes("'mention'"))

  const hasKnowledgeRecords =
    db
      .query<{ n: number }, []>(
        `SELECT COUNT(*) AS n FROM sqlite_master WHERE type = 'table' AND name = 'knowledge_records'`
      )
      .get()?.n === 1
  const staleMentionSources = hasKnowledgeRecords
    ? db
        .query<{ id: string; payload: string }, []>(
          `SELECT id, payload FROM knowledge_records
           WHERE kind = 'source'
             AND EXISTS (
               SELECT 1 FROM json_each(json_extract(payload, '$.profile_ids'))
               WHERE value = 'mention'
             )`
        )
        .all()
    : []

  if (!needsLlmRunsRepair && staleMentionSources.length === 0) return

  db.run('BEGIN IMMEDIATE')
  try {
    if (needsLlmRunsRepair) {
      db.run(`CREATE TABLE llm_runs_next (
        id TEXT PRIMARY KEY NOT NULL,
        started_at TEXT NOT NULL,
        operation TEXT NOT NULL CHECK (operation IN ('chat', 'workflow', 'automation', 'mention')),
        status TEXT NOT NULL CHECK (status IN ('success', 'error', 'aborted', 'timeout')),
        duration_ms INTEGER NOT NULL,
        tokens_total INTEGER,
        payload TEXT NOT NULL CHECK (json_valid(payload) AND json_type(payload) = 'object')
      ) STRICT`)
      db.run(
        `INSERT INTO llm_runs_next (id, started_at, operation, status, duration_ms, tokens_total, payload)
         SELECT id, started_at, operation, status, duration_ms, tokens_total, payload FROM llm_runs`
      )
      db.run('DROP TABLE llm_runs')
      db.run('ALTER TABLE llm_runs_next RENAME TO llm_runs')
      db.run(
        'CREATE INDEX idx_llm_runs_started_at ON llm_runs (started_at DESC, operation, tokens_total)'
      )
    }
    for (const row of staleMentionSources) {
      const parsed = JSON.parse(row.payload) as { profile_ids?: unknown }
      if (!Array.isArray(parsed.profile_ids)) continue
      parsed.profile_ids = parsed.profile_ids.filter((id) => id !== 'mention')
      db.run('UPDATE knowledge_records SET payload = ? WHERE id = ?', [
        JSON.stringify(parsed),
        row.id
      ])
    }
    db.run('COMMIT')
  } catch (error) {
    db.run('ROLLBACK')
    throw error
  }
}

export async function migrateDatastore(
  path: string,
  migrations: readonly DatastoreMigration[] = APP_MIGRATIONS
): Promise<readonly number[]> {
  validateMigrations(migrations)
  closeReadonlyDatastore(path)
  if (!(await Bun.file(path).exists())) return bootstrap(path, migrations)

  const db = openExisting(path)
  try {
    const current = appliedVersion(db, migrations)
    const isCurrentBaseline = migrations[0]?.sql === baselineSql
    if (isCurrentBaseline && current > 0) assertNoObsoleteTables(db)
    const applied = apply(db, migrations.slice(current))
    recreateMissingTables(db, migrations)
    if (isCurrentBaseline) {
      repairBaselineConstraints(db)
      assertCurrentSchemaBaseline(db)
    }
    return applied
  } finally {
    db.close()
  }
}
