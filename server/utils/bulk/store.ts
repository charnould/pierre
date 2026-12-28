import { Database } from 'bun:sqlite'

import { z } from 'zod'

import { activityTimestamp } from '../../../shared/activities'
import {
  type BulkOperationEdit,
  type BulkOperationRecord,
  type BulkOperationSummary,
  type CreateBulkOperationBody,
  lastBulkOperationEdit,
  type PatchBulkOperationBody
} from '../../../shared/bulk-operations'
import { projectCommunicationStatusWithDb } from '../communications/status'
import { openDatastore, readDatastore } from '../datastore-db'
import { BulkOperationDefinitionSchema, BulkQueryError } from './query'
import { purgeCompletedRunsWithDb } from './reports'
import { parseStoredDefinition, stringifyStoredDefinition } from './stored-definition'

export class BulkOperationsError extends Error {
  readonly code: 'not_found' | 'forbidden' | 'invalid' | 'conflict'

  constructor(
    message: string,
    code: 'not_found' | 'forbidden' | 'invalid' | 'conflict' = 'invalid'
  ) {
    super(message)
    this.code = code
    this.name = 'BulkOperationsError'
  }
}

export const CreateBulkOperationBodySchema = z
  .object({
    name: z.string().trim().min(1),
    description: z.string().default(''),
    definition: BulkOperationDefinitionSchema,
    reportsToKeep: z.number().int().min(1).default(10)
  })
  .strict()

export const PatchBulkOperationBodySchema = z
  .object({
    name: z.string().trim().min(1).optional(),
    description: z.string().optional(),
    definition: BulkOperationDefinitionSchema.optional(),
    reportsToKeep: z.number().int().min(1).optional()
  })
  .strict()

type DbRow = {
  id: string
  name: string
  description: string
  payload: string
  reports_to_keep: number
  edits: string
}

type SummaryDbRow = Omit<DbRow, 'payload'>

const BulkEditSchema = z
  .object({
    by: z.string().min(1),
    at: z.iso.datetime()
  })
  .strict()

function parseEdits(raw: string): BulkOperationEdit[] {
  return z.array(BulkEditSchema).parse(JSON.parse(raw))
}

function appendEdit(edits: BulkOperationEdit[], by: string): BulkOperationEdit[] {
  return [...edits, { by, at: activityTimestamp() }]
}

function lastRunById(db: Database, ids: string[]): Map<string, string> {
  const result = new Map<string, string>()
  if (ids.length === 0) return result
  const placeholders = ids.map(() => '?').join(', ')
  const rows = db
    .query<{ id_dossier: string; last_at: string }, string[]>(
      `SELECT id_dossier, MAX(date_heure) AS last_at
       FROM activites
       WHERE module = 'campagnes' AND type = 'campagne' AND id_dossier IN (${placeholders})
       GROUP BY id_dossier`
    )
    .all(...ids)
  for (const row of rows) result.set(row.id_dossier, row.last_at)
  return result
}

function rowToRecord(row: DbRow, lastRunAt: string | null): BulkOperationRecord {
  return {
    id: row.id,
    name: row.name,
    description: row.description,
    definition: parseStoredDefinition(JSON.parse(row.payload)),
    reportsToKeep: row.reports_to_keep,
    edits: parseEdits(row.edits),
    lastRunAt
  }
}

function rowToSummary(row: SummaryDbRow, lastRunAt: string | null): BulkOperationSummary {
  return {
    id: row.id,
    name: row.name,
    description: row.description,
    reportsToKeep: row.reports_to_keep,
    edits: parseEdits(row.edits),
    lastRunAt
  }
}

export function getBulkOperationWithDb(db: Database, id: string): BulkOperationRecord | null {
  const row = db
    .query<DbRow, [string]>('SELECT * FROM bulk_operations WHERE id = ? LIMIT 1')
    .get(id)
  if (!row) return null
  return rowToRecord(row, lastRunById(db, [id]).get(id) ?? null)
}

export function listBulkOperations(): BulkOperationSummary[] {
  const { db } = readDatastore()
  const rows = db
    .query<SummaryDbRow, []>(
      `SELECT id, name, description, reports_to_keep, edits
       FROM bulk_operations`
    )
    .all()
  const lastRuns = lastRunById(
    db,
    rows.map((row) => row.id)
  )
  return rows
    .map((row) => rowToSummary(row, lastRuns.get(row.id) ?? null))
    .toSorted((a, b) => {
      const aAt = lastBulkOperationEdit(a.edits)?.at ?? ''
      const bAt = lastBulkOperationEdit(b.edits)?.at ?? ''
      return bAt.localeCompare(aAt)
    })
}

