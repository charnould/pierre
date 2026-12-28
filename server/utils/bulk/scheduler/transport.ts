import { Database } from 'bun:sqlite'

import { type Activity, activityTimestamp } from '../../../../shared/activities'
import type { PreviewRow, SimpleDeliveryStep } from '../../../../shared/bulk-operations'
import { collectRichRcsReplies } from '../../../../shared/bulk-rich-rcs'
import { communicationReference, nextStatusTimestamp } from '../../communications/parsing'
import { createOutboundWithDb } from '../../communications/storage'
import { openDatastore } from '../../datastore-db'
import { updateStatus, updateStatusWithDb } from '../../delivery-status'
import { storeDocument } from '../../documents'
import { sendTransactionalEmail } from '../../email/send'
import { dispatchMaileva, type MailevaDelivery } from '../../maileva/send'
import { sendRcsMessage, sendSmsMessage } from '../../rcs/send'
import { toCmNumber } from '../../rcs/wrap'
import { moduleEmailFrom } from '../../setup-store'
import { bulkMediumToChannel, recordBulkNoRoute } from '../activities'
import { renderBulkDocxPdf } from '../docx'
import type { DeliveryStatus } from '../jobs'
import { type BulkItemPayload, type BulkRunContext, loadBulkRunContextWithDb } from '../jobs'
import { bulkStepDestination, renderFallbackStep } from '../outbound'
import { renderContent, resolveBindingValues } from '../placeholders'
import { finalizeBulkItemWithDb } from '../reports'
import { selectFallbackRoute } from '../route-policy'
import { parseStoredPayload, stringifyStoredPayload } from '../stored-job'

export type Job = {
  id: string
  bulk_operation_id: string
  execution_id: string
  item_id: string
  attempts: number
  activity_id: number | null
  payload: string
}

type SimulationDecision = 'accepted' | 'failed'
export type SimulationOverride = (input: {
  activity: Activity
  key: string
  step: SimpleDeliveryStep
  rendered: unknown
  subject?: string
}) => Promise<SimulationDecision>
export type Clock = { now: () => Date }

let simulationOverride: SimulationOverride | null = null
let clock: Clock = { now: () => new Date() }
let clockOverridden = false
let transactionHook: ((point: 'fallback_created' | 'rich_created') => void) | null = null

export function setBulkTransportForTests(override: SimulationOverride | null): void {
  simulationOverride = override
}

export function setTransportClockForTests(override: Clock | null): void {
  clockOverridden = override !== null
  clock = override ?? { now: () => new Date() }
}

export function setBulkTransactionHookForTests(
  hook: ((point: 'fallback_created' | 'rich_created') => void) | null
): void {
  transactionHook = hook
}

export function bulkNow(): Date {
  return clock.now()
}

export function bulkClockOverridden(): boolean {
  return clockOverridden
}

function hash(value: string): number {
  let result = 2166136261
  for (const char of value) {
    result ^= char.charCodeAt(0)
    result = Math.imul(result, 16777619)
  }
  return result >>> 0
}

function transitionDelay(key: string, status: DeliveryStatus): number {
  return 5 + (hash(`${key}:${status}`) % 6)
}

function guardedContext(db: Database, job: Job): BulkRunContext | null {
  return loadBulkRunContextWithDb(db, job.execution_id, job.bulk_operation_id)
}

function buildPostalDelivery(row: PreviewRow): MailevaDelivery {
  const street = (row.adresse ?? '').trim()
  const postalCode =
    typeof row.values['code_postal'] === 'string' ? row.values['code_postal'].trim() : ''
  const city = typeof row.values['commune'] === 'string' ? row.values['commune'].trim() : ''
  const line6 = [postalCode, city].filter(Boolean).join(' ').slice(0, 38)
  const rawLines = street
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean)
  const lines = [
    (row.nom ?? '').trim().slice(0, 38),
    '',
    '',
    (rawLines[0] ?? '').slice(0, 38),
    (rawLines[1] ?? '').slice(0, 38),
    line6 || (rawLines[rawLines.length - 1] ?? '').slice(0, 38)
  ]
  return { kind: 'postal', lines, country: 'FR' }
}

