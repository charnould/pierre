import { Database } from 'bun:sqlite'

import { openDatastore } from '../datastore-db'
import { type KnowledgeSource, type KnowledgeSourceDocument } from './catalog-schema'
import { parseStoredSourceDocument, stringifyStoredSourceDocument } from './stored'

export type KnowledgeRecordRow = {
  id: string
  kind: 'source'
  payload: string
  created_at: string
  updated_at: string
}

export function withKnowledgeDb<T>(fn: (db: Database) => T): T {
  const db = openDatastore()
  try {
    return fn(db)
  } finally {
    db.close()
  }
}

export function parseSourceRow(row: KnowledgeRecordRow): KnowledgeSource {
  return {
    id: row.id,
    ...parseStoredSourceDocument(JSON.parse(row.payload)),
    createdAt: row.created_at,
    updatedAt: row.updated_at
  }
}

export function sourceRows(db: Database): KnowledgeRecordRow[] {
  return db
    .query<KnowledgeRecordRow, []>(
      "SELECT id, kind, payload, created_at, updated_at FROM knowledge_records WHERE kind = 'source' ORDER BY created_at"
    )
    .all()
}

export function getSourceRecord(db: Database, id: string): KnowledgeRecordRow | null {
  return (
    db
      .query<KnowledgeRecordRow, [string]>(
        "SELECT id, kind, payload, created_at, updated_at FROM knowledge_records WHERE id = ? AND kind = 'source'"
      )
      .get(id) ?? null
  )
}

export function writeSourceDocument(
  db: Database,
  id: string,
  document: KnowledgeSourceDocument,
  createdAt: string,
  content?: string | null
): KnowledgeSource {
  const now = new Date().toISOString()
  if (content === undefined) {
    db.run('UPDATE knowledge_records SET payload = ?, updated_at = ? WHERE id = ?', [
      stringifyStoredSourceDocument(document),
      now,
      id
    ])
  } else {
    db.run('UPDATE knowledge_records SET payload = ?, content = ?, updated_at = ? WHERE id = ?', [
      stringifyStoredSourceDocument(document),
      content,
      now,
      id
    ])
  }
  return { id, ...document, createdAt, updatedAt: now }
}
