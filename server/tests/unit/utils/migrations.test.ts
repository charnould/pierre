import { Database } from 'bun:sqlite'
import { afterEach, beforeEach, describe, expect, it } from 'bun:test'
import { mkdir, rm } from 'node:fs/promises'

import {
  APP_MIGRATIONS,
  type DatastoreMigration,
  DatastoreVersionError,
  migrateDatastore
} from '../../../utils/migrations'

const ROOT = 'datastores/_test_migrations'
const PATH = `${ROOT}/datastore.sqlite`

function open(): Database {
  return new Database(PATH)
}

function versions(db: Database): number[] {
  return db
    .query<{ version: number }, []>('SELECT version FROM schema_migrations ORDER BY version')
    .all()
    .map((row) => row.version)
}

const APP_VERSIONS = APP_MIGRATIONS.map((migration) => migration.version)

const futureMigration: DatastoreMigration = {
  version: APP_MIGRATIONS.length + 1,
  name: 'future-example',
  sql: 'CREATE TABLE future_records (id TEXT PRIMARY KEY, value TEXT NOT NULL)'
}

beforeEach(async () => {
  await mkdir(ROOT, { recursive: true })
})

afterEach(async () => {
  await rm(ROOT, { recursive: true, force: true })
})

describe('datastore migrations', () => {
  it('bootstraps the squashed baseline and auth tables', async () => {
    await migrateDatastore(PATH)

    using db = open()
    expect(
      db
        .query<{ version: number; name: string }, []>(
          'SELECT version, name FROM schema_migrations ORDER BY version'
        )
        .all()
    ).toEqual([{ version: 1, name: 'baseline' }])
    expect(
      db
        .query<{ n: number }, []>("SELECT COUNT(*) AS n FROM sqlite_master WHERE name = 'settings'")
        .get()?.n
    ).toBe(1)
    expect(
      db
        .query<{ n: number }, []>(
          "SELECT COUNT(*) AS n FROM sqlite_master WHERE name = 'model_qualifications'"
        )
        .get()?.n
    ).toBe(1)

    const tables = db
      .query<{ name: string }, []>(
        `SELECT name FROM sqlite_master
         WHERE type = 'table' AND name NOT LIKE 'sqlite_%'
         ORDER BY name`
      )
      .all()
      .map((row) => row.name)

    expect(tables).toEqual([
      'activites',
      'automations',
      'bulk_jobs',
      'bulk_operations',
      'contacts',
      'conversations',
      'documents',
      'intakes',
      'knowledge_records',
      'lease_balances',
      'llm_runs',
      'model_qualifications',
      'otto_tokens',
      'schema_migrations',
      'sessions',
      'settings',
      'telemetry',
      'user_profiles',
      'users'
    ])

    const explicitIndexes = db
      .query<{ name: string; sql: string }, []>(
        `SELECT name, sql FROM sqlite_master
         WHERE type = 'index' AND sql IS NOT NULL
         ORDER BY name`
      )
      .all()
    expect(explicitIndexes.map((row) => row.name)).toEqual([
      'idx_activites_bail',
      'idx_activites_changements',
      'idx_activites_dossier',
      'idx_activites_dossier_impayes_actif',
      'idx_activites_fournisseur',
      'idx_activites_idempotence',
      'idx_activites_lot',
      'idx_activites_modifie_le',
      'idx_activites_outbound_recent',
      'idx_activites_ouvertes',
      'idx_activites_technique',
      'idx_bulk_jobs_activity',
      'idx_bulk_jobs_due',
      'idx_bulk_jobs_operation',
      'idx_conversations_updated_at',
      'idx_documents_dossier',
      'idx_documents_valides_modifie',
      'idx_knowledge_records_source_sheet',
      'idx_lease_balances_debt',
      'idx_llm_runs_started_at',
      'idx_sessions_expires',
      'idx_sessions_user',
      'idx_telemetry_created_at',
      'idx_users_login'
    ])
    for (const row of explicitIndexes) {
      if (row.name.startsWith('idx_activites_')) {
        expect(row.sql.toLowerCase()).not.toContain('json_extract')
      }
    }

    const triggers = db
      .query<{ name: string }, []>(`SELECT name FROM sqlite_master WHERE type = 'trigger'`)
      .all()
    expect(triggers).toEqual([])

    expect(
      db
        .query<{ name: string }, []>('PRAGMA table_info(conversations)')
        .all()
        .map(({ name }) => name)
    ).toEqual([
      'id',
      'config_id',
      'user_email',
      'owner_key',
      'started_at',
      'updated_at',
      'messages',
      'review'
    ])
    expect(
      db
        .query<{ name: string }, []>('PRAGMA table_info(knowledge_records)')
        .all()
        .map(({ name }) => name)
    ).toEqual(['id', 'kind', 'created_at', 'updated_at', 'payload', 'content'])
    expect(
      db
        .query<{ name: string }, []>('PRAGMA table_info(user_profiles)')
        .all()
        .map(({ name }) => name)
    ).toEqual(['id', 'name', 'module_ids'])
    expect(
      db
        .query<{ name: string }, []>('PRAGMA table_info(users)')
        .all()
        .map(({ name }) => name)
    ).toEqual([
      'id',
      'email',
      'password_hash',
      'role',
      'module_ids',
      'profile_id',
      'preferences',
      'avatar',
      'avatar_version',
      'created_at',
      'updated_at'
    ])
    expect(
      db
        .query<{ name: string }, []>('PRAGMA table_info(activites)')
        .all()
        .map(({ name }) => name)
    ).toEqual([
      'id_activite',
      'id_fil',
      'module',
      'type',
      'id_dossier',
      'id_bail',
      'id_lot',
      'id_reclamation',
      'id_client',
      'date_heure',
      'modifie_le',
      'echeance_le',
      'auteur',
      'canal',
      'statut',
      'objet',
      'contenu',
      'details',
      'cle_idempotence',
      'reference_fournisseur',
      'technique'
    ])
  })

  it('fails without deleting an existing database that has no schema_migrations', async () => {
    const obsolete = open()
    obsolete.run('CREATE TABLE obsolete_data (value TEXT)')
    obsolete.run("INSERT INTO obsolete_data VALUES ('kept')")
    obsolete.close()

    await expect(migrateDatastore(PATH)).rejects.toThrow(/schema_migrations/)

    using db = open()
    expect(db.query<{ n: number }, []>('SELECT COUNT(*) AS n FROM obsolete_data').get()?.n).toBe(1)
  })

  it('does not rebuild a hand-dropped optional application index', async () => {
    await migrateDatastore(PATH)
    const damaged = open()
    damaged.run('DROP INDEX idx_conversations_updated_at')
    damaged.close()

    await migrateDatastore(PATH)

    using db = open()
    expect(
      db
        .query<{ n: number }, []>(
          `SELECT COUNT(*) AS n FROM sqlite_master
           WHERE type = 'index' AND name = 'idx_conversations_updated_at'`
        )
        .get()?.n
    ).toBe(0)
    expect(versions(db)).toEqual(APP_VERSIONS)
  })

  it('fails without rewriting a file that is not SQLite', async () => {
    await Bun.write(PATH, 'not a sqlite database')

    await expect(migrateDatastore(PATH)).rejects.toThrow()
    expect(await Bun.file(PATH).text()).toBe('not a sqlite database')
  })

  it('preserves users and declared mirror tables when idempotent', async () => {
    await migrateDatastore(PATH)
    const seeded = open()
    seeded.run(
      `INSERT INTO users
         (id, email, password_hash, role, created_at, updated_at)
       VALUES ('user-1', 'kept@example.com', 'hash', 'admin', '2026-01-01T00:00:00Z', '2026-01-01T00:00:00Z')`
    )
    seeded.run('CREATE TABLE reclamations (id_reclamation TEXT, id_bail TEXT)')
    seeded.run('CREATE INDEX idx_reclamations_dynamic ON reclamations (id_reclamation)')
    seeded.run("INSERT INTO reclamations VALUES ('REQ-1', 'LOC-1')")
    seeded.close()

    await migrateDatastore(PATH)

    using db = open()
    expect(db.query<{ n: number }, []>('SELECT COUNT(*) AS n FROM users').get()?.n).toBe(1)
    expect(db.query<{ n: number }, []>('SELECT COUNT(*) AS n FROM reclamations').get()?.n).toBe(1)
    expect(
      db
        .query<{ n: number }, []>(
          "SELECT COUNT(*) AS n FROM sqlite_master WHERE name = 'idx_reclamations_dynamic'"
        )
        .get()?.n
    ).toBe(1)
    expect(versions(db)).toEqual(APP_VERSIONS)
  })

  it('applies ordered pending migrations to the baseline database', async () => {
    await migrateDatastore(PATH)
    await migrateDatastore(PATH, [...APP_MIGRATIONS, futureMigration])

    using db = open()
    expect(versions(db)).toEqual([...APP_VERSIONS, futureMigration.version])
    db.run("INSERT INTO future_records VALUES ('future-1', 'ok')")
  })

  it('rolls back both schema and ledger writes when a migration fails', async () => {
    await migrateDatastore(PATH)
    const failing: DatastoreMigration = {
      version: APP_MIGRATIONS.length + 1,
      name: 'failing-example',
      sql: `
        CREATE TABLE half_created (id TEXT PRIMARY KEY);
        INSERT INTO missing_table VALUES ('fail');
      `
    }

    await expect(migrateDatastore(PATH, [...APP_MIGRATIONS, failing])).rejects.toThrow()

    using db = open()
    expect(versions(db)).toEqual(APP_VERSIONS)
    expect(
      db
        .query<{ n: number }, []>(
          `SELECT COUNT(*) AS n FROM sqlite_master WHERE name = 'half_created'`
        )
        .get()?.n
    ).toBe(0)
  })

  it('fails without resetting when the database version is ahead', async () => {
    await migrateDatastore(PATH, [...APP_MIGRATIONS, futureMigration])

    await expect(migrateDatastore(PATH)).rejects.toBeInstanceOf(DatastoreVersionError)

    using db = open()
    expect(versions(db)).toEqual([...APP_VERSIONS, futureMigration.version])
    expect(
      db
        .query<{ n: number }, []>(
          `SELECT COUNT(*) AS n FROM sqlite_master WHERE name = 'future_records'`
        )
        .get()?.n
    ).toBe(1)
  })

  it('recreates dropped application tables at the latest schema with indexes', async () => {
    const withColumn: DatastoreMigration = {
      version: APP_MIGRATIONS.length + 1,
      name: 'conversations-tag',
      sql: 'ALTER TABLE conversations ADD COLUMN tag TEXT'
    }
    const migrations = [...APP_MIGRATIONS, withColumn]
    await migrateDatastore(PATH, migrations)

    const seeded = open()
    seeded.run(
      `INSERT INTO users
         (id, email, password_hash, role, created_at, updated_at)
       VALUES ('u-1', 'kept@example.com', 'hash', 'admin', '2026-01-01T00:00:00Z', '2026-01-01T00:00:00Z')`
    )
    seeded.run('PRAGMA foreign_keys = OFF')
    seeded.run('DROP TABLE activites')
    seeded.run('DROP TABLE bulk_jobs')
    seeded.run('DROP TABLE conversations')
    seeded.run('DROP TABLE llm_runs')
    seeded.close()

    await migrateDatastore(PATH, migrations)

    using db = open()
    expect(db.query<{ n: number }, []>('SELECT COUNT(*) AS n FROM users').get()?.n).toBe(1)
    expect(
      db
        .query<{ name: string }, []>('PRAGMA table_info(conversations)')
        .all()
        .map((row) => row.name)
    ).toContain('tag')
    const recreated = db
      .query<{ name: string }, []>(
        `SELECT name FROM sqlite_master
         WHERE name IN (
           'activites',
           'bulk_jobs',
           'conversations',
           'llm_runs',
           'idx_activites_bail',
           'idx_activites_changements',
           'idx_activites_dossier',
           'idx_activites_dossier_impayes_actif',
           'idx_activites_fournisseur',
           'idx_activites_idempotence',
           'idx_activites_lot',
           'idx_activites_outbound_recent',
           'idx_activites_ouvertes',
           'idx_bulk_jobs_activity',
           'idx_bulk_jobs_due',
           'idx_bulk_jobs_operation',
           'idx_conversations_updated_at',
           'idx_llm_runs_started_at'
         )
         ORDER BY name`
      )
      .all()
      .map((row) => row.name)
    expect(recreated).toEqual([
      'activites',
      'bulk_jobs',
      'conversations',
      'idx_activites_bail',
      'idx_activites_changements',
      'idx_activites_dossier',
      'idx_activites_dossier_impayes_actif',
      'idx_activites_fournisseur',
      'idx_activites_idempotence',
      'idx_activites_lot',
      'idx_activites_outbound_recent',
      'idx_activites_ouvertes',
      'idx_bulk_jobs_activity',
      'idx_bulk_jobs_due',
      'idx_bulk_jobs_operation',
      'idx_conversations_updated_at',
      'idx_llm_runs_started_at',
      'llm_runs'
    ])
  })

  it('rejects an obsolete datastore before mutating it', async () => {
    const legacy = open()
    legacy.run('CREATE TABLE schema_migrations (version INTEGER PRIMARY KEY, name TEXT NOT NULL)')
    legacy.run("INSERT INTO schema_migrations VALUES (1, 'baseline')")
    legacy.run('CREATE TABLE activities (id INTEGER PRIMARY KEY)')
    legacy.run('CREATE TABLE setup (id TEXT PRIMARY KEY, content BLOB NOT NULL)')
    legacy.run('CREATE TABLE telemetry_events (id INTEGER PRIMARY KEY)')
    legacy.close()

    await expect(migrateDatastore(PATH)).rejects.toThrow(/datastore\.sqlite/)

    using db = open()
    const tables = db
      .query<{ name: string }, []>(`SELECT name FROM sqlite_master WHERE type = 'table'`)
      .all()
      .map((row) => row.name)
    expect(tables).not.toContain('activites')
    expect(tables).not.toContain('settings')
  })

  it('fails fast on startup when a required baseline index is missing', async () => {
    await migrateDatastore(PATH)
    const outdated = open()
    outdated.run('DROP INDEX idx_activites_ouvertes')
    outdated.close()

    await expect(migrateDatastore(PATH)).rejects.toThrow(/datastore\.sqlite/)
  })

  it('fails fast on startup when legacy chatbot_ids columns exist or conversations.owner_key is missing', async () => {
    await migrateDatastore(PATH)
    const legacyUsers = open()
    legacyUsers.run("ALTER TABLE users ADD COLUMN chatbot_ids TEXT NOT NULL DEFAULT '[]'")
    legacyUsers.close()

    await expect(migrateDatastore(PATH)).rejects.toThrow(/datastore\.sqlite/)
  })

  it('fails fast on startup when model_qualifications lacks table_name or keeps legacy date_heure', async () => {
    await migrateDatastore(PATH)
    const legacyQual = open()
    legacyQual.run('DROP TABLE model_qualifications')
    legacyQual.run(`CREATE TABLE model_qualifications (
      table_name TEXT NOT NULL,
      item_id TEXT NOT NULL,
      model_version TEXT NOT NULL,
      output TEXT NOT NULL,
      date_heure TEXT NOT NULL,
      PRIMARY KEY (table_name, item_id)
    ) STRICT, WITHOUT ROWID`)
    legacyQual.close()

    await expect(migrateDatastore(PATH)).rejects.toThrow(/datastore\.sqlite/)
  })

  it('fails fast on startup when otto_tokens lacks access column', async () => {
    await migrateDatastore(PATH)
    const legacyTokens = open()
    legacyTokens.run('DROP TABLE otto_tokens')
    legacyTokens.run(`CREATE TABLE otto_tokens (
      id TEXT PRIMARY KEY NOT NULL,
      name TEXT NOT NULL,
      prefix TEXT NOT NULL,
      token_hash BLOB NOT NULL UNIQUE,
      created_at TEXT NOT NULL,
      last_used_at TEXT
    ) STRICT`)
    legacyTokens.close()

    await expect(migrateDatastore(PATH)).rejects.toThrow(/datastore\.sqlite/)
  })
})
