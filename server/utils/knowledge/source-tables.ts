import type { Database } from 'bun:sqlite'

function quote(identifier: string): string {
  return `"${identifier.replaceAll('"', '""')}"`
}

export function sourceTableName(sourceId: string): string {
  const compact = sourceId.replaceAll('-', '')
  if (!/^[0-9a-f]{32}$/i.test(compact)) {
    throw new Error('Invalid knowledge source table')
  }
  return `knowledge_source_${compact}`
}

export function dropSourceTable(db: Database, sourceId: string): void {
  db.run(`DROP TABLE IF EXISTS ${quote(sourceTableName(sourceId))}`)
}
