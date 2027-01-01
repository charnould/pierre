import { describe, expect, test } from 'bun:test'

import type { RelocationRotation } from '@pierre/shared/relocation'

import type { TenantRepaymentRow } from '@/features/repayment/lib/classify-tenants'

import {
  resolveRelocationEmail,
  resolveRelocationRcs,
  resolveRepaymentEmail,
  resolveRepaymentRcs
} from './module-messages'

const tenant = {
  id_bail: 'BAIL-1',
  id_client: 'CLI-1',
  solde_locataire: 120,
  emails_titulaires: 'locataire@example.org\ncotitulaire@example.org',
  telephones_titulaires: '0601020304\n0605060708'
} satisfies TenantRepaymentRow

const rotation: RelocationRotation = {
  id_dossier: 'LOT-9::BAIL-OUT',
  id_lot: 'LOT-9',
  id_bail_occupant: null,
  statut_patrimonial: 'en_exploitation',
  statut: 'vacant',
  etape: null,
  derniere_activite: null,
  referents: [],
  etiquettes: [],
  code_commune_insee: '21231',
  nom_commune: 'Dijon',
  batiment: 'Bat A',
  residence: null,
  entree: null,
  numero_etage: 1,
  adresse_voie: '5 rue Pasteur',
  gestion_hierarchie: null,
  nature_du_lot: 'logement',
  nombre_de_pieces: 3,
  surface_en_m2: 60,
  mode_financement: 'PLUS',
  loyer_mensuel_hors_charges_en_euros: 500,
  charges_mensuelles_en_euros: 80,
  classe_dpe: 'c',
  dpe_realise_le: '2024-02-01',
  annee_construction: 2000,
  est_en_qpv: false,
  est_avec_ascenseur: true,
  accessibilite: null,
  id_rpls: null,
  id_bail: 'BAIL-OUT',
  locataire_sortant: 'Dupont Jean',
  locataire_entrant: 'Durand Paul',
  debut_bail_le: '2026-07-01',
  bail_sortant: {
    id_bail: 'BAIL-OUT',
    id_client: 'CLI-OUT',
    noms_titulaires: 'Dupont Jean',
    emails_titulaires: 'sortant@example.org',
    telephones_titulaires: '+33611111111',
    fin_juridique_bail_le: '2026-05-31',
    liberation_physique_le: '2026-05-30'
  },
  bail_entrant: {
    id_bail: 'BAIL-IN',
    id_client: 'CLI-IN',
    id_candidature: 'CAND-1',
    noms_titulaires: 'Durand Paul',
    emails_titulaires: 'entrant@example.org',
    telephones_titulaires: '+33622222222',
    debut_bail_le: '2026-07-01'
  },
  jours_de_vacance: 16,
  perte_vacance_en_euros: 309,
  montant_travaux_ht_en_euros: null,
  montant_travaux_ht_par_m2: null,
  duree_travaux_en_jours: null,
  disponibilite_calculee_le: '2026-06-25',
  disponibilite_manuelle_le: null,
  disponibilite_du_logement_le: '2026-06-25',
  jours_conflit_entree: null,
  candidatures: [
    {
      id_candidature: 'CAND-1',
      noms_candidats: 'Durand Paul',
      emails_candidats: 'candidat@example.org',
      telephones_candidats: '+33633333333',
      contingent_reservataire: null,
      proposition_emise_le: '2026-06-01',
      proposition_expire_le: '2026-06-20',
      visite_logement_prevue_le: '2026-06-18',
      visite_logement_realisee_le: null,
      acceptation_candidat_le: null,
      refus_candidat_le: null,
      inscription_caleol_le: null,
      seance_caleol_prevue_le: null,
      seance_caleol_tenue_le: null,
      decision_caleol: null,
      rang_caleol: null
    }
  ],
  travaux: [],
  jalons: {
    VCO: { etat: 'absent', date: null },
    ELS: { etat: 'absent', date: null },
    INS: { etat: 'absent', date: null },
    CAL: { etat: 'absent', date: null },
    SIG: { etat: 'absent', date: null }
  },
  facettes: {
    commercialisation: ['En cours'],
    travaux: ['Sans travaux'],
    disponibilite_du_logement_le: []
  }
}

describe('module message resolution', () => {
  test('substitutes repayment placeholders identically', () => {
    expect(
      resolveRepaymentRcs(
        {
          kind: 'rcs',
          group: 'RCS',
          action: 'Relancer',
          label: 'Relance',
          body: 'Réf {{id_bail}}',
          sms_fallback: 'SMS {{id_bail}}',
          choices: []
        },
        tenant
      )
    ).toEqual({
      action: 'Relancer',
      body: 'Réf BAIL-1',
      sms_fallback: 'SMS BAIL-1',
      choices: []
    })

    const email = resolveRepaymentEmail(
      {
        kind: 'email',
        to: 'caf',
        group: 'CAF',
        action: 'Contacter la CAF',
        label: 'Quittances',
        subject: 'Dossier {{id_bail}}',
        body: 'Bonjour',
        email: 'caf@example.fr'
      },
      tenant
    )
    expect(email.toAddress).toBe('caf@example.fr')
    expect(email.subject).toBe('Dossier BAIL-1')
    expect(email.mailtoUrl.startsWith('mailto:caf@example.fr?')).toBe(true)
  })

  test('substitutes relocation placeholders and attaches explicit id_bail for sortant/entrant only', () => {
    const rcs = resolveRelocationRcs(
      {
        kind: 'rcs',
        to: 'candidat',
        group: 'Candidats',
        action: 'Planifier une visite',
        label: 'Visite',
        body: 'Bonjour {{ nom_destinataire }}, visite du {{ id_lot }} ({{ adresse_voie }}, {{ nom_commune }}) le {{ visite_logement_prevue_le }}.',
        sms_fallback: 'Visite {{ id_lot }}',
        choices: []
      },
      rotation,
      rotation.candidatures[0]!
    )
    expect(rcs.phone).toBe('+33633333333')
    expect(rcs.id_bail).toBeUndefined()
    expect(rcs.body).toBe(
      'Bonjour Durand Paul, visite du LOT-9 (5 rue Pasteur, Dijon) le 2026-06-18.'
    )

    const emailSortant = resolveRelocationEmail(
      {
        kind: 'email',
        to: 'sortant',
        group: 'Sortant',
        action: 'Planifier l’état des lieux de sortie',
        label: 'EDLS',
        subject: 'Fin bail {{ fin_juridique_bail_le }}',
        body: 'Bonjour {{ nom_locataire_sortant }}, dispo {{ disponibilite_du_logement_le }}.',
        email: null
      },
      rotation,
      null
    )
    expect(emailSortant.toAddress).toBe('sortant@example.org')
    expect(emailSortant.id_bail).toBe('BAIL-OUT')
    expect(emailSortant.subject).toBe('Fin bail 2026-05-31')
    expect(emailSortant.body).toBe('Bonjour Dupont Jean, dispo 2026-06-25.')

    const emailEntrant = resolveRelocationEmail(
      {
        kind: 'email',
        to: 'entrant',
        group: 'Entrant',
        action: 'Planifier l’état des lieux d’entrée',
        label: 'EDLE',
        subject: 'Entrée {{ debut_bail_le }}',
        body: 'Bonjour {{ nom_destinataire }}',
        email: null
      },
      rotation,
      null
    )
    expect(emailEntrant.toAddress).toBe('entrant@example.org')
    expect(emailEntrant.id_bail).toBe('BAIL-IN')
  })
})
