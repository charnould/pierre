import { Database } from 'bun:sqlite'

import type { Activity } from '../../../shared/activities'
import type {
  BulkDeliveryStatus,
  BulkJobPayload,
  BulkOperationRecord
} from '../../../shared/bulk-operations'
import { apply_bucket_effect } from './activities'
import { finalize_bulk_item_with_db } from './reports'
import { parseStoredDefinition } from './stored-definition'
import { parseStoredPayload, stringifyStoredPayload } from './stored-job'

export type DeliveryStatus = BulkDeliveryStatus
export type BulkItemPayload = BulkJobPayload

export type BulkRunContext = {
  actor: string
  operation: Pick<
    BulkOperationRecord,
    'id' | 'name' | 'description' | 'definition' | 'reportsToKeep'
  >
  confirmedAt: string
}

export const load_bulk_run_context_with_db = (
  db: Database,
  executionId: string,
  bulkOperationId?: string
): BulkRunContext | null => {
  const run = db
    .query<
      {
        auteur: string
        date_heure: string
        id: string
        name: string
        description: string
        payload: string
        reports_to_keep: number
      },
      [string, string | null, string | null]
    >(
      `SELECT run.auteur, run.date_heure, operation.id, operation.name,
              operation.description, operation.payload, operation.reports_to_keep
       FROM activites run
       JOIN bulk_operations operation ON operation.id = run.id_dossier
       WHERE run.type = 'campagne'
         AND run.reference_fournisseur = ?
         AND (? IS NULL OR run.id_dossier = ?)
       LIMIT 1`
    )
    .get(executionId, bulkOperationId ?? null, bulkOperationId ?? null)
  if (!run) return null
  return {
    actor: run.auteur,
    operation: {
      id: run.id,
      name: run.name,
      description: run.description,
      definition: parseStoredDefinition(JSON.parse(run.payload)),
      reportsToKeep: run.reports_to_keep
    },
    confirmedAt: run.date_heure
  }
}

export const enrich_final_failure = (
  _db: Database,
  _activityId: number,
  _reason: Record<string, unknown>
): void => {
  // Status and motif_echec are already updated in place on the message_sortant row.
}

type BulkJobLink = {
  id: string
  bulk_operation_id: string
  execution_id: string
  payload: string
}

const find_open_job_for_activity = (db: Database, activityId: number): BulkJobLink | null =>
  db
    .query<BulkJobLink, [number]>(
      `SELECT id, bulk_operation_id, execution_id, payload
       FROM bulk_jobs
       WHERE activity_id = ? AND report_status = 'in_progress'
       LIMIT 1`
    )
    .get(activityId) ?? null

export const schedule_bulk_fallback_with_db = (
  db: Database,
  activity: Activity,
  occurredAt: string
): boolean => {
  const item = find_open_job_for_activity(db, activity.id)
  if (!item) return false
  const context = load_bulk_run_context_with_db(db, item.execution_id, item.bulk_operation_id)
  if (!context || context.operation.definition.delivery.kind !== 'fallback') return false
  const payload = parseStoredPayload(JSON.parse(item.payload))
  if (payload.kind !== 'fallback') return false
  const nextStep = payload.stepIndex + 1
  if (nextStep >= context.operation.definition.delivery.steps.length) {
    const finalFailure = {
      code: 'all_delivery_attempts_failed' as const,
      status: 'failed',
      occurredAt
    }
    finalize_bulk_item_with_db(db, {
      jobId: item.id,
      status: 'ko',
      outcome: finalFailure,
      currentActivityId: activity.id,
      completedAt: occurredAt,
      payload
    })
    return false
  }
  const nextPayload: BulkItemPayload = {
    ...payload,
    stage: 'attempt',
    stepIndex: nextStep,
    previousActivityId: activity.id,
    remainingStatuses: undefined
  }
  db.run(
    `UPDATE bulk_jobs
     SET run_at = ?, payload = ?, last_error = NULL
     WHERE id = ?`,
    [occurredAt, stringifyStoredPayload(nextPayload), item.id]
  )
  return true
}

export const apply_sent_bucket_effect_with_db = (db: Database, activity: Activity): void => {
  const item = db
    .query<BulkJobLink, [number]>(
      `SELECT id, bulk_operation_id, execution_id, payload
       FROM bulk_jobs
       WHERE activity_id = ?
       LIMIT 1`
    )
    .get(activity.id)
  if (!item) return
  const context = load_bulk_run_context_with_db(db, item.execution_id, item.bulk_operation_id)
  if (!context) return
  const payload = parseStoredPayload(JSON.parse(item.payload))
  if (payload.effectsAppliedAt) return
  apply_bucket_effect(db, {
    actor: context.actor,
    executionId: item.execution_id,
    row: payload.row,
    bucketId: context.operation.definition.bucketId,
    notifyManager: context.operation.definition.notifyManager
  })
  const nextPayload: BulkItemPayload = { ...payload, effectsAppliedAt: activity.occurredAt }
  db.run('UPDATE bulk_jobs SET payload = ? WHERE id = ?', [
    stringifyStoredPayload(nextPayload),
    item.id
  ])
}

export const settle_bulk_item_for_status_with_db = (
  db: Database,
  activity: Activity,
  status: DeliveryStatus,
  occurredAt: string
): void => {
  if (status !== 'delivered' && status !== 'read') return
  const item = find_open_job_for_activity(db, activity.id)
  if (!item) return
  const payload = parseStoredPayload(JSON.parse(item.payload))
  if (payload.kind !== 'fallback') return
  finalize_bulk_item_with_db(db, {
    jobId: item.id,
    status: 'ok',
    outcome: { code: status, medium: activity.channel ?? activity.type, activityId: activity.id },
    currentActivityId: activity.id,
    completedAt: occurredAt,
    payload
  })
}