function buildElectronicDelivery(row: PreviewRow, email: string): MailevaDelivery {
  const parts = (row.nom ?? '').trim().split(/\s+/).filter(Boolean)
  const firstName = parts.length > 1 ? parts[0]! : ''
  const lastName = parts.length > 1 ? parts.slice(1).join(' ') : (parts[0] ?? '')
  return {
    kind: 'electronic',
    email,
    legalStatus: 'INDIVIDUAL',
    firstName: firstName.slice(0, 50),
    lastName: lastName.slice(0, 50),
    company: ''
  }
}

async function dispatchFallbackStep(input: {
  activity: Activity
  step: SimpleDeliveryStep
  row: PreviewRow
  confirmedAt: string
  rendered: ReturnType<typeof renderFallbackStep>
}): Promise<string | undefined> {
  const { activity, step, row, confirmedAt, rendered } = input
  const destination = bulkStepDestination(row, step)
  const reference = communicationReference(activity.id)
  if (step.medium === 'rcs') {
    await sendRcsMessage({
      phone: toCmNumber(destination),
      richContent: { conversation: [{ text: rendered.body }] },
      body: { content: rendered.body },
      reference
    })
    return undefined
  }
  if (step.medium === 'sms') {
    await sendSmsMessage({
      phone: toCmNumber(destination),
      body: rendered.body,
      reference
    })
    return undefined
  }
  if (step.medium === 'email') {
    const from = moduleEmailFrom('repayment')
    if (!from) throw new Error('Adresse d’expédition manquante pour le module Impayés')
    return sendTransactionalEmail({
      from,
      to: destination,
      subject: rendered.subject ?? '',
      text: rendered.body,
      reference
    })
  }
  if (step.medium === 'courrier' || step.medium === 'lrar') {
    const values = resolveBindingValues(step.placeholderBindings, row.values, new Date(confirmedAt))
    const pdf = await renderBulkDocxPdf(step.fileBase64, values)
    const pdfName = step.filename.replace(/\.docx$/i, '.pdf')
    const sendingId = await dispatchMaileva({
      activityId: activity.id,
      threadId: communicationReference(activity.threadId ?? activity.id),
      product: step.medium,
      name: step.filename.slice(0, 256),
      message: step.summary,
      document: { name: pdfName, mediaType: 'application/pdf', bytes: pdf },
      delivery: buildPostalDelivery(row)
    })
    storeDocument({
      module: activity.module,
      type: step.medium,
      id_dossier: activity.targetRef,
      id_bail: activity.id_bail,
      id_lot: activity.id_lot,
      id_reclamation: activity.id_reclamation,
      id_client: activity.id_client,
      id_activite: activity.id,
      statut: 'valide',
      auteur: activity.author,
      nom_fichier: pdfName,
      type_mime: 'application/pdf',
      metadonnees: {
        canal: bulkMediumToChannel(step.medium),
        sending_id: sendingId,
        source: 'bulk'
      },
      contenu: pdf
    })
    return sendingId
  }
  const title = (rendered.subject ?? 'Courrier recommandé').slice(0, 256)
  const lreName = `${title.slice(0, 80)}.txt`
  const lreBytes = new TextEncoder().encode(rendered.body)
  const sendingId = await dispatchMaileva({
    activityId: activity.id,
    threadId: communicationReference(activity.threadId ?? activity.id),
    product: 'lre',
    name: title,
    message: rendered.body,
    document: {
      name: lreName,
      mediaType: 'text/plain',
      bytes: lreBytes
    },
    delivery: buildElectronicDelivery(row, destination)
  })
  storeDocument({
    module: activity.module,
    type: 'lre',
    id_dossier: activity.targetRef,
    id_bail: activity.id_bail,
    id_lot: activity.id_lot,
    id_reclamation: activity.id_reclamation,
    id_client: activity.id_client,
    id_activite: activity.id,
    statut: 'valide',
    auteur: activity.author,
    nom_fichier: lreName,
    type_mime: 'text/plain',
    metadonnees: {
      canal: bulkMediumToChannel(step.medium),
      sending_id: sendingId,
      source: 'bulk'
    },
    contenu: lreBytes
  })
  return sendingId
}

