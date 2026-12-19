import { Database } from 'bun:sqlite'

import {
  activityTimestamp,
  actorToken,
  type CommunicationChannel
} from '../../../shared/activities'
import type { PreviewRow, SimpleDeliveryStep } from '../../../shared/bulk-operations'
import {
  build_interactions,
  current_case_field_value,
  current_case_referents,
  insert_activite_row
} from '../activities/rows'
import { create_outbound_with_db } from '../communications/storage'
import { resolveStoredRepaymentPhase } from '../setup-store'

export const bulk_medium_to_channel = (
  medium: SimpleDeliveryStep['medium']
): CommunicationChannel => {
  switch (medium) {
    case 'rcs':
    case 'sms':
    case 'email':
      return medium
    case 'courrier':
      return 'courrier_simple'
    case 'lrar':
      return 'lettre_recommandee_avec_accuse_de_reception'
    case 'lre':
      return 'lettre_recommandee_electronique'
  }
}

const to_actor = (actor: string): string => (actor.startsWith('@') ? actor : actorToken(actor))

export const record_bulk_no_route = (
  db: Database,
  input: {
    actor: string
    executionId: string
    row: PreviewRow
    canauxTentes: CommunicationChannel[]
    action?: string | null
    notifyManager: boolean
    idempotencyKey: string
  }
): number | null => {
  try {
    const { activity } = create_outbound_with_db(db, {
      actor: to_actor(input.actor),
      module: 'impayes',
      targetRef: input.row.id_bail,
      channel: null,
      allowMissingRecipient: true,
      status: 'impossible',
      destinataire: 'locataire',
      action: input.action ?? null,
      motifEchec: 'aucune_coordonnee_valide',
      canauxTentes: input.canauxTentes.length > 0 ? input.canauxTentes : ['email'],
      notifyCurrentManagers: input.notifyManager,
      idempotencyKey: input.idempotencyKey
    })
    return activity.id
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error)
    if (message.includes('conflict') || message.includes('UNIQUE')) {
      const existing = db
        .query<{ id_activite: number }, [string]>(
          'SELECT id_activite FROM activites WHERE cle_idempotence = ? LIMIT 1'
        )
        .get(input.idempotencyKey)
      return existing?.id_activite ?? null
    }
    throw error
  }
}

export const apply_bucket_effect = (
  db: Database,
  input: {
    actor: string
    executionId: string
    row: PreviewRow
    bucketId: string
    notifyManager: boolean
  }
): boolean => {
  const prevRaw = current_case_field_value(db, 'impayes', input.row.id_bail, 'etape')
  const previous = resolveStoredRepaymentPhase(typeof prevRaw === 'string' ? prevRaw : null)
  const referents = input.notifyManager
    ? current_case_referents(db, 'impayes', input.row.id_bail)
    : []
  const interactions = build_interactions(db, '', referents)
  const now = activityTimestamp()
  try {
    insert_activite_row(db, {
      module: 'impayes',
      type: 'changement',
      id_dossier: input.row.id_bail,
      facets: {
        id_client: input.row.id_client,
        id_bail: input.row.id_bail,
        id_lot: typeof input.row.values['id_lot'] === 'string' ? input.row.values['id_lot'] : null,
        id_reclamation: null
      },
      date_heure: now,
      auteur: to_actor(input.actor),
      objet: 'etape',
      contenu: referents.length > 0 ? `Référent notifié : ${referents.join(', ')}` : null,
      details: { avant: previous, apres: input.bucketId },
      cle_idempotence: `bulk:${input.executionId}:recipient:${input.row.id_bail}:effect:bucket`,
      technique: Object.keys(interactions).length > 0 ? { interactions } : undefined
    })
    return true
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error)
    if (message.includes('UNIQUE')) return false
    throw error
  }
}
