import { describe, expect, it } from 'bun:test'

import { aggregateWorkOrders } from '../../../utils/work-orders'

describe('aggregateWorkOrders', () => {
  it('sums signed amounts with 2-decimal rounding, merges qualifications, and picks MIN start / MAX end dates', () => {
    const orders = aggregateWorkOrders([
      {
        id_prestation: 'CMD-1-01',
        id_commande: 'CMD-1',
        id_lot: 'LOT-1',
        id_bail: 'BAIL-1',
        id_reclamation: 'REC-1',
        contexte_intervention: 'relocation',
        nom_prestataire: 'Peinture 21',
        libelle_prestation: 'Peinture séjour',
        montant_engage_ht_en_euros: 500.1,
        montant_facture_ht_en_euros: 500.1,
        montant_facture_ttc_en_euros: 550.11,
        commande_emise_le: '2026-05-10',
        debut_travaux_prevu_le: '2026-05-15',
        fin_travaux_prevue_le: '2026-05-20',
        debut_travaux_reel_le: '2026-05-16',
        fin_travaux_reelle_le: '2026-05-21',
        facturation_soldee_le: null,
        _mario_output: JSON.stringify({
          corps_etat: ['peinture'],
          acte: ['intervention'],
          espaces: ['sejour']
        })
      },
      {
        id_prestation: 'CMD-1-02',
        id_commande: 'CMD-1',
        id_lot: 'LOT-1',
        id_bail: 'BAIL-1',
        id_reclamation: 'REC-2',
        contexte_intervention: 'relocation',
        nom_prestataire: 'Peinture 21',
        libelle_prestation: 'Remise commerciale',
        montant_engage_ht_en_euros: -35.05,
        montant_facture_ht_en_euros: -35.05,
        montant_facture_ttc_en_euros: -38.55,
        commande_emise_le: '2026-05-10',
        debut_travaux_prevu_le: '2026-05-12',
        fin_travaux_prevue_le: '2026-05-25',
        debut_travaux_reel_le: '2026-05-14',
        fin_travaux_reelle_le: '2026-05-26',
        facturation_soldee_le: '2026-06-02',
        _mario_output: JSON.stringify({
          corps_etat: ['peinture', 'sol'],
          acte: ['intervention']
        })
      }
    ])

    expect(orders).toHaveLength(1)
    expect(orders[0]).toEqual({
      id_commande: 'CMD-1',
      id_lot: 'LOT-1',
      id_bail: 'BAIL-1',
      id_reclamation: 'REC-1',
      id_reclamations: ['REC-1', 'REC-2'],
      contexte_intervention: 'relocation',
      nom_prestataire: 'Peinture 21',
      prestations: ['Peinture séjour', 'Remise commerciale'],
      montant_engage_ht_en_euros: 465.05,
      montant_facture_ht_en_euros: 465.05,
      montant_facture_ttc_en_euros: 511.56,
      commande_emise_le: '2026-05-10',
      debut_travaux_prevu_le: '2026-05-12',
      fin_travaux_prevue_le: '2026-05-25',
      debut_travaux_reel_le: '2026-05-14',
      fin_travaux_reelle_le: '2026-05-26',
      facturation_soldee_le: '2026-06-02',
      qualification: {
        corps_etat: ['peinture', 'sol'],
        acte: ['intervention'],
        espaces: ['sejour']
      }
    })
  })
})
