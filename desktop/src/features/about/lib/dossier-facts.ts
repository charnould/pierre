import { formatCarlValue } from '@pierre/shared/carl'
import type { TimelineResponse } from '@pierre/shared/timeline'
import { UNIT_FACETS, type UnitRow, unitValues } from '@pierre/shared/units'

import { LEASE_STATUS_LABELS } from '@/shared/components/inspector/inspector-timeline-pane'
import { formatEuro, formatFrenchDate } from '@/shared/lib/format-fr'

export type DossierFact = { label: string; value: string; copyable?: boolean; late?: boolean }

const DEADLINE_LABELS: Record<string, string> = {
  debut_bail_le: 'Début du bail',
  fin_juridique_bail_le: 'Fin du bail',
  etat_des_lieux_entree_prevu_le: 'EDL d’entrée',
  pre_etat_des_lieux_sortie_prevu_le: 'Pré-EDL de sortie',
  etat_des_lieux_sortie_prevu_le: 'EDL de sortie',
  proposition_expire_le: 'Fin de proposition',
  visite_logement_prevue_le: 'Visite prévue',
  seance_caleol_prevue_le: 'CALEOL prévue',
  date_fin_moratoire: 'Fin du moratoire'
}

const COMMUNICATION_LABELS = {
  en_transit: 'Envoi en cours',
  echoue_non_resolu: 'Envoi échoué',
  entrant_sans_reponse: 'Sans réponse'
} as const

function present(facts: Array<Omit<DossierFact, 'value'> & { value?: string | null | false }>) {
  return facts.filter((fact): fact is DossierFact => Boolean(fact.value))
}

function join(...parts: Array<string | 0 | false | null | undefined>): string {
  return parts.filter(Boolean).join(' · ')
}

/** `unit` : la ligne choisie dans la recherche, seule source des données identifiantes. */
export function contextFacts(unit: UnitRow, timeline: TimelineResponse): DossierFact[] {
  const { bail, lot } = timeline
  const finances = bail?.finances
  const payment = finances?.dernier_encaissement_locataire
  const housingAid = finances?.dernier_versement_apl
  // Jamais les données d’une personne sur le dossier d’une autre.
  const tenant = bail?.id_client && bail.id_client === unit.id_client ? unit : null
  const address = lot
    ? unitValues(
        {
          ...lot,
          ids_lots_annexes: null,
          adresse_voie: lot.id_lot === unit.id_lot ? unit.adresse_voie : null
        },
        UNIT_FACETS.adresse.columns
      )
    : []
  const erpDates = Object.values(timeline.donnees_erp_au ?? {}).toSorted()
  return present([
    { label: 'Titulaire', value: tenant?.noms_titulaires?.replaceAll('\n', ', ') },
    { label: 'Téléphone', value: tenant?.telephones_titulaires?.replaceAll('\n', ', ') },
    { label: 'Courriel', value: tenant?.emails_titulaires?.replaceAll('\n', ', ') },
    {
      label: 'Solde',
      value:
        finances &&
        join(
          formatEuro(finances.solde_exigible_en_euros, true),
          finances.solde_exigible_en_euros > 0 &&
            finances.equivalent_mois_loyer &&
            `${finances.equivalent_mois_loyer.toLocaleString('fr-FR')} mois de loyer`
        )
    },
    {
      label: 'Dernier paiement',
      value:
        payment &&
        `${formatEuro(Math.abs(payment.variation_dette_en_euros), true)} le ${formatFrenchDate(payment.date)}`
    },
    {
      label: 'Dernière APL',
      value:
        housingAid &&
        `${formatEuro(Math.abs(housingAid.variation_dette_en_euros), true)} le ${formatFrenchDate(housingAid.date)}`
    },
    { label: 'Adresse', value: address.join(', ') },
    { label: 'Client', value: tenant?.id_client, copyable: true },
    { label: 'Lot', value: lot?.id_lot, copyable: true },
    {
      label: 'Statut',
      value: bail
        ? LEASE_STATUS_LABELS[bail.statut]
        : lot &&
          formatCarlValue(
            lot.statut_patrimonial === 'en_exploitation' ? 'vacant' : (lot.statut_patrimonial ?? '')
          )
    },
    { label: 'Entrée', value: formatFrenchDate(bail?.debut_bail_le) },
    {
      label: 'Sortie',
      value: formatFrenchDate(bail?.liberation_physique_le ?? bail?.fin_juridique_bail_le)
    },
    { label: 'Assurance', value: formatFrenchDate(bail?.echeance_assurance_habitation_le) },
    {
      label: 'Logement',
      value:
        lot &&
        join(
          lot.nature_du_lot !== 'logement' && formatCarlValue(lot.nature_du_lot ?? ''),
          lot.nombre_de_pieces && `T${lot.nombre_de_pieces}`,
          lot.surface_en_m2 && `${lot.surface_en_m2.toLocaleString('fr-FR')} m²`,
          lot.classe_dpe && `DPE ${lot.classe_dpe}`
        )
    },
    { label: 'Données au', value: formatFrenchDate(erpDates[0]) },
    { label: 'Non livré', value: timeline.tables_absentes?.map(formatCarlValue).join(', ') }
  ])
}

export function openFacts({ en_cours: open }: TimelineResponse): DossierFact[] {
  return present([
    ...open.echeances
      .filter(({ type }) => type !== 'echeance_assurance_habitation_le')
      .map((item) => ({
        label: DEADLINE_LABELS[item.type] ?? formatCarlValue(item.type.replace(/_le$/, '')),
        value: formatFrenchDate(item.date),
        late: item.en_retard
      })),
    ...open.taches.map((item) => ({
      label: 'Tâche',
      value: join(item.objet, formatFrenchDate(item.echeance_le)),
      late: item.en_retard
    })),
    ...open.communications.map((item) => ({
      label: 'Message',
      value: join(COMMUNICATION_LABELS[item.etat], formatFrenchDate(item.date))
    })),
    ...open.reclamations.map((item) => ({
      label: 'Réclamation',
      value: join(
        formatCarlValue(item.motif ?? item.domaine ?? '') || item.id_reclamation,
        formatFrenchDate(item.date_heure_creation)
      )
    })),
    ...open.commandes_travaux.map((item) => ({
      label: 'Travaux',
      value: join(
        item.nom_prestataire ?? item.id_commande,
        formatFrenchDate(item.fin_travaux_prevue_le)
      ),
      late: item.en_retard
    })),
    ...(open.candidatures ?? []).map((item) => ({
      label: 'Candidature',
      value: item.id_candidature
    }))
  ]).toSorted((a, b) => Number(b.late ?? false) - Number(a.late ?? false))
}
