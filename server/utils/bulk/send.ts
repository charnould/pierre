import { activityTimestamp, actorToken } from '../../../shared/activities'
import { bulkDeliveryError, type BulkOperationExecuteResult } from '../../../shared/bulk-operations'
import { insertActiviteRow, parseDetails } from '../activities/rows'
import { openDatastore } from '../datastore-db'
import { bulkMediumToChannel, recordBulkNoRoute } from './activities'
import type { BulkItemPayload } from './jobs'
import { recordAppliedOutboundWithDb } from './outbound'
import { previewQueryWithDb } from './preview'
import { BulkOperationDefinitionSchema } from './query'
import { aggregateBulkRunWithDb, finalizeBulkItemWithDb } from './reports'
import { armBulkScheduler } from './scheduler/queue'
import { getBulkOperationWithDb } from './store'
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

export const executeBulkOperation = (
  actor: string,
  bulkOperationId: string,
  options: { mode: 'send' | 'apply_without_send'; clientCommandId: string }
): Promise<ExecuteResult> =>
  Promise.try(() => {
    const db = openDatastore()
    const executionId = Bun.randomUUIDv7()
    const runKey = `bulk:${bulkOperationId}:command:${options.clientCommandId}`
    let result: ExecuteResult
    let queued: boolean
    let committed = false
    let confirmedAt: string
    try {
      db.run('BEGIN IMMEDIATE')
      try {
        const replay = db
          .query<{ reference_fournisseur: string | null; details: string | null }, [string]>(
            `SELECT reference_fournisseur, details FROM activites
         WHERE type = 'campagne' AND cle_idempotence = ? LIMIT 1`
          )
          .get(runKey)
        if (replay?.details) {
          const details = parseDetails('campagne', replay.details)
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

        const bulkOperation = getBulkOperationWithDb(db, bulkOperationId)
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
        const preview = previewQueryWithDb(db, {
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
        result = { executionId, totals }

        insertActiviteRow(db, {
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
          reference_fournisseur: executionId,
          cle_idempotence: runKey
        })

        previewQueryWithDb(db, {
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
                executionId,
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
            .get(executionId)
          if (!item) break
          const row = parseStoredPayload(JSON.parse(item.payload)).row
          if (options.mode !== 'send' && row.status === 'eligible' && row.route != null) {
            recordAppliedOutboundWithDb(db, {
              actor,
              operation: bulkOperation,
              executionId,
              jobId: item.id,
              row,
              confirmedAt
            })
            continue
          }
          const noRouteActivityId = recordBulkNoRoute(db, {
            actor,
            executionId,
            row,
            canauxTentes: row.skippedSteps.map((step) => bulkMediumToChannel(step.medium)),
            notifyManager: bulkOperation.definition.notifyManager,
            idempotencyKey: `bulk:${executionId}:recipient:${row.id_bail}:no-route`
          })
          finalizeBulkItemWithDb(db, {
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

        aggregateBulkRunWithDb(db, executionId, now)
        db.run('COMMIT')
        committed = true
      } catch (error) {
        if (!committed) db.run('ROLLBACK')
        throw error
      }
    } finally {
      db.close()
    }
    if (queued) queueMicrotask(armBulkScheduler)
    return result!
  })
