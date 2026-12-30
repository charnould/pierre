import type { ActivityModule } from './activities'

export type LeaseStatus =
  'a_venir' | 'actif' | 'en_preavis' | 'occupant_sans_droit_ni_titre' | 'termine'

export type TimelineAnchor = {
  type: 'bail' | 'reclamation' | 'lot'
  id: string
}

type AlertCode =
  | 'occupant_sans_droit_ni_titre'
  | 'assurance_expiree'
  | 'assurance_a_renouveler'
  | 'integrite_menacee'
  | 'jalon_depasse'
  | 'commande_en_retard'
  | 'tache_en_retard'
  | 'communication_echouee'
  | 'message_locataire_sans_reponse'
  | 'apl_non_percue_recemment'
  | 'rejet_paiement_recent'
  | 'moratoire_bdf_proche_ou_echu'

export type TimelineAlert = {
  code: AlertCode
  ref: string
  depuis_le?: string
  echeance_le?: string
  detail?: string
}

export type TimelineLot = {
  id_lot: string
  ids_lots_annexes?: string[]
  nature_du_lot?: string
  statut_patrimonial?: string
  nom_commune?: string
  code_departement?: string
  residence?: string
  batiment?: string
  entree?: string
  numero_etage?: number
  nombre_de_pieces?: number
  surface_en_m2?: number
  annee_construction?: number
  classe_dpe?: string
  est_en_qpv?: boolean
  est_avec_ascenseur?: boolean
  accessibilite?: string
  mode_financement?: string
  gestion_hierarchie?: string
  loyer_mensuel_hors_charges_en_euros?: number
  charges_mensuelles_en_euros?: number
}

export type TimelineMonthlyEvolution = {
  mois: string
  debits_en_euros: number
  credits_en_euros: number
  dont_locataire_en_euros?: number
  dont_apl_en_euros?: number
  variation_en_euros: number
  solde_en_euros: number
}

export type TimelinePaymentMarker = {
  date: string
  variation_dette_en_euros: number
}

export type TimelineFinances = {
  solde_exigible_en_euros: number
  echeances_futures_en_euros?: number
  equivalent_mois_loyer?: number
  dernier_encaissement_locataire?: TimelinePaymentMarker | null
  dernier_versement_apl?: TimelinePaymentMarker | null
  evolution_mensuelle: TimelineMonthlyEvolution[]
}

export type TimelineCaseTracking = {
  etape?: string
  referents?: string[]
  etiquettes?: string[]
  dossier?: Record<string, unknown>
}

export type TimelineLease = {
  id_bail: string
  id_client?: string
  id_lot_principal?: string
  id_candidature?: string
  type_titulaire?: string
  statut: LeaseStatus
  debut_bail_le?: string
  echeance_assurance_habitation_le?: string
  conge_recu_le?: string
  fin_juridique_bail_le?: string
  liberation_physique_le?: string
  motif_fin_bail?: string
  finances?: TimelineFinances | null
  suivi?: Record<string, TimelineCaseTracking>
}

export type RelatedLease = {
  id_bail: string
  id_lot_principal?: string
  statut: LeaseStatus
  debut_bail_le?: string
  fin_juridique_bail_le?: string
  liberation_physique_le?: string
  motif_fin_bail?: string
  solde_exigible_en_euros?: number | null
}

export type TimelineDeadline = {
  date: string
  type: string
  ref: string
  en_retard?: true
}

export type TimelineOpenCommunication = {
  etat: 'en_transit' | 'echoue_non_resolu' | 'entrant_sans_reponse'
  date: string
  module: ActivityModule
  ref: string
  fil?: string
  canal: string
  acteur: string
  action?: string
  motif_echec?: string
  extrait?: string
}

export type TimelineOpenClaim = {
  id_reclamation: string
  date_heure_creation: string
  canal_entree?: string
  service_en_charge_hierarchie?: string
  domaine?: string
  motif?: string
  integrite?: string
  ton?: string
  metiers?: string[]
  ouvrages?: string[]
  lieux?: string[]
  espaces?: string[]
  imputations?: string[]
  signaux?: string[]
  message_initial?: string
  commandes_liees?: string[]
  suivi?: {
    etape?: string
    referents?: string[]
    etiquettes?: string[]
  }
}

export type TimelineOpenWorkOrder = {
  id_commande: string
  id_reclamation?: string
  contexte_intervention?: string
  nom_prestataire?: string
  montant_engage_ht_en_euros?: number
  montant_facture_ht_en_euros?: number
  montant_facture_ttc_en_euros?: number
  prestations?: string[]
  actes?: string[]
  metiers?: string[]
  ouvrages?: string[]
  lieux?: string[]
  espaces?: string[]
  imputations?: string[]
  signaux?: string[]
  commande_emise_le?: string
  debut_travaux_prevu_le?: string
  debut_travaux_reel_le?: string
  fin_travaux_prevue_le?: string
  en_retard?: true
}

export type TimelineOpenTask = {
  id_activite?: number
  module: ActivityModule
  ref: string
  objet: string
  assignes: string[]
  cree_le: string
  echeance_le?: string
  en_retard?: true
  contenu?: string
}

export type TimelineOpenApplication = {
  id_candidature: string
  id_lot: string
  contingent_reservataire?: string
  proposition_emise_le?: string
  proposition_expire_le?: string
  visite_logement_prevue_le?: string
  visite_logement_realisee_le?: string
  seance_caleol_prevue_le?: string
  decision_caleol?: string
  rang_caleol?: number
}

export type TimelineEvent = {
  date: string
  type: string
  module?: ActivityModule
  fil?: string
  acteur: string
  ref: string
  /** Desktop session only — omitted on smolVM Bearer calls. */
  id_activite?: number
  [key: string]: unknown
}

export type TimelineResponse = {
  a_la_date: string
  cible: TimelineAnchor
  donnees_erp_au?: Record<string, string>
  tables_absentes?: string[]
  couverture?: {
    depuis: string
    evenements_omis: number
  }
  alertes?: TimelineAlert[]
  lot?: TimelineLot
  bail?: TimelineLease
  autres_baux?: RelatedLease[]
  en_cours: {
    echeances: TimelineDeadline[]
    communications: TimelineOpenCommunication[]
    reclamations: TimelineOpenClaim[]
    commandes_travaux: TimelineOpenWorkOrder[]
    taches: TimelineOpenTask[]
    candidatures?: TimelineOpenApplication[]
  }
  evenements: TimelineEvent[]
}
