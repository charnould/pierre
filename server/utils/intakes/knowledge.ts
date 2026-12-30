import { Database } from 'bun:sqlite'

import { intakeKnowledgeOriginalName } from '../../../shared/intakes'
import {
  assertKnowledgeCatalogValidInDb,
  deleteKnowledgeSourceInDb,
  findKnowledgeSourceByOriginalNameInDb,
  insertKnowledgeSourceInDb,
  updateKnowledgeSourceFileInDb
} from '../knowledge/knowledge-sources'
import { IntakesError } from './errors'
import { parseColumnTypesJson } from './schemas'
import { intakeKnowledgeRevisionHash } from './table'

export type IntakeKnowledgeRow = {
  name: string
  table_name: string
  description: string
  is_published: number
  published_at: string | null
  column_types: string
}

/** Removes any Encyclopédie source row for an intake inside the active DB transaction. */
export function removeIntakeKnowledgeInDb(db: Database, tableName: string): void {
  const existing = findKnowledgeSourceByOriginalNameInDb(db, intakeKnowledgeOriginalName(tableName))
  if (!existing) return
  deleteKnowledgeSourceInDb(db, existing.id)
}

/**
 * Synchronizes the `knowledge_records` source row for an intake inside the active DB transaction.
 * New intakes start as `visibility: 'restricted'` to preserve collaborator isolation until an
 * administrator explicitly opens them.
 */
export function syncIntakeKnowledgeRowInDb(db: Database, row: IntakeKnowledgeRow): void {
  if (row.published_at === null || row.is_published !== 1) {
    removeIntakeKnowledgeInDb(db, row.table_name)
    return
  }

  const existing = findKnowledgeSourceByOriginalNameInDb(
    db,
    intakeKnowledgeOriginalName(row.table_name)
  )
  const columns = Object.keys(parseColumnTypesJson(row.column_types))
  const contentHash = intakeKnowledgeRevisionHash(db, row.table_name, row.description, columns)
  const displayTitle = row.name.trim() || row.table_name
  const description = row.description.trim() || null

  if (!existing) {
    insertKnowledgeSourceInDb(
      db,
      {
        originalName: intakeKnowledgeOriginalName(row.table_name),
        fileType: 'intake',
        sizeBytes: 0,
        contentHash,
        title: displayTitle,
        description,
        sheetName: null,
        headerRow: null,
        headerHash: null,
        visibility: 'restricted'
      },
      null
    )
    try {
      assertKnowledgeCatalogValidInDb(db)
    } catch (error) {
      throw new IntakesError(
        error instanceof Error ? error.message : 'Conflit de catalogue Encyclopédie',
        'conflict'
      )
    }
    return
  }

  if (
    existing.contentHash === contentHash &&
    existing.title === displayTitle &&
    (existing.description ?? null) === description
  ) {
    return
  }

  updateKnowledgeSourceFileInDb(db, existing.id, {
    contentHash,
    title: displayTitle,
    description
  })
}