export function getBulkOperation(id: string): BulkOperationRecord | null {
  const { db } = readDatastore()
  return getBulkOperationWithDb(db, id)
}

export function createBulkOperation(
  actor: string,
  body: CreateBulkOperationBody
): BulkOperationRecord {
  const parsed = CreateBulkOperationBodySchema.parse(body)
  const id = Bun.randomUUIDv7()
  const db = openDatastore()
  try {
    db.run(
      `INSERT INTO bulk_operations
       (id, name, description, payload, reports_to_keep, edits)
       VALUES (?, ?, ?, ?, ?, ?)`,
      [
        id,
        parsed.name,
        parsed.description,
        stringifyStoredDefinition(parsed.definition),
        parsed.reportsToKeep,
        JSON.stringify(appendEdit([], actor))
      ]
    )
    return getBulkOperationWithDb(db, id)!
  } catch (error) {
    if (error instanceof BulkQueryError) {
      throw new BulkOperationsError(error.message, 'invalid')
    }
    throw error
  } finally {
    db.close()
  }
}

export function updateBulkOperation(
  id: string,
  actor: string,
  patch: PatchBulkOperationBody
): BulkOperationRecord {
  const parsed = PatchBulkOperationBodySchema.parse(patch)
  const db = openDatastore()
  try {
    db.run('BEGIN IMMEDIATE')
    const existing = getBulkOperationWithDb(db, id)
    if (!existing) throw new BulkOperationsError('Bulk operation not found', 'not_found')
    const definition = parsed.definition ?? existing.definition
    const storedDefinition = stringifyStoredDefinition(definition)
    const definitionChanged =
      parsed.definition !== undefined &&
      storedDefinition !== stringifyStoredDefinition(existing.definition)
    if (
      definitionChanged &&
      db
        .query<{ present: number }, [string]>(
          `SELECT 1 AS present
           FROM bulk_jobs
           WHERE bulk_operation_id = ? AND report_status = 'in_progress'
           LIMIT 1`
        )
        .get(id)
    ) {
      throw new BulkOperationsError(
        'Definition cannot be changed while a run is in progress',
        'conflict'
      )
    }
    db.run(
      `UPDATE bulk_operations
       SET name = ?, description = ?, payload = ?, reports_to_keep = ?, edits = ?
       WHERE id = ?`,
      [
        parsed.name ?? existing.name,
        parsed.description ?? existing.description,
        storedDefinition,
        parsed.reportsToKeep ?? existing.reportsToKeep,
        JSON.stringify(appendEdit(existing.edits, actor)),
        id
      ]
    )
    if (parsed.reportsToKeep != null && parsed.reportsToKeep < existing.reportsToKeep) {
      purgeCompletedRunsWithDb(db, id, parsed.reportsToKeep)
    }
    const updated = getBulkOperationWithDb(db, id)!
    db.run('COMMIT')
    return updated
  } catch (error) {
    db.run('ROLLBACK')
    if (error instanceof BulkQueryError) {
      throw new BulkOperationsError(error.message, 'invalid')
    }
    throw error
  } finally {
    db.close()
  }
}

export function deleteBulkOperation(id: string): BulkOperationRecord {
  const db = openDatastore()
  try {
    db.run('BEGIN IMMEDIATE')
    const existing = getBulkOperationWithDb(db, id)
    if (!existing) throw new BulkOperationsError('Bulk operation not found', 'not_found')
    const now = activityTimestamp()
    const pendingCommunications = db
      .query<{ id_activite: number }, [string]>(
        `SELECT a.id_activite
         FROM bulk_jobs j
         JOIN activites a ON a.id_activite = j.activity_id
         WHERE j.bulk_operation_id = ?
           AND a.type = 'message_sortant'
           AND a.statut IN ('soumis', 'envoye')`
      )
      .all(id)
    for (const activity of pendingCommunications) {
      projectCommunicationStatusWithDb(db, {
        activity_id: activity.id_activite,
        statut: 'failed',
        reason: 'Opération bulk supprimée',
        occurred_at: now
      })
    }
    db.run('DELETE FROM bulk_jobs WHERE bulk_operation_id = ?', [id])
    db.run('DELETE FROM bulk_operations WHERE id = ?', [id])
    db.run('COMMIT')
    return existing
  } catch (error) {
    db.run('ROLLBACK')
    throw error
  } finally {
    db.close()
  }
}
