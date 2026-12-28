import type { Database } from 'bun:sqlite'

const quote = (identifier: string): string => `"${identifier.replaceAll('"', '""')}"`

export const sourceTableName = (sourceId: string): string => {
  const compact = sourceId.replaceAll('-', '')
  if (!/^[0-9a-f]{32}$/i.test(compact)) {
    throw new Error('Invalid knowledge source table')
  }
  return `knowledge_source_${compact}`
}

export const dropSourceTable = (db: Database, sourceId: string): void => {
  db.run(`DROP TABLE IF EXISTS ${quote(sourceTableName(sourceId))}`)
}