function markFallbackAwaitingDelivery(jobId: string, activityId: number, stepIndex: number): void {
  const db = openDatastore()
  try {
    db.run('BEGIN IMMEDIATE')
    try {
      const current = db
        .query<
          {
            report_status: string
            activity_id: number | null
            payload: string
          },
          [string]
        >('SELECT report_status, activity_id, payload FROM bulk_jobs WHERE id = ?')
        .get(jobId)
      const currentPayload = current ? parseStoredPayload(JSON.parse(current.payload)) : null
      if (
        current?.report_status === 'in_progress' &&
        current.activity_id === activityId &&
        currentPayload?.kind === 'fallback' &&
        currentPayload.stage === 'attempt' &&
        currentPayload.stepIndex === stepIndex
      ) {
        const nextPayload: BulkItemPayload = {
          ...currentPayload,
          stage: 'awaiting_delivery'
        }
        db.run(
          `UPDATE bulk_jobs
           SET run_at = NULL, payload = ?, last_error = NULL
           WHERE id = ? AND report_status = 'in_progress'`,
          [stringifyStoredPayload(nextPayload), jobId]
        )
      }
      db.run('COMMIT')
    } catch (error) {
      if (db.inTransaction) db.run('ROLLBACK')
      throw error
    }
  } finally {
    db.close()
  }
}

