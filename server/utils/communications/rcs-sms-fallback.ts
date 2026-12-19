import { Database } from 'bun:sqlite'

import {
  type Activity,
  isHumanActor,
  type OutboundMessageActivity
} from '../../../shared/activities'
import {
  get_activite_row_with_db,
  get_activity_with_db,
  parse_details,
  parse_technique
} from '../activities/rows'
import { arm_bulk_scheduler } from '../bulk/scheduler/queue'
import { mark_sms_compatible } from '../contacts'
import { openDatastore } from '../datastore-db'
import { update_status_with_db } from '../delivery-status'
import { CommunicationsError, create_outbound_with_db } from './storage'

const sms_fallback_key = (rcsId: number): string => `fallback:rcs:${rcsId}:sms`

const find_sms_fallback_with_db = (db: Database, rcsId: number): OutboundMessageActivity | null => {
  const existing = db
    .query<{ id_activite: number }, [string]>(
      'SELECT id_activite FROM activites WHERE cle_idempotence = ? LIMIT 1'
    )
    .get(sms_fallback_key(rcsId))
  return existing
    ? (get_activity_with_db(db, existing.id_activite) as OutboundMessageActivity)
    : null
}

const create_sms_fallback_with_db = (
  db: Database,
  rcsId: number
): OutboundMessageActivity | null => {
  const row = get_activite_row_with_db(db, rcsId)
  if (!row || row.type !== 'message_sortant' || row.canal !== 'rcs') return null
  if (!isHumanActor(row.auteur)) return null

  // Do not run ad-hoc SMS fallback for bulk jobs (bulk has its own fallback scheduler)
  const isBulkJob =
    db
      .query<{ n: number }, [number]>('SELECT 1 AS n FROM bulk_jobs WHERE activity_id = ? LIMIT 1')
      .get(rcsId) != null
  if (isBulkJob) return null

  const technique = parse_technique(row.technique)
  const recipient = technique.coordonnee_destinataire
  if (!recipient) return null
  const smsBody = technique.secours_sms ?? row.contenu
  if (!smsBody) return null

  const existing = find_sms_fallback_with_db(db, rcsId)
  if (existing) return existing

  const details = parse_details('message_sortant', row.details)
  mark_sms_compatible(db, recipient)
  return create_outbound_with_db(db, {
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
    idempotencyKey: sms_fallback_key(rcsId)
  }).activity
}

export const settle_definitive_rcs_failure = (
  activity_id: number,
  occurred_at: string
): { activity: Activity; smsFallback: OutboundMessageActivity | null } => {
  const db = openDatastore()
  let result: ReturnType<typeof update_status_with_db>
  let smsFallback: OutboundMessageActivity | null = null
  try {
    db.run('BEGIN IMMEDIATE')
    const source = get_activite_row_with_db(db, activity_id)
    if (!source) {
      throw new CommunicationsError('Communication introuvable', 'not_found')
    }
    if (source.canal !== 'rcs') {
      throw new CommunicationsError('La communication n’est pas un RCS', 'invalid_body')
    }
    result = update_status_with_db(db, {
      activity_id,
      type: 'rcs',
      statut: 'failed',
      occurred_at
    })
    smsFallback = result.projected
      ? create_sms_fallback_with_db(db, activity_id)
      : find_sms_fallback_with_db(db, activity_id)
    db.run('COMMIT')
  } catch (error) {
    db.run('ROLLBACK')
    throw error
  } finally {
    db.close()
  }
  if (result!.fallbackScheduled) queueMicrotask(arm_bulk_scheduler)
  return { activity: result!.activity, smsFallback }
}
