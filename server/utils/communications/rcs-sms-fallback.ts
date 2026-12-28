import { Database } from 'bun:sqlite'

import {
  type Activity,
  isHumanActor,
  type OutboundMessageActivity
} from '../../../shared/activities'
import {
  getActiviteRowWithDb,
  getActivityWithDb,
  parseDetails,
  parseTechnique
} from '../activities/rows'
import { armBulkScheduler } from '../bulk/scheduler/queue'
import { markSmsCompatible } from '../contacts'
import { openDatastore } from '../datastore-db'
import { updateStatusWithDb } from '../delivery-status'
import { CommunicationsError, createOutboundWithDb } from './storage'

function smsFallbackKey(rcsId: number): string {
  return `fallback:rcs:${rcsId}:sms`
}

function findSmsFallbackWithDb(db: Database, rcsId: number): OutboundMessageActivity | null {
  const existing = db
    .query<{ id_activite: number }, [string]>(
      'SELECT id_activite FROM activites WHERE cle_idempotence = ? LIMIT 1'
    )
    .get(smsFallbackKey(rcsId))
  return existing ? (getActivityWithDb(db, existing.id_activite) as OutboundMessageActivity) : null
}

function createSmsFallbackWithDb(db: Database, rcsId: number): OutboundMessageActivity | null {
  const row = getActiviteRowWithDb(db, rcsId)
  if (!row || row.type !== 'message_sortant' || row.canal !== 'rcs') return null
  if (!isHumanActor(row.auteur)) return null

  // Do not run ad-hoc SMS fallback for bulk jobs (bulk has its own fallback scheduler)
  const isBulkJob =
    db
      .query<{ n: number }, [number]>('SELECT 1 AS n FROM bulk_jobs WHERE activity_id = ? LIMIT 1')
      .get(rcsId) != null
  if (isBulkJob) return null

  const technique = parseTechnique(row.technique)
  const recipient = technique.coordonnee_destinataire
  if (!recipient) return null
  const smsBody = technique.secours_sms ?? row.contenu
  if (!smsBody) return null

  const existing = findSmsFallbackWithDb(db, rcsId)
  if (existing) return existing

  const details = parseDetails('message_sortant', row.details)
  markSmsCompatible(db, recipient)
  return createOutboundWithDb(db, {
    actor: 'automatisation',
    module: row.module as Activity['module'],
    targetRef: row.id_dossier,
    channel: 'sms',
    recipient,
    destinataire: details.destinataire,
    body: smsBody,
    action: details.action ?? null,
    basculeDepuis: 'rcs',
    threadId: row.id_fil ?? row.id_activite,
    idempotencyKey: smsFallbackKey(rcsId)
  }).activity
}

export function settleDefinitiveRcsFailure(
  activityId: number,
  occurredAt: string
): { activity: Activity; smsFallback: OutboundMessageActivity | null } {
  const db = openDatastore()
  let result: ReturnType<typeof updateStatusWithDb>
  let smsFallback: OutboundMessageActivity | null
  try {
    db.run('BEGIN IMMEDIATE')
    const source = getActiviteRowWithDb(db, activityId)
    if (!source) {
      throw new CommunicationsError('Communication introuvable', 'not_found')
    }
    if (source.canal !== 'rcs') {
      throw new CommunicationsError('La communication n’est pas un RCS', 'invalid_body')
    }
    result = updateStatusWithDb(db, {
      activity_id: activityId,
      type: 'rcs',
      statut: 'failed',
      occurred_at: occurredAt
    })
    smsFallback = result.projected
      ? createSmsFallbackWithDb(db, activityId)
      : findSmsFallbackWithDb(db, activityId)
    db.run('COMMIT')
  } catch (error) {
    db.run('ROLLBACK')
    throw error
  } finally {
    db.close()
  }
  if (result!.fallbackScheduled) queueMicrotask(armBulkScheduler)
  return { activity: result!.activity, smsFallback }
}
