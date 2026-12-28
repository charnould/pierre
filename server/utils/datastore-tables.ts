import { existsSync } from 'node:fs'

import { DATASTORE_TABLES, type DatastoreTable } from '../../shared/core-data'
import { openDatastore } from './datastore-db'
import { datastorePaths } from './paths'

export { CORE_DATA_CONTRACT, DATASTORE_TABLES } from '../../shared/core-data'

export type DatastoreTableStatus = {
  name: DatastoreTable
  exists: boolean
}

export type DatastoreTablesResult = {
  tables: DatastoreTableStatus[]
}

function compareTableStatus(a: DatastoreTableStatus, b: DatastoreTableStatus): number {
  return a.exists === b.exists ? a.name.localeCompare(b.name) : a.exists ? -1 : 1
}

function toResult(existing: ReadonlySet<DatastoreTable>): DatastoreTablesResult {
  return {
    tables: DATASTORE_TABLES.map((name) => ({
      name,
      exists: existing.has(name)
    })).toSorted(compareTableStatus)
  }
}

export function getDatastoreTables(): DatastoreTablesResult {
  const path = datastorePaths().database
  if (!existsSync(path)) return toResult(new Set())
  const db = openDatastore({ path, readonly: true })

  try {
    const placeholders = DATASTORE_TABLES.map(() => '?').join(', ')
    const existing = new Set(
      db
        .query<{ name: string }, string[]>(
          `SELECT name FROM sqlite_master WHERE type='table' AND name IN (${placeholders})`
        )
        .all(...DATASTORE_TABLES)
        .map((row) => row.name as DatastoreTable)
    )

    return toResult(existing)
  } finally {
    db.close()
  }
}
