import { describe, expect, it } from 'bun:test'

import type { TimelineResponse } from '@pierre/shared/timeline'
import type { UnitRow } from '@pierre/shared/units'

import { contextFacts, openFacts } from './dossier-facts'

const UNIT: UnitRow = {
  id_lot: 'LOT-1',
  id_client: 'C-1',
  noms_titulaires: 'DUPONT Camille\nDUPONT Paul',
  telephones_titulaires: '+33612345678',
  adresse_voie: '12 rue de l’Église'
}
const TIMELINE: TimelineResponse = {
  a_la_date: '2027-01-01',
  cible: { type: 'bail', id: 'B-1' },
  donnees_erp_au: { baux: '2026-12-31T06:00:00', patrimoine: '2026-12-30T06:00:00' },
  bail: {
    id_bail: 'B-1',
    id_client: 'C-1',
    statut: 'actif',
    debut_bail_le: '2021-03-01',
    finances: {
      solde_exigible_en_euros: 1680.5,
      equivalent_mois_loyer: 3,
      dernier_encaissement_locataire: { date: '2026-10-02', variation_dette_en_euros: -120 },
      evolution_mensuelle: []
    }
  },
  lot: {
    id_lot: 'LOT-1',
    nature_du_lot: 'logement',
    nombre_de_pieces: 3,
    numero_etage: 0,
    batiment: 'B',
    nom_commune: 'Dijon',
    statut_patrimonial: 'en_exploitation'
  },
  en_cours: {
    echeances: [],
    communications: [],
    reclamations: [],
    commandes_travaux: [],
    taches: []
  },
  evenements: []
}

function facts(timeline: TimelineResponse, unit = UNIT) {
  return Object.fromEntries(
    contextFacts(unit, timeline).map(({ label, value }) => [label, value.replaceAll(/\s/gu, ' ')])
  )
}

describe('contextFacts', () => {
  it('shows every present fact, and no row for an absent one', () => {
    expect(facts(TIMELINE)).toEqual({
      Titulaire: 'DUPONT Camille, DUPONT Paul',
      Téléphone: '+33612345678',
      Solde: '1 680,50 € · 3 mois de loyer',
      'Dernier paiement': '120,00 € le 02/10/2026',
      Adresse: '12 rue de l’Église, RDC, bâtiment B, Dijon',
      Client: 'C-1',
      Lot: 'LOT-1',
      Statut: 'Actif',
      Entrée: '01/03/2021',
      Logement: 'T3',
      'Données au': '30/12/2026'
    })
  })

  it('never shows the chosen tenant on someone else’s dossier', () => {
    const other = facts({ ...TIMELINE, bail: { ...TIMELINE.bail!, id_client: 'C-2' } })
    expect(other['Titulaire']).toBeUndefined()
    expect(other['Téléphone']).toBeUndefined()
    expect(other['Client']).toBeUndefined()
  })

  it('never keeps the address of another unit', () => {
    const moved = facts({ ...TIMELINE, lot: { ...TIMELINE.lot!, id_lot: 'LOT-2' } })
    expect(moved['Adresse']).toBe('RDC, bâtiment B, Dijon')
  })

  it('describes a vacant unit', () => {
    const { bail: _bail, ...vacant } = TIMELINE
    expect(facts(vacant)).toMatchObject({ Statut: 'Vacant', Lot: 'LOT-1' })
    expect(facts(vacant)['Solde']).toBeUndefined()
  })
})

describe('openFacts', () => {
  it('lists open items, late first, without the insurance deadline already in context', () => {
    expect(
      openFacts({
        ...TIMELINE,
        en_cours: {
          ...TIMELINE.en_cours,
          echeances: [
            { date: '2026-11-30', type: 'echeance_assurance_habitation_le', ref: 'B-1' },
            { date: '2027-02-01', type: 'etat_des_lieux_sortie_prevu_le', ref: 'B-1' },
            { date: '2026-12-01', type: 'visite_conseil_prevue_le', ref: 'B-1', en_retard: true }
          ],
          communications: [
            {
              etat: 'entrant_sans_reponse',
              date: '2026-12-18',
              module: 'reclamations',
              ref: 'R',
              canal: 'rcs',
              acteur: 'locataire'
            }
          ]
        }
      }).map(({ label, value, late }) => [label, value, late ?? false])
    ).toEqual([
      ['Visite conseil prevue', '01/12/2026', true],
      ['EDL de sortie', '01/02/2027', false],
      ['Message', 'Sans réponse · 18/12/2026', false]
    ])
  })
})
