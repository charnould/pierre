import type { Database } from 'bun:sqlite'

type SchemaCacheEntry = {
  version: number
  tables: Set<string>
  columns: Map<string, Set<string>>
}

const schemaCache = new WeakMap<Database, SchemaCacheEntry>()

function currentSchemaVersion(db: Database): number {
  return (
    db.query<{ schema_version: number }, []>('PRAGMA schema_version').get()?.schema_version ?? 0
  )
}

function getCacheEntry(db: Database): SchemaCacheEntry {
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

export function quoteSqlId(identifier: string): string {
  return `"${identifier.replaceAll('"', '""')}"`
}

export function existingTables(db: Database): ReadonlySet<string> {
  return getCacheEntry(db).tables
}

export function tableExists(db: Database, table: string): boolean {
  return getCacheEntry(db).tables.has(table)
}

export function tableColumns(db: Database, table: string): ReadonlySet<string> {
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
