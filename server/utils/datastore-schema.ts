import type { Database } from 'bun:sqlite'

type SchemaCacheEntry = {
  version: number
  tables: Set<string>
  columns: Map<string, Set<string>>
}

const schemaCache = new WeakMap<Database, SchemaCacheEntry>()

const currentSchemaVersion = (db: Database): number =>
  db.query<{ schema_version: number }, []>('PRAGMA schema_version').get()?.schema_version ?? 0

const getCacheEntry = (db: Database): SchemaCacheEntry => {
  const version = currentSchemaVersion(db)
  const cached = schemaCache.get(db)
  if (cached && cached.version === version) return cached
  const tables = new Set(
    db
      .query<{ name: string }, []>(`SELECT name FROM sqlite_master WHERE type = 'table'`)
      .all()
      .map((row) => row.name)
  )
  const entry: SchemaCacheEntry = { version, tables, columns: new Map() }
  schemaCache.set(db, entry)
  return entry
}

export const quoteSqlId = (identifier: string): string => `"${identifier.replaceAll('"', '""')}"`

export const existingTables = (db: Database): ReadonlySet<string> => getCacheEntry(db).tables

export const tableExists = (db: Database, table: string): boolean =>
  getCacheEntry(db).tables.has(table)

export const tableColumns = (db: Database, table: string): ReadonlySet<string> => {
  const entry = getCacheEntry(db)
  const cached = entry.columns.get(table)
  if (cached) return cached
  if (!entry.tables.has(table)) {
    const empty = new Set<string>()
    entry.columns.set(table, empty)
    return empty
  }
  const cols = new Set(
    db
      .query<{ name: string }, []>(`PRAGMA table_info(${quoteSqlId(table)})`)
      .all()
      .map((row) => row.name)
  )
  entry.columns.set(table, cols)
  return cols
}
