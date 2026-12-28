import type { Database } from 'bun:sqlite'

import type { Activity } from '../../../shared/activities'
import type {
  BulkOperationRecord,
  PreviewRow,
  SimpleDeliveryStep
} from '../../../shared/bulk-operations'
import { createOutboundWithDb } from '../communications/storage'
import { bulkMediumToChannel } from './activities'
import { applySentBucketEffectWithDb } from './jobs'
import { renderContent, stepPlaceholders, validateBindings } from './placeholders'
import { finalizeBulkItemWithDb } from './reports'
import { parseStoredPayload } from './stored-job'

export function bulkStepDestination(row: PreviewRow, step: SimpleDeliveryStep): string {
  return step.medium === 'email' || step.medium === 'lre'
    ? (row.email ?? '')
    : step.medium === 'rcs' || step.medium === 'sms'
      ? (row.telephone ?? '')
      : (row.adresse ?? '')
}

export function renderFallbackStep(
  row: PreviewRow,
  confirmedAt: string,
  step: SimpleDeliveryStep
): { rendered: unknown; subject?: string; body: string } {
  const now = new Date(confirmedAt)
  validateBindings(
    stepPlaceholders(step),
    step.placeholderBindings,
    new Set(Object.keys(row.values))
  )
  if ('fileBase64' in step) {
    return { rendered: step.filename, body: '' }
  }
  const source =
    'subject' in step ? { subject: step.subject, body: step.body } : { body: step.body }
  const rendered = renderContent(source, step.placeholderBindings, row.values, now) as {
    subject?: string
    body: string
  }
  return {
    rendered,
    subject: rendered.subject,
    body: rendered.body
  }
}

export function recordAppliedOutboundWithDb(
  db: Database,
  input: {
    actor: string
    operation: Pick<BulkOperationRecord, 'id' | 'definition'>
    executionId: string
    jobId: string
    row: PreviewRow
    confirmedAt: string
    skipAggregate?: boolean
  }
): Activity {
  const delivery = input.operation.definition.delivery
  const common = {
    actor: input.actor,
    module: 'impayes' as const,
    targetRef: input.row.id_bail,
    status: 'hors_envoi' as const,
    destinataire: 'locataire' as const,
    notifyCurrentManagers: input.operation.definition.notifyManager,
    requireBulkRun: {
      bulkOperationId: input.operation.id,
      executionId: input.executionId
    }
  }

  let activity: Activity
  if (delivery.kind === 'rich_rcs') {
    const node = delivery.nodes[0]
    const rendered = renderContent(
      { body: node.body, richContent: node.richContent },
      delivery.placeholderBindings,
      input.row.values,
      new Date(input.confirmedAt)
    ) as { body: string; richContent: Record<string, unknown> }
    activity = createOutboundWithDb(db, {
      ...common,
      channel: 'rcs',
      recipient: input.row.telephone ?? '',
      allowMissingRecipient: true,
      body: rendered.body,
      action: delivery.action,
      idempotencyKey: `bulk:${input.executionId}:recipient:${input.row.id_bail}:node:${node.id}`
    }).activity
  } else {
    const stepIndex = input.row.route?.kind === 'fallback' ? input.row.route.stepIndex : 0
    const step = delivery.steps[stepIndex]!
    const rendered = renderFallbackStep(input.row, input.confirmedAt, step)
    activity = createOutboundWithDb(db, {
      ...common,
      channel: bulkMediumToChannel(step.medium),
      recipient: bulkStepDestination(input.row, step),
      allowMissingRecipient: true,
      subject: rendered.subject ?? null,
      body: 'fileBase64' in step ? step.summary : rendered.body,
      action: step.action,
      idempotencyKey: `bulk:${input.executionId}:recipient:${input.row.id_bail}:attempt:${stepIndex}`
    }).activity
  }

  db.run(
    `UPDATE bulk_jobs SET activity_id = ?
     WHERE id = ? AND report_status = 'in_progress'`,
    [activity.id, input.jobId]
  )
  applySentBucketEffectWithDb(db, activity)
  const item = db
    .query<{ payload: string }, [string]>('SELECT payload FROM bulk_jobs WHERE id = ?')
    .get(input.jobId)!
  finalizeBulkItemWithDb(db, {
    jobId: input.jobId,
    status: 'ok',
    outcome: { code: 'applied', activityId: activity.id, created: true },
    currentActivityId: activity.id,
    payload: parseStoredPayload(JSON.parse(item.payload)),
    completedAt: activity.occurredAt,
    skipAggregate: input.skipAggregate
  })
  return activity
}
