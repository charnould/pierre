import { activityTimestamp, actorToken } from '../../../shared/activities'
import { bulkDeliveryError, type BulkOperationExecuteResult } from '../../../shared/bulk-operations'
import { insert_activite_row, parse_details } from '../activities/rows'
import { openDatastore } from '../datastore-db'
import { bulk_medium_to_channel, record_bulk_no_route } from './activities'
import type { BulkItemPayload } from './jobs'
import { record_applied_outbound_with_db } from './outbound'
import { preview_query_with_db } from './preview'
import { BulkOperationDefinitionSchema } from './query'
import { aggregate_bulk_run_with_db, finalize_bulk_item_with_db } from './reports'
import { arm_bulk_scheduler } from './scheduler/queue'
import { get_bulk_operation_with_db } from './store'
import { parseStoredPayload, stringifyStoredPayload } from './stored-job'

export type ExecuteResult = BulkOperationExecuteResult

export class BulkExecutionError extends Error {
  constructor(
    message: string,
    readonly code: 'not_found' | 'not_implemented' | 'invalid'
  ) {
    super(message)
    this.name = 'BulkExecutionError'
  }
}

export const execute_bulk_operation = (
  actor: string,
  bulkOperationId: string,
  options: { mode: 'send' | 'apply_without_send'; clientCommandId: string }
): Promise<ExecuteResult> =>
  Promise.try(() => {
    const db = openDatastore()
    const execution_id = Bun.randomUUIDv7()
    const runKey = `bulk:${bulkOperationId}:command:${options.clientCommandId}`
    let result: ExecuteResult
    let queued: boolean
    let committed = false
    let confirmedAt: string
    db.run('BEGIN IMMEDIATE')
    try {
      const replay = db
        .query<{ reference_fournisseur: string | null; details: string | null }, [string]>(
          `SELECT reference_fournisseur, details FROM activites
         WHERE type = 'campagne' AND cle_idempotence = ? LIMIT 1`
        )
        .get(runKey)
      if (replay?.details) {
        const details = parse_details('campagne', replay.details)
        db.run('COMMIT')
        return {
          executionId: replay.reference_fournisseur ?? '',
          totals: {
            total: details.totaux.total,
            queued: details.totaux.en_file ?? 0,
            noUsableRoute: details.totaux.sans_canal ?? 0,
            applied: details.totaux.appliques ?? 0
          }
        }
      }

      const bulkOperation = get_bulk_operation_with_db(db, bulkOperationId)
      if (!bulkOperation) throw new BulkExecutionError('Bulk operation not found', 'not_found')
      if (bulkOperation.definition.source !== 'ecritures_locataires') {
        throw new BulkExecutionError(
          `Source non implémentée : ${bulkOperation.definition.source}`,
          'not_implemented'
        )
      }
      const deliveryError = bulkDeliveryError(bulkOperation.definition.delivery)
      if (deliveryError) throw new BulkExecutionError(deliveryError, 'invalid')
      const catalog = BulkOperationDefinitionSchema.safeParse(bulkOperation.definition)
      if (!catalog.success) {
        throw new BulkExecutionError(
          catalog.error.issues.map((issue) => issue.message).join('; '),
          'invalid'
        )
      }

      confirmedAt = activityTimestamp()
      const now = confirmedAt
      const preview = preview_query_with_db(db, {
        definition: bulkOperation.definition,
        limit: 0
      })
      const totals: ExecuteResult['totals'] = {
        total: preview.totals.total,
        queued: options.mode === 'send' ? preview.totals.eligible : 0,
        noUsableRoute: preview.totals.noUsableRoute,
        applied: options.mode === 'apply_without_send' ? preview.totals.eligible : 0
      }
      queued = options.mode === 'send' && preview.totals.eligible > 0
      result = { executionId: execution_id, totals }

      insert_activite_row(db, {
        module: 'campagnes',
        type: 'campagne',
        id_dossier: bulkOperation.id,
        facets: { id_bail: null, id_lot: null, id_reclamation: null, id_client: null },
        date_heure: now,
        auteur: actor.startsWith('@') ? actor : actorToken(actor),
        statut: 'en_cours',
        objet: bulkOperation.name,
        details: {
          id_commande_client: options.clientCommandId,
          source: bulkOperation.definition.source,
          mode: options.mode === 'send' ? 'envoi' : 'hors_envoi',
          totaux: {
            total: result.totals.total,
            en_file: result.totals.queued,
            sans_canal: result.totals.noUsableRoute,
            appliques: result.totals.applied
          }
        },
        reference_fournisseur: execution_id,
        cle_idempotence: runKey
      })

      preview_query_with_db(db, {
        definition: bulkOperation.definition,
        onRow(row) {
          const jobId = Bun.randomUUIDv7()
          const payload: BulkItemPayload =
            bulkOperation.definition.delivery.kind === 'rich_rcs'
              ? {
                  kind: 'rich_rcs',
                  row,
                  stage: 'rich_send',
                  nodeId: bulkOperation.definition.delivery.nodes[0].id,
                  responseHistory: []
                }
              : {
                  kind: 'fallback',
                  row,
                  stage: 'attempt',
                  stepIndex: row.route?.kind === 'fallback' ? row.route.stepIndex : 0
                }
          db.run(
            `INSERT INTO bulk_jobs (
             id, bulk_operation_id, execution_id, item_id, source, mode,
             report_status, run_at, payload
           ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
            [
              jobId,
              bulkOperation.id,
              execution_id,
              row.id_bail,
              bulkOperation.definition.source,
              options.mode,
              'in_progress',
              options.mode === 'send' && row.status === 'eligible' ? now : null,
              stringifyStoredPayload(payload)
            ]
          )
        }
      })

      while (true) {
        const item = db
          .query<{ id: string; payload: string }, [string]>(
            `SELECT id, payload FROM bulk_jobs
           WHERE execution_id = ? AND report_status = 'in_progress' AND run_at IS NULL
           LIMIT 1`
          )
          .get(execution_id)
        if (!item) break
        const row = parseStoredPayload(JSON.parse(item.payload)).row
        if (options.mode !== 'send' && row.status === 'eligible' && row.route != null) {
          record_applied_outbound_with_db(db, {
            actor,
            operation: bulkOperation,
            executionId: execution_id,
            jobId: item.id,
            row,
            confirmedAt
          })
          continue
        }
        const noRouteActivityId = record_bulk_no_route(db, {
          actor,
          executionId: execution_id,
          row,
          canauxTentes: row.skippedSteps.map((step) => bulk_medium_to_channel(step.medium)),
          notifyManager: bulkOperation.definition.notifyManager,
          idempotencyKey: `bulk:${execution_id}:recipient:${row.id_bail}:no-route`
        })
        finalize_bulk_item_with_db(db, {
          jobId: item.id,
          status: 'ko',
          outcome: {
            code: 'no_usable_route',
            skippedSteps: row.skippedSteps
          },
          currentActivityId: noRouteActivityId,
          completedAt: now
        })
      }

      aggregate_bulk_run_with_db(db, execution_id, now)
      db.run('COMMIT')
      committed = true
    } catch (error) {
      if (!committed) db.run('ROLLBACK')
      throw error
    } finally {
      db.close()
    }
    if (queued) queueMicrotask(arm_bulk_scheduler)
    return result!
  })
