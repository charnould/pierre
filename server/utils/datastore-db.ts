import { Database, type Statement } from 'bun:sqlite'
import { statSync } from 'node:fs'

import { datastorePaths, onDatastoreRootChange } from './paths'

type ReadonlyEntry = {
  id: number
  db: Database
  dev: number
  ino: number
  dataVersionQuery: Statement<{ data_version: number }, []>
}

const readonlyHandles = new Map<string, ReadonlyEntry>()
let nextHandleId = 0

export function closeReadonlyDatastore(path?: string): void {
  if (path !== undefined) {
    const entry = readonlyHandles.get(path)
    if (!entry) return
    readonlyHandles.delete(path)
    try {
      entry.db.close()
    } catch {
      // Handle may already be closed.
    }
    return
  }
  for (const entry of readonlyHandles.values()) {
    try {
      entry.db.close()
    } catch {
      // Handle may already be closed.
    }
  }
  readonlyHandles.clear()
}

onDatastoreRootChange(() => closeReadonlyDatastore())

export function openDatastore(options?: {
  readonly?: boolean
  path?: string
  create?: boolean
}): Database {
  const db = new Database(options?.path ?? datastorePaths().database, {
    ...(options?.readonly ? { readonly: true } : {}),
    ...(options?.create ? { create: true } : {})
  })
  db.run('PRAGMA busy_timeout = 5000')
  db.run('PRAGMA foreign_keys = ON')
  db.run('PRAGMA temp_store = MEMORY')
  db.run('PRAGMA cache_size = -32768')
  db.run('PRAGMA mmap_size = 268435456')
  if (!options?.readonly) {
    db.run('PRAGMA synchronous = NORMAL')
    db.run('PRAGMA journal_size_limit = 67108864')
  }
  return db
}

/**
 * Returns a persistent read-only connection keyed by `(path, dev, ino)` plus a
 * monotonic `version` token backed by SQLite's `PRAGMA data_version`.
 *
 * Because all writes go through separate connections (`openDatastore()`), SQLite
 * increments `data_version` on every commit (including external processes), so
 * callers can memoize derived reads against `version` with zero manual invalidation.
 * Do NOT close the returned `db`.
 */
export function readDatastore(path?: string): {
  db: Database
  version: string
} {
  const target = path ?? datastorePaths().database
  const stat = statSync(target)
  let entry = readonlyHandles.get(target)
  if (!entry || entry.dev !== stat.dev || entry.ino !== stat.ino) {
    if (entry) {
      readonlyHandles.delete(target)
      try {
        entry.db.close()
      } catch {
        // Previous handle may already be closed.
      }
    }
    const db = openDatastore({ path: target, readonly: true })
    entry = {
      id: ++nextHandleId,
      db,
      dev: stat.dev,
      ino: stat.ino,
      dataVersionQuery: db.query<{ data_version: number }, []>('PRAGMA data_version')
    }
    readonlyHandles.set(target, entry)
  }
  const dataVersion = entry.dataVersionQuery.get()?.data_version ?? 0
  return { db: entry.db, version: `${entry.id}:${dataVersion}` }
}

/**
 * Memoizes read-only datastore lookups keyed by `K` and invalidates automatically
 * whenever `readDatastore()` reports a new SQLite `PRAGMA data_version` or handle.
 */
export function createVersionedCache<K, V>(maxSize = 512) {
  let cachedVersion = ''
  const entries = new Map<K, V>()

  return {
    getOrLoad(key: K, load: (db: Database) => V): V {
      const { db, version } = readDatastore()
      if (cachedVersion !== version) {
        cachedVersion = version
        entries.clear()
      }
      if (entries.has(key)) return entries.get(key) as V
      const value = load(db)
      if (entries.size >= maxSize) entries.clear()
      entries.set(key, value)
      return value
    },
    clear(): void {
      cachedVersion = ''
      entries.clear()
    }
  }
}
