import {
  type Activity,
  type ActivityListItem,
  type ActivityType,
  type CommunicationChannel,
  communicationChannelLabel
} from '@/shared/types/activities'

function channelNoun(channel: CommunicationChannel): string {
  switch (channel) {
    case 'rcs':
      return 'un RCS'
    case 'sms':
      return 'un SMS'
    case 'email':
      return 'un courriel'
    case 'courrier_simple':
      return 'un courrier postal simple'
    case 'lettre_recommandee_avec_accuse_de_reception':
      return 'une lettre recommandée avec accusé de réception (LRAR)'
    case 'envoi_recommande_electronique':
      return 'un envoi recommandé électronique (ERE)'
    case 'lettre_recommandee_electronique':
      return 'une lettre recommandée électronique (LRE)'
  }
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

const RELOCATION_DATE_CHANGE_VERBS: Record<string, string> = {
  disponibilite_du_logement_le: 'a modifié la disponibilité du logement',
  pre_etat_des_lieux_sortie_prevu_le: 'a planifié la visite-conseil',
  pre_etat_des_lieux_sortie_realise_le: 'a enregistré la visite-conseil',
  etat_des_lieux_sortie_prevu_le: 'a planifié l’état des lieux de sortie',
  etat_des_lieux_sortie_realise_le: 'a enregistré l’état des lieux de sortie',
  signature_bail_le: 'a enregistré la signature du bail',
  etat_des_lieux_entree_prevu_le: 'a planifié l’état des lieux d’entrée',
  etat_des_lieux_entree_realise_le: 'a enregistré l’état des lieux d’entrée'
}

export function timelineActivityVerb(
  row: Activity & { boost?: ActivityListItem['boost'] }
): string {
  if (row.boost) {
    const noun = BOOST_NOUNS[row.type] ?? 'action'
    const mark = row.boost.emoji.trim()
    return mark ? `a boosté votre ${noun} ${mark}` : `a boosté votre ${noun}`
  }

  switch (row.type) {
    case 'note':
      return row.updatedAt ? 'a modifié une note' : 'a laissé une note'
    case 'tache':
      if (row.status === 'termine') return 'a réalisé une tâche'
      if (row.status === 'ignore') return 'a ignoré une tâche'
      return row.updatedAt ? 'a modifié une tâche' : 'a créé une tâche'
    case 'message_sortant': {
      if (row.status === 'impossible') return 'n’a trouvé aucune route exploitable'
      if (row.status === 'importe') return 'a importé un courriel'
      if (row.status === 'hors_envoi') {
        if (row.module === 'assurances') {
          const verb = row.channel ? `a envoyé ${channelNoun(row.channel)}` : 'a envoyé un message'
          const action = row.details.action
          return action ? `${verb} · ${action}` : verb
        }
        return 'a appliqué un traitement de masse'
      }
      const verb = row.channel ? `a envoyé ${channelNoun(row.channel)}` : 'a envoyé un message'
      const action = row.details.action
      return action ? `${verb} · ${action}` : verb
    }
    case 'message_entrant':
      return `a répondu par ${communicationChannelLabel(row.channel)}`
    case 'changement': {
      if (row.subject === 'etape') {
        return row.module === 'impayes' ? 'a changé la phase' : 'a déplacé le dossier de panier'
      }
      if (row.subject === 'referents') {
        const hadPrev = Array.isArray(row.details.avant)
          ? row.details.avant.length > 0
          : Boolean(row.details.avant)
        return hadPrev ? 'a réaffecté le dossier' : 'a affecté le dossier'
      }
      if (row.subject === 'etiquettes') return 'a mis à jour les tags'
      if (row.subject === 'pause') {
        return row.details.apres === 'oui' ? 'a mis en pause les relances' : 'a repris les relances'
      }
      const dateVerb = RELOCATION_DATE_CHANGE_VERBS[row.subject]
      if (dateVerb) return dateVerb
      return `a modifié ${row.subject}`
    }
    case 'dossier_impayes':
      if (row.status === 'cloture') return 'a clôturé un plan d’apurement'
      if (row.status === 'finalise') return 'a finalisé un plan d’apurement'
      return row.updatedAt ? 'a modifié un plan d’apurement' : 'a créé un plan d’apurement'
    case 'brouillon_ia':
      if (row.status === 'finalise') return 'a finalisé un document'
      if (row.details.evaluation) return 'a évalué un document'
      return row.updatedAt ? 'a régénéré un document' : 'a généré un document'
    case 'automatisation':
      return 'a publié un rapport'
    case 'collecte':
      return 'a reçu une réponse'
    case 'campagne':
      return 'a exécuté un traitement de masse'
    case 'attestation_assurance':
      if (row.status === 'valide') return 'a validé l’attestation d’assurance'
      if (row.status === 'rejete') return 'a rejeté l’attestation d’assurance'
      if (row.status === 'rouvert') return 'a rouvert l’arbitrage de l’attestation'
      return 'a pré-analysé une attestation d’assurance'
  }
}