async function processFallbackAttempt(
  job: Job,
  payload: Extract<BulkItemPayload, { kind: 'fallback' }>
): Promise<void> {
  let context: BulkRunContext | null
  let activePayload = payload
  let skipped: typeof payload.row.skippedSteps
  let resolved:
    | {
        step: SimpleDeliveryStep
        index: number
        rendered: ReturnType<typeof renderFallbackStep>
      }
    | undefined
  let activity: Activity | null
  let attemptKey: string
  const prepare = openDatastore()
  try {
    prepare.run('BEGIN IMMEDIATE')
    try {
      context = guardedContext(prepare, job)
      const current = prepare
        .query<{ payload: string; report_status: string }, [string]>(
          'SELECT payload, report_status FROM bulk_jobs WHERE id = ?'
        )
        .get(job.id)
      const currentPayload = current ? parseStoredPayload(JSON.parse(current.payload)) : null
      if (
        !context ||
        context.operation.definition.delivery.kind !== 'fallback' ||
        current?.report_status !== 'in_progress' ||
        currentPayload?.kind !== 'fallback' ||
        currentPayload.stage !== 'attempt' ||
        currentPayload.stepIndex !== activePayload.stepIndex
      ) {
        prepare.run('COMMIT')
        return
      }
      activePayload = currentPayload
      const selection = selectFallbackRoute(
        activePayload.row,
        context.operation.definition.delivery.steps,
        activePayload.stepIndex
      )
      skipped = [
        ...activePayload.row.skippedSteps,
        ...selection.skippedSteps.filter(
          (candidate) =>
            !activePayload.row.skippedSteps.some(
              (existing) => existing.stepIndex === candidate.stepIndex
            )
        )
      ]
      if (!selection.route) {
        const currentActivityId =
          activePayload.previousActivityId ??
          recordBulkNoRoute(prepare, {
            actor: context.actor,
            executionId: job.execution_id,
            row: activePayload.row,
            canauxTentes: skipped.map((step) => bulkMediumToChannel(step.medium)),
            notifyManager: context.operation.definition.notifyManager,
            idempotencyKey: `bulk:${job.execution_id}:recipient:${activePayload.row.id_bail}:no-route`
          })
        finalizeBulkItemWithDb(prepare, {
          jobId: job.id,
          status: 'ko',
          outcome: {
            code: activePayload.previousActivityId ? 'final_failure' : 'no_usable_route',
            skippedSteps: skipped
          },
          currentActivityId,
          payload: activePayload
        })
        prepare.run('COMMIT')
        return
      }
      const step = context.operation.definition.delivery.steps[selection.route.stepIndex]!
      resolved = {
        step,
        index: selection.route.stepIndex,
        rendered: renderFallbackStep(activePayload.row, context.confirmedAt, step)
      }
      attemptKey = `bulk:${job.execution_id}:recipient:${activePayload.row.id_bail}:attempt:${resolved.index}`
      const outbound = createOutboundWithDb(prepare, {
        actor: context.actor,
        module: 'impayes',
        targetRef: activePayload.row.id_bail,
        channel: bulkMediumToChannel(resolved.step.medium),
        recipient: bulkStepDestination(activePayload.row, resolved.step),
        destinataire: 'locataire',
        subject: resolved.rendered.subject ?? null,
        body: 'fileBase64' in resolved.step ? resolved.step.summary : resolved.rendered.body,
        action: resolved.step.action,
        idempotencyKey: attemptKey,
        notifyCurrentManagers: context.operation.definition.notifyManager,
        requireBulkRun: {
          bulkOperationId: job.bulk_operation_id,
          executionId: job.execution_id
        }
      })
      activity = outbound.activity
      const preparedPayload: BulkItemPayload = {
        ...activePayload,
        stepIndex: resolved.index,
        row: { ...activePayload.row, skippedSteps: skipped }
      }
      if (outbound.replayed && activity.status !== 'soumis') {
        if (activity.status === 'envoye') {
          prepare.run(
            `UPDATE bulk_jobs
             SET activity_id = ?, run_at = NULL, payload = ?, last_error = NULL
             WHERE id = ? AND report_status = 'in_progress'`,
            [
              activity.id,
              stringifyStoredPayload({
                ...preparedPayload,
                stage: 'awaiting_delivery'
              }),
              job.id
            ]
          )
        }
        prepare.run('COMMIT')
        return
      }
      transactionHook?.('fallback_created')
      prepare.run(
        `UPDATE bulk_jobs
         SET activity_id = ?, run_at = ?, payload = ?, last_error = NULL
         WHERE id = ? AND report_status = 'in_progress'`,
        [
          activity.id,
          new Date(clock.now().getTime() + 60_000).toISOString(),
          stringifyStoredPayload(preparedPayload),
          job.id
        ]
      )
      activePayload = preparedPayload
      prepare.run('COMMIT')
    } catch (error) {
      if (prepare.inTransaction) prepare.run('ROLLBACK')
      throw error
    }
  } finally {
    prepare.close()
  }
  if (!context || !resolved || !activity) return

  if (!simulationOverride) {
    try {
      const externalId = await dispatchFallbackStep({
        activity,
        step: resolved.step,
        row: activePayload.row,
        confirmedAt: context.confirmedAt,
        rendered: resolved.rendered
      })
      updateStatus({
        activity_id: activity.id,
        type: resolved.step.medium,
        statut: 'sent',
        occurred_at: nextStatusTimestamp(activity, clock.now()),
        ...(externalId ? { id_externe: externalId } : {})
      })
      markFallbackAwaitingDelivery(job.id, activity.id, resolved.index)
    } catch (error) {
      console.error('[bulk.transport]', resolved.step.medium, error)
      updateStatus({
        activity_id: activity.id,
        type: resolved.step.medium,
        statut: 'failed',
        occurred_at: nextStatusTimestamp(activity, clock.now())
      })
    }
    return
  }

  const decision = await simulationOverride({
    activity,
    key: attemptKey,
    step: resolved.step,
    rendered: resolved.rendered.rendered,
    subject: resolved.rendered.subject
  })
  const db = openDatastore()
  try {
    db.run('BEGIN IMMEDIATE')
    try {
      if (!guardedContext(db, job)) {
        db.run('COMMIT')
        return
      }
      const current = db
        .query<
          {
            report_status: string
            activity_id: number | null
            payload: string
          },
          [string]
        >('SELECT report_status, activity_id, payload FROM bulk_jobs WHERE id = ?')
        .get(job.id)
      const currentPayload = current ? parseStoredPayload(JSON.parse(current.payload)) : null
      if (
        current?.report_status !== 'in_progress' ||
        current.activity_id !== activity.id ||
        currentPayload?.kind !== 'fallback' ||
        currentPayload.stage !== 'attempt' ||
        currentPayload.stepIndex !== activePayload.stepIndex
      ) {
        db.run('COMMIT')
        return
      }
      const remainingStatuses: DeliveryStatus[] =
        decision === 'failed' ? ['failed'] : ['sent', 'delivered']
      const nextPayload: BulkItemPayload = {
        ...activePayload,
        stage: 'status',
        stepIndex: resolved.index,
        remainingStatuses
      }
      db.run(
        `UPDATE bulk_jobs
         SET activity_id = ?, run_at = ?, payload = ?, last_error = NULL
         WHERE id = ? AND report_status = 'in_progress'`,
        [
          activity.id,
          new Date(
            clock.now().getTime() + transitionDelay(attemptKey, remainingStatuses[0]!)
          ).toISOString(),
          stringifyStoredPayload(nextPayload),
          job.id
        ]
      )
      db.run('COMMIT')
    } catch (error) {
      db.run('ROLLBACK')
      throw error
    }
  } finally {
    db.close()
  }
}

