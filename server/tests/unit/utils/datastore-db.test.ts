import { afterEach, describe, expect, it } from 'bun:test'
import { mkdir, rm } from 'node:fs/promises'

import { openDatastore, readDatastore } from '../../../utils/datastore-db'
import { migrate_datastore } from '../../../utils/migrations'
import { datastorePaths, setDatastoreRoot } from '../../../utils/paths'

const root = 'datastores/_test_datastore_db'

afterEach(async () => {
  setDatastoreRoot(null)
  await rm(root, { recursive: true, force: true })
})

describe('openDatastore', () => {
  it('applies the same wait and foreign-key policy to every connection', async () => {
    await mkdir(root, { recursive: true })
    setDatastoreRoot(root)
    await migrate_datastore(datastorePaths().database)

    using db = openDatastore()
    expect(db.query<{ timeout: number }, []>('PRAGMA busy_timeout').get()?.timeout).toBe(5000)
    expect(db.query<{ foreign_keys: number }, []>('PRAGMA foreign_keys').get()?.foreign_keys).toBe(
      1
    )
    expect(db.query<{ journal_mode: string }, []>('PRAGMA journal_mode').get()?.journal_mode).toBe(
      'wal'
    )
    expect(db.query<{ synchronous: number }, []>('PRAGMA synchronous').get()?.synchronous).toBe(1)
    db.run(
      `INSERT INTO users
         (id, email, password_hash, role, created_at, updated_at)
       VALUES ('user-1', 'ada@example.com', 'hash', 'user', '2026-01-01T00:00:00Z', '2026-01-01T00:00:00Z')`
    )
    db.run(
      `INSERT INTO sessions
         (token_hash, user_id, created_at, updated_at, expires_at)
       VALUES (?, 'user-1', '2026-01-01T00:00:00Z', '2026-01-01T00:00:00Z', '2026-02-01T00:00:00Z')`,
      [new Uint8Array(64).fill(1)]
    )
    db.run(`DELETE FROM users WHERE id = 'user-1'`)
    expect(db.query<{ n: number }, []>('SELECT COUNT(*) AS n FROM sessions').get()?.n).toBe(0)

    using readonly = openDatastore({ readonly: true })
    expect(() =>
      readonly.run(`INSERT INTO telemetry_events (created_at, host, event) VALUES ('x', 'h', 'e')`)
    ).toThrow()
  })

  it('reuses a shared readonly handle and bumps version on commits or file recreation', async () => {
    await mkdir(root, { recursive: true })
    setDatastoreRoot(root)
    await migrate_datastore(datastorePaths().database)

    const first = readDatastore()
    const second = readDatastore()
    expect(second.db).toBe(first.db)
    expect(second.version).toBe(first.version)

    {
      using writer = openDatastore()
      writer.run(`INSERT INTO telemetry_events (created_at, host, event) VALUES ('t1', 'h', 'e')`)
    }
    const afterWrite = readDatastore()
    expect(afterWrite.db).toBe(first.db)
    expect(afterWrite.version).not.toBe(first.version)

    // Recreate file at the same path — shared handle must reopen cleanly on the new inode.
    await rm(root, { recursive: true, force: true })
    await mkdir(root, { recursive: true })
    await migrate_datastore(datastorePaths().database)
    const afterRecreate = readDatastore()
    expect(afterRecreate.db).not.toBe(first.db)
    expect(afterRecreate.version).not.toBe(afterWrite.version)
    expect(
      afterRecreate.db.query<{ n: number }, []>('SELECT COUNT(*) AS n FROM telemetry_events').get()
        ?.n
    ).toBe(0)
  })
})
