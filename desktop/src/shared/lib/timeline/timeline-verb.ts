import {
  type Activity,
  type ActivityListItem,
  type ActivityType,
  type CommunicationChannel,
  communicationChannelLabel
} from '@pierre/shared/activities'

const CHANNEL_NOUNS: Record<CommunicationChannel, string> = {
  rcs: 'un RCS',
  sms: 'un SMS',
  email: 'un courriel',
  courrier_simple: 'un courrier postal simple',
  lettre_recommandee_avec_accuse_de_reception:
    'une lettre recommandée avec accusé de réception (LRAR)',
  envoi_recommande_electronique: 'un envoi recommandé électronique (ERE)',
  lettre_recommandee_electronique: 'une lettre recommandée électronique (LRE)',
  erp: 'un message ERP'
}

const BOOST_NOUNS: Record<ActivityType, string> = {
  note: 'note',
  tache: 'tâche',
  message_sortant: 'communication',
  message_entrant: 'communication',
  changement: 'mise à jour de dossier',
  dossier_impayes: 'plan d’apurement',
  campagne: 'traitement de masse',
  automatisation: 'rapport',
  collecte: 'réponse de collecte',
  brouillon_ia: 'document',
  attestation_assurance: 'attestation d’assurance'
}

const RELOCATION_VERBS: Record<string, string> = {
  disponibilite_du_logement_le: 'a modifié la disponibilité du logement',
  pre_etat_des_lieux_sortie_prevu_le: 'a planifié la visite-conseil',
  pre_etat_des_lieux_sortie_realise_le: 'a enregistré la visite-conseil',
  etat_des_lieux_sortie_prevu_le: 'a planifié l’état des lieux de sortie',
  etat_des_lieux_sortie_realise_le: 'a enregistré l’état des lieux de sortie',
  signature_bail_le: 'a enregistré la signature du bail',
  etat_des_lieux_entree_prevu_le: 'a planifié l’état des lieux d’entrée',
  etat_des_lieux_entree_realise_le: 'a enregistré l’état des lieux d’entrée'
}

const FIXED: Record<string, string> = {
  automatisation: 'a publié un rapport',
  collecte: 'a reçu une réponse',
  campagne: 'a exécuté un traitement de masse',
  'tache:termine': 'a réalisé une tâche',
  'tache:ignore': 'a ignoré une tâche',
  'dossier_impayes:cloture': 'a clôturé un plan d’apurement',
  'dossier_impayes:finalise': 'a finalisé un plan d’apurement',
  'brouillon_ia:finalise': 'a finalisé un document',
  'attestation_assurance:valide': 'a validé l’attestation d’assurance',
  'attestation_assurance:rejete': 'a rejeté l’attestation d’assurance',
  'attestation_assurance:rouvert': 'a rouvert l’arbitrage de l’attestation'
}

export function timelineActivityVerb(
  row: Activity & { boost?: ActivityListItem['boost'] }
): string {
  if (row.boost) {
    const mark = row.boost.emoji.trim()
    return `a boosté votre ${BOOST_NOUNS[row.type] ?? 'action'}${mark ? ` ${mark}` : ''}`
  }
  const hit = FIXED[row.type] ?? (row.status ? FIXED[`${row.type}:${row.status}`] : undefined)
  if (hit) return hit

  switch (row.type) {
    case 'note':
      return row.updatedAt ? 'a modifié une note' : 'a laissé une note'
    case 'tache':
      return row.updatedAt ? 'a modifié une tâche' : 'a créé une tâche'
    case 'dossier_impayes':
      return row.updatedAt ? 'a modifié un plan d’apurement' : 'a créé un plan d’apurement'
    case 'attestation_assurance':
      return 'a pré-analysé une attestation d’assurance'
    case 'brouillon_ia':
      return row.details.evaluation
        ? 'a évalué un document'
        : row.updatedAt
          ? 'a régénéré un document'
          : 'a généré un document'
    case 'message_entrant':
      return `a répondu par ${communicationChannelLabel(row.channel)}`
    case 'message_sortant': {
      if (row.status === 'impossible') return 'n’a trouvé aucune route exploitable'
      if (row.status === 'importe') return 'a importé un courriel'
      if (row.status === 'hors_envoi' && row.module !== 'assurances')
        return 'a appliqué un traitement de masse'
      const verb = row.channel ? `a envoyé ${CHANNEL_NOUNS[row.channel]}` : 'a envoyé un message'
      return row.details.action ? `${verb} · ${row.details.action}` : verb
    }
    case 'changement': {
      if (row.subject === 'etape')
        return row.module === 'impayes' ? 'a changé la phase' : 'a déplacé le dossier de panier'
      if (row.subject === 'referents') {
        const hadPrev = Array.isArray(row.details.avant)
          ? row.details.avant.length > 0
          : Boolean(row.details.avant)
        return hadPrev ? 'a réaffecté le dossier' : 'a affecté le dossier'
      }
      if (row.subject === 'etiquettes') return 'a mis à jour les tags'
      if (row.subject === 'pause')
        return row.details.apres === 'oui' ? 'a mis en pause les relances' : 'a repris les relances'
      return RELOCATION_VERBS[row.subject] ?? `a modifié ${row.subject}`
    }
    default:
      return ''
  }
}