function processFallbackStatus(job: Job): void {
  const db = openDatastore()
  try {
    db.run('BEGIN IMMEDIATE')
    try {
      const current = db
        .query<
          {
            payload: string
            activity_id: number | null
            report_status: string
          },
          [string]
        >('SELECT payload, activity_id, report_status FROM bulk_jobs WHERE id = ?')
        .get(job.id)
      if (!current || current.report_status !== 'in_progress' || current.activity_id == null) {
        db.run('COMMIT')
        return
      }
      const payload = parseStoredPayload(JSON.parse(current.payload))
      const status = payload.kind === 'fallback' ? payload.remainingStatuses?.[0] : undefined
      const context = guardedContext(db, job)
      if (
        payload.kind !== 'fallback' ||
        payload.stage !== 'status' ||
        !status ||
        !context ||
        context.operation.definition.delivery.kind !== 'fallback'
      ) {
        db.run('COMMIT')
        return
      }
      const activity = db
        .query<{ date_heure: string }, [number]>(
          'SELECT date_heure FROM activites WHERE id_activite = ?'
        )
        .get(current.activity_id)
      if (!activity) throw new Error('Activité de simulation introuvable')
      updateStatusWithDb(db, {
        activity_id: current.activity_id,
        type: context.operation.definition.delivery.steps[payload.stepIndex]!.medium,
        statut: status,
        occurred_at: nextStatusTimestamp({ occurredAt: activity.date_heure }, clock.now())
      })
      const after = db
        .query<{ payload: string; report_status: string }, [string]>(
          'SELECT payload, report_status FROM bulk_jobs WHERE id = ?'
        )
        .get(job.id)
      if (after?.report_status === 'in_progress') {
        const afterPayload = parseStoredPayload(JSON.parse(after.payload))
        if (afterPayload.kind === 'fallback' && afterPayload.stage === 'status') {
          const remaining = afterPayload.remainingStatuses?.slice(1) ?? []
          if (remaining.length > 0) {
            db.run('UPDATE bulk_jobs SET run_at = ?, payload = ? WHERE id = ?', [
              new Date(
                clock.now().getTime() +
                  transitionDelay(
                    `bulk:${job.execution_id}:recipient:${job.item_id}:attempt:${afterPayload.stepIndex}`,
                    remaining[0]!
                  )
              ).toISOString(),
              stringifyStoredPayload({
                ...afterPayload,
                remainingStatuses: remaining
              }),
              job.id
            ])
          }
        }
      }
      db.run('COMMIT')
    } catch (error) {
      db.run('ROLLBACK')
      throw error
    }
  } finally {
    db.close()
  }
}

