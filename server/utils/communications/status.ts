import type { Database } from 'bun:sqlite'

import {
  type Activity,
  activityTimestamp,
  type OutboundMessageActivity,
  type OutboundStatus,
  TERMINAL_OUTBOUND_STATUSES
} from '../../../shared/activities'
import {
  type ActiviteDbRow,
  append_status_history,
  get_activite_row_with_db,
  parse_details,
  parse_technique,
  row_to_activity,
  serialize_technique
} from '../activities/rows'
import { CommunicationsError } from './storage'

const FAILURE_REASON_LABELS: Record<string, string> = {
  failed: 'Échec d’acheminement',
  undelivered: 'Non distribué',
  expired: 'Expiré',
  rejected: 'Rejeté par le fournisseur',
  bounced: 'Rebond (adresse invalide)',
  returned: 'Courrier retourné (NPAI)',
  refused: 'Refusé par le destinataire',
  unclaimed: 'Non réclamé'
}

const normalize_provider_status = (
  raw: string
): {
  status: Extract<OutboundStatus, 'envoye' | 'distribue' | 'lu' | 'echoue'>
  defaultReason?: string
} => {
  const lowered = raw.trim().toLowerCase()
  if (lowered === 'sent' || lowered === 'envoye') return { status: 'envoye' }
  if (lowered === 'delivered' || lowered === 'distribue') return { status: 'distribue' }
  if (lowered === 'read' || lowered === 'opened' || lowered === 'lu') return { status: 'lu' }
  if (lowered === 'echoue' || lowered in FAILURE_REASON_LABELS) {
    return {
      status: 'echoue',
      defaultReason: FAILURE_REASON_LABELS[lowered] ?? 'Échec d’acheminement'
    }
  }
  throw new CommunicationsError(`Statut de livraison inconnu : ${raw}`, 'invalid_status')
}

const transition_allowed = (
  current: OutboundStatus,
  next: Extract<OutboundStatus, 'envoye' | 'distribue' | 'lu' | 'echoue'>,
  channel: string | null
): boolean => {
  if (TERMINAL_OUTBOUND_STATUSES.has(current)) return false
  if (current === 'soumis') return true
  if (current === 'envoye') return next === 'distribue' || next === 'lu' || next === 'echoue'
  if (current === 'distribue') {
    if (next === 'lu') return true
    if (next === 'echoue' && channel === 'email') return true
    return false
  }
  return false
}

export type UpdateStatusInput = {
  activity_id: number
  type?: string
  statut: string
  reason?: string
  occurred_at: string
  idempotency_key?: string
  id_externe?: string
}

export const project_communication_status_with_db = (
  db: Database,
  input: UpdateStatusInput
): {
  activity: Activity
  projected: boolean
  transition: { activity: OutboundMessageActivity; status: string; occurredAt: string } | null
} => {
  const occurred = new Date(input.occurred_at)
  if (Number.isNaN(occurred.getTime())) {
    throw new CommunicationsError('occurredAt invalide')
  }
  const occurredAt = activityTimestamp(occurred)

  const row = get_activite_row_with_db(db, input.activity_id)
  if (!row) throw new CommunicationsError('Communication introuvable', 'not_found')
  if (row.type !== 'message_sortant') {
    throw new CommunicationsError('Une communication entrante est immuable', 'forbidden')
  }

  const currentStatus = row.statut as OutboundStatus
  const { status: nextStatus, defaultReason } = normalize_provider_status(input.statut)

  if (!transition_allowed(currentStatus, nextStatus, row.canal)) {
    // Still attach reference_fournisseur if it was missing
    if (input.id_externe && !row.reference_fournisseur) {
      db.run('UPDATE activites SET reference_fournisseur = ? WHERE id_activite = ?', [
        input.id_externe,
        row.id_activite
      ])
    }
    return { activity: row_to_activity(row), projected: false, transition: null }
  }

  const currentDetails = parse_details('message_sortant', row.details)
  const technique = parse_technique(row.technique)
  const prevMod = technique.date_heure_modification ?? row.date_heure
  const nextMod = occurredAt > prevMod ? occurredAt : prevMod

  const nextDetails = {
    ...currentDetails,
    ...(nextStatus === 'echoue'
      ? { motif_echec: input.reason?.trim() || defaultReason || 'Échec d’acheminement' }
      : {}),
    historique_statuts: append_status_history(
      currentDetails.historique_statuts,
      currentStatus,
      row.date_heure,
      nextStatus,
      nextMod
    )
  }

  const isTerminalForTracking =
    nextStatus === 'lu' ||
    nextStatus === 'echoue' ||
    (nextStatus === 'distribue' && row.canal !== 'email')

  const nextTechnique = {
    ...technique,
    date_heure_modification: nextMod,
    suivi_envoi: isTerminalForTracking
      ? undefined
      : technique.suivi_envoi
        ? { ...technique.suivi_envoi, claimed_at: null, updated_at: nextMod }
        : undefined
  }

  const updated = db
    .query<ActiviteDbRow, [string, string, string | null, string | null, number]>(
      `UPDATE activites
       SET statut = ?, details = ?, reference_fournisseur = COALESCE(reference_fournisseur, ?), technique = ?
       WHERE id_activite = ?
       RETURNING *`
    )
    .get(
      nextStatus,
      JSON.stringify(nextDetails),
      input.id_externe ?? null,
      serialize_technique(nextTechnique),
      row.id_activite
    )
  if (!updated) throw new CommunicationsError('Communication introuvable', 'not_found')

  const activity = row_to_activity(updated) as OutboundMessageActivity
  return {
    activity,
    projected: true,
    transition: { activity, status: input.statut, occurredAt: nextMod }
  }
}