async function processRichSend(
  job: Job,
  payload: Extract<BulkItemPayload, { kind: 'rich_rcs' }>
): Promise<void> {
  let activity: Activity | null
  let rendered: { body: string; richContent: Record<string, unknown> } | null
  const db = openDatastore()
  try {
    db.run('BEGIN IMMEDIATE')
    try {
      const context = guardedContext(db, job)
      const current = db
        .query<{ payload: string; report_status: string }, [string]>(
          'SELECT payload, report_status FROM bulk_jobs WHERE id = ?'
        )
        .get(job.id)
      const currentPayload = current ? parseStoredPayload(JSON.parse(current.payload)) : null
      if (
        !context ||
        context.operation.definition.delivery.kind !== 'rich_rcs' ||
        current?.report_status !== 'in_progress' ||
        currentPayload?.kind !== 'rich_rcs' ||
        currentPayload.stage !== 'rich_send' ||
        currentPayload.nodeId !== payload.nodeId
      ) {
        db.run('COMMIT')
        return
      }
      const delivery = context.operation.definition.delivery
      const node = delivery.nodes.find((candidate) => candidate.id === currentPayload.nodeId)
      if (!node) throw new Error(`Nœud RCS introuvable : ${currentPayload.nodeId}`)
      rendered = renderContent(
        { body: node.body, richContent: node.richContent },
        delivery.placeholderBindings,
        currentPayload.row.values,
        new Date(context.confirmedAt)
      ) as { body: string; richContent: Record<string, unknown> }
      const key = `bulk:${job.execution_id}:recipient:${currentPayload.row.id_bail}:node:${node.id}`
      activity = createOutboundWithDb(db, {
        actor: context.actor,
        module: 'impayes',
        targetRef: currentPayload.row.id_bail,
        channel: 'rcs',
        recipient: currentPayload.row.telephone ?? '',
        destinataire: 'locataire',
        body: rendered.body,
        action: delivery.action,
        idempotencyKey: key,
        notifyCurrentManagers: context.operation.definition.notifyManager,
        requireBulkRun: {
          bulkOperationId: job.bulk_operation_id,
          executionId: job.execution_id
        }
      }).activity
      transactionHook?.('rich_created')
      const waitsForReply = collectRichRcsReplies(rendered.richContent).length > 0
      const nextPayload: BulkItemPayload = {
        ...currentPayload,
        stage: waitsForReply ? 'rich_wait_reply' : 'rich_wait_delivery'
      }
      const deadlineHours = waitsForReply ? delivery.replyTimeoutHours : 24
      db.run(
        `UPDATE bulk_jobs
         SET activity_id = ?, run_at = ?, payload = ?, last_error = NULL
         WHERE id = ?`,
        [
          activity.id,
          new Date(clock.now().getTime() + deadlineHours * 60 * 60 * 1000).toISOString(),
          stringifyStoredPayload(nextPayload),
          job.id
        ]
      )
      db.run('COMMIT')
    } catch (error) {
      db.run('ROLLBACK')
      throw error
    }
  } finally {
    db.close()
  }
  if (!activity || !rendered) return

  try {
    await sendRcsMessage({
      phone: toCmNumber(payload.row.telephone ?? ''),
      richContent: rendered.richContent,
      body: { content: rendered.body },
      reference: communicationReference(activity.id)
    })
    updateStatus({
      activity_id: activity.id,
      type: 'rcs',
      statut: 'sent',
      occurred_at: nextStatusTimestamp(activity, clock.now())
    })
  } catch (error) {
    console.error('[bulk.transport]', 'rich_rcs', error)
    updateStatus({
      activity_id: activity.id,
      type: 'rcs',
      statut: 'failed',
      occurred_at: nextStatusTimestamp(activity, clock.now())
    })
  }
}

function processRichTimeout(
  job: Job,
  payload: Extract<BulkItemPayload, { kind: 'rich_rcs' }>
): void {
  const db = openDatastore()
  try {
    db.run('BEGIN IMMEDIATE')
    try {
      const current = db
        .query<
          {
            payload: string
            report_status: string
            activity_id: number | null
          },
          [string]
        >(`SELECT payload, report_status, activity_id FROM bulk_jobs WHERE id = ?`)
        .get(job.id)
      const currentPayload = current ? parseStoredPayload(JSON.parse(current.payload)) : null
      if (
        current?.report_status === 'in_progress' &&
        currentPayload?.kind === 'rich_rcs' &&
        currentPayload.stage === payload.stage &&
        currentPayload.nodeId === payload.nodeId
      ) {
        const code = payload.stage === 'rich_wait_reply' ? 'reply_timeout' : 'delivery_timeout'
        finalizeBulkItemWithDb(db, {
          jobId: job.id,
          status: 'ko',
          outcome: { code, nodeId: payload.nodeId },
          currentActivityId: current.activity_id,
          completedAt: activityTimestamp(clock.now()),
          payload: currentPayload
        })
      }
      db.run('COMMIT')
    } catch (error) {
      db.run('ROLLBACK')
      throw error
    }
  } finally {
    db.close()
  }
}

export async function processJob(job: Job): Promise<void> {
  try {
    const payload = parseStoredPayload(JSON.parse(job.payload))
    if (payload.kind === 'fallback') {
      if (payload.stage === 'attempt') await processFallbackAttempt(job, payload)
      else if (payload.stage === 'status') processFallbackStatus(job)
    } else if (payload.stage === 'rich_send') {
      await processRichSend(job, payload)
    } else {
      processRichTimeout(job, payload)
    }
  } catch (error) {
    const db = openDatastore()
    try {
      const delay = Math.min(60_000, 250 * 2 ** Math.min(job.attempts, 8))
      db.run(
        `UPDATE bulk_jobs
         SET attempts = attempts + 1, last_error = ?, run_at = ?
         WHERE id = ? AND report_status = 'in_progress'`,
        [
          error instanceof Error ? error.message : String(error),
          new Date(clock.now().getTime() + delay).toISOString(),
          job.id
        ]
      )
    } finally {
      db.close()
    }
  }
}
