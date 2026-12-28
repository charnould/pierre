import { describe, expect, it } from 'bun:test'

import {
  classifyApplication,
  classifyRotationStatus,
  classifyWorkOrder,
  compareRelocationRotations,
  computeRelocationFacets,
  computeRelocationIndicators,
  computeRelocationMilestones,
  DEFAULT_RELOCATION_BUCKET,
  DEFAULT_RELOCATION_CONFIG,
  differenceInCalendarDays,
  effectiveRelocationBuckets,
  isInCurrentRotation,
  isRelocationTargetRef,
  parseRelocationConfig,
  parseRelocationTargetRef,
  type RelocationApplication,
  type RelocationRotation,
  type RelocationWorkOrder,
  resolveRelocationBucket,
  resolveRelocationDate,
  rotationIdFor,
  sortApplications,
  sortWorkOrders,
  workOrderTitle
} from './relocation'

describe('shared/relocation — config & targetRef', () => {
  it('parses valid partial config, defaults buckets to [] with En cours always first, and resolves default bucket', () => {
    expect(parseRelocationConfig({})).toEqual(DEFAULT_RELOCATION_CONFIG)
    expect(DEFAULT_RELOCATION_CONFIG.buckets).toEqual([])
    expect(DEFAULT_RELOCATION_BUCKET).toBe('En cours')
    const custom = parseRelocationConfig({
      dateSources: { pre_etat_des_lieux_sortie_prevu_le: 'pierre' },
      senderEmail: 'relocation@oph.fr',
      buckets: ['Travaux lourds', 'Écartés']
    })
    expect(custom.dateSources.pre_etat_des_lieux_sortie_prevu_le).toBe('pierre')
    expect(custom.senderEmail).toBe('relocation@oph.fr')
    expect(custom.buckets).toEqual(['Travaux lourds', 'Écartés'])
    expect(parseRelocationConfig({ buckets: [] }).buckets).toEqual([])

    expect(effectiveRelocationBuckets([])).toEqual(['En cours'])
    expect(effectiveRelocationBuckets(['En cours'])).toEqual(['En cours'])
    expect(effectiveRelocationBuckets(['Travaux lourds', 'Écartés'])).toEqual([
      'En cours',
      'Travaux lourds',
      'Écartés'
    ])
    expect(effectiveRelocationBuckets(['Travaux lourds', 'En cours', 'Écartés'])).toEqual([
      'En cours',
      'Travaux lourds',
      'Écartés'
    ])

    expect(resolveRelocationBucket(null, [])).toBe('En cours')
    expect(resolveRelocationBucket('Travaux lourds', [])).toBe('En cours')
    expect(resolveRelocationBucket(null, custom.buckets)).toBe('En cours')
    expect(resolveRelocationBucket('Ancien panier', custom.buckets)).toBe('En cours')
    expect(resolveRelocationBucket('Travaux lourds', custom.buckets)).toBe('Travaux lourds')
    expect(resolveRelocationBucket('En cours', custom.buckets)).toBe('En cours')

    expect(() => parseRelocationConfig({ unknown: 1 })).toThrow()
    expect(() => parseRelocationConfig({ exclusionReasons: ['Autre'] })).toThrow()
    expect(() => parseRelocationConfig({ dateSources: { debut_bail_le: 'pierre' } })).toThrow()
    expect(() => parseRelocationConfig({ senderEmail: 'not-an-email' })).toThrow()
  })

  it('validates rotationIdFor and strict <id_lot>::<id_bail|initial> targetRef format', () => {
    expect(rotationIdFor('LOT-1', 'BAIL-9')).toBe('LOT-1::BAIL-9')
    expect(rotationIdFor('LOT-1', null)).toBe('LOT-1::initial')
    expect(isRelocationTargetRef('LOT-1::BAIL-9')).toBe(true)
    expect(isRelocationTargetRef('LOT-1::initial')).toBe(true)
    expect(parseRelocationTargetRef('LOT-1::BAIL-9')).toEqual({
      id_lot: 'LOT-1',
      suffix: 'BAIL-9'
    })
    expect(isRelocationTargetRef('LOT-1')).toBe(false)
    expect(isRelocationTargetRef('::BAIL-9')).toBe(false)
    expect(isRelocationTargetRef('LOT-1::')).toBe(false)
    expect(isRelocationTargetRef('LOT-1::A::B')).toBe(false)
  })
})

describe('shared/relocation — isInCurrentRotation', () => {
  it('scopes events via isInCurrentRotation without magic constants', () => {
    const outgoingLease = {
      debut_bail_le: '2023-01-01',
      conge_recu_le: '2026-04-01'
    }
    const incomingLease = { debut_bail_le: '2026-07-01' }
    expect(isInCurrentRotation('2026-03-31', outgoingLease, incomingLease)).toBe(false)
    expect(isInCurrentRotation('2026-04-01', outgoingLease, incomingLease)).toBe(true)
    expect(isInCurrentRotation('2026-07-01', outgoingLease, incomingLease)).toBe(true)
    expect(isInCurrentRotation('2026-07-02', outgoingLease, incomingLease)).toBe(false)

    const outgoingNoNotice = {
      debut_bail_le: '2023-01-01',
      conge_recu_le: null
    }
    expect(isInCurrentRotation('2023-01-01', outgoingNoNotice, null)).toBe(false)
    expect(isInCurrentRotation('2023-01-02', outgoingNoNotice, null)).toBe(true)
  })
})

describe('shared/relocation — indicators, native truth table, milestones & facets', () => {
  const today = '2026-06-15'

  it('computes numeric indicators accurately and handles missing rent or work orders', () => {
    expect(differenceInCalendarDays('2026-06-15', '2026-05-16')).toBe(30)

    const works: RelocationWorkOrder[] = [
      {
        id_commande: 'BT-1',
        nom_prestataire: 'Peinture SA',
        prestations: ['Peinture séjour', 'Lessivage'],
        montant_engage_ht_en_euros: 1000,
        montant_facture_ht_en_euros: 1200.9,
        commande_emise_le: '2026-05-20',
        debut_travaux_prevu_le: '2026-05-25',
        fin_travaux_prevue_le: '2026-06-25',
        debut_travaux_reel_le: '2026-05-25',
        fin_travaux_reelle_le: '2026-06-20',
        facturation_soldee_le: null,
        corps_etat: ['peinture', 'platrerie']
      },
      {
        id_commande: 'BT-2',
        nom_prestataire: 'Elec SA',
        prestations: [],
        montant_engage_ht_en_euros: 500,
        montant_facture_ht_en_euros: null,
        commande_emise_le: '2026-05-21',
        debut_travaux_prevu_le: '2026-05-26',
        fin_travaux_prevue_le: '2026-06-10',
        debut_travaux_reel_le: null,
        fin_travaux_reelle_le: null,
        facturation_soldee_le: null
      }
    ]

    const [firstWork, secondWork] = works
    if (!firstWork || !secondWork) throw new Error('missing works')
    expect(workOrderTitle(firstWork)).toBe('Peinture · Plâtrerie')
    expect(workOrderTitle(secondWork)).toBe('Elec SA')

    const ind = computeRelocationIndicators({
      today,
      b_out: {
        fin_juridique_bail_le: '2026-05-16',
        liberation_physique_le: '2026-05-16'
      },
      b_in: { debut_bail_le: '2026-06-20' },
      loyer_mensuel_hors_charges_en_euros: 500,
      charges_mensuelles_en_euros: 100,
      surface_en_m2: 50,
      travaux: works,
      disponibilite_manuelle_le: null
    })

    expect(ind.jours_de_vacance).toBe(30)
    expect(ind.perte_vacance_en_euros).toBe(600)
    expect(ind.montant_travaux_ht_en_euros).toBe(1700)
    expect(ind.montant_travaux_ht_par_m2).toBe(34)
    expect(ind.disponibilite_calculee_le).toBe('2026-06-25')
    expect(ind.disponibilite_du_logement_le).toBe('2026-06-25')
    expect(ind.duree_travaux_en_jours).toBe(40)
    expect(ind.jours_conflit_entree).toBe(5)

    // Missing rent => null vacancy loss
    const indNoRent = computeRelocationIndicators({
      today,
      b_out: {
        fin_juridique_bail_le: '2026-05-16',
        liberation_physique_le: null
      },
      b_in: null,
      loyer_mensuel_hors_charges_en_euros: null,
      charges_mensuelles_en_euros: 100,
      surface_en_m2: 50,
      travaux: [],
      disponibilite_manuelle_le: '2026-06-28'
    })
    expect(indNoRent.perte_vacance_en_euros).toBeNull()
    expect(indNoRent.disponibilite_calculee_le).toBeNull()
    expect(indNoRent.disponibilite_du_logement_le).toBe('2026-06-28')
  })

  it('classifies applications, work orders, milestones, facets, statuses and sort order', () => {
    const apps: RelocationApplication[] = [
      {
        id_candidature: 'C-REF',
        noms_candidats: 'Refus',
        emails_candidats: null,
        telephones_candidats: null,
        contingent_reservataire: null,
        proposition_emise_le: '2026-05-01',
        proposition_expire_le: null,
        visite_logement_prevue_le: null,
        visite_logement_realisee_le: null,
        acceptation_candidat_le: null,
        refus_candidat_le: '2026-05-05',
        inscription_caleol_le: null,
        seance_caleol_prevue_le: null,
        seance_caleol_tenue_le: null,
        decision_caleol: null,
        rang_caleol: null
      },
      {
        id_candidature: 'C-ACT',
        noms_candidats: 'Actif',
        emails_candidats: null,
        telephones_candidats: null,
        contingent_reservataire: null,
        proposition_emise_le: '2026-05-10',
        proposition_expire_le: '2026-06-30',
        visite_logement_prevue_le: '2026-05-15',
        visite_logement_realisee_le: '2026-05-15',
        acceptation_candidat_le: null,
        refus_candidat_le: null,
        inscription_caleol_le: '2026-05-20',
        seance_caleol_prevue_le: '2026-06-20',
        seance_caleol_tenue_le: null,
        decision_caleol: null,
        rang_caleol: null
      },
      {
        id_candidature: 'C-ATT',
        noms_candidats: 'Attribué',
        emails_candidats: null,
        telephones_candidats: null,
        contingent_reservataire: null,
        proposition_emise_le: '2026-05-02',
        proposition_expire_le: null,
        visite_logement_prevue_le: null,
        visite_logement_realisee_le: null,
        acceptation_candidat_le: null,
        refus_candidat_le: null,
        inscription_caleol_le: '2026-05-12',
        seance_caleol_prevue_le: '2026-05-25',
        seance_caleol_tenue_le: '2026-05-25',
        decision_caleol: 'attribue',
        rang_caleol: 1
      }
    ]

    const [firstApp, secondApp, thirdApp] = apps
    if (!firstApp || !secondApp || !thirdApp) throw new Error('missing apps')
    expect(classifyApplication(firstApp, today, null)).toBe('close')
    expect(classifyApplication(secondApp, today, null)).toBe('active')
    expect(classifyApplication(thirdApp, today, null)).toBe('attribuee')
    expect(sortApplications(apps, today, null).map((a) => a.id_candidature)).toEqual([
      'C-ATT',
      'C-ACT',
      'C-REF'
    ])

    const config = parseRelocationConfig({
      dateSources: { pre_etat_des_lieux_sortie_realise_le: 'pierre' }
    })
    expect(
      resolveRelocationDate(
        'pre_etat_des_lieux_sortie_realise_le',
        config,
        '2026-05-01',
        '2026-05-02'
      )
    ).toBe('2026-05-02')
    expect(
      resolveRelocationDate('etat_des_lieux_sortie_realise_le', config, '2026-05-01', '2026-05-02')
    ).toBe('2026-05-01')

    const jalons = computeRelocationMilestones({
      resolvedDates: {
        pre_etat_des_lieux_sortie_prevu_le: '2026-05-01',
        pre_etat_des_lieux_sortie_realise_le: '2026-05-02',
        etat_des_lieux_sortie_prevu_le: '2026-05-30',
        etat_des_lieux_sortie_realise_le: null,
        signature_bail_le: null,
        etat_des_lieux_entree_prevu_le: null,
        etat_des_lieux_entree_realise_le: null
      },
      candidatures: apps,
      b_in: null,
      today
    })
    expect(jalons.VCO).toEqual({ etat: 'realise', date: '2026-05-02' })
    expect(jalons.ELS).toEqual({ etat: 'planifie', date: '2026-05-30' })
    expect(jalons.INS).toEqual({ etat: 'realise', date: '2026-05-12' })
    expect(jalons.CAL).toEqual({ etat: 'realise', date: '2026-05-25' })
    expect(jalons.SIG).toEqual({ etat: 'absent', date: null })

    const workDone: RelocationWorkOrder = {
      id_commande: 'BT-D',
      nom_prestataire: 'A',
      prestations: [],
      montant_engage_ht_en_euros: 100,
      montant_facture_ht_en_euros: null,
      commande_emise_le: '2026-05-01',
      debut_travaux_prevu_le: null,
      fin_travaux_prevue_le: '2026-05-10',
      debut_travaux_reel_le: '2026-05-02',
      fin_travaux_reelle_le: '2026-05-09',
      facturation_soldee_le: null
    }
    const workOverdue: RelocationWorkOrder = {
      ...workDone,
      id_commande: 'BT-L',
      fin_travaux_reelle_le: null,
      fin_travaux_prevue_le: '2026-06-01'
    }
    expect(classifyWorkOrder(workDone, today)).toBe('termine')
    expect(classifyWorkOrder(workOverdue, today)).toBe('en_retard')
    expect(sortWorkOrders([workOverdue, workDone]).map((w) => w.id_commande)).toEqual([
      'BT-D',
      'BT-L'
    ])

    const facettes = computeRelocationFacets({
      candidatures: apps,
      travaux: [workDone, workOverdue],
      jalons,
      disponibilite_du_logement_le: null,
      disponibilite_manuelle_le: null,
      jours_conflit_entree: null,
      today,
      incomingLeaseCandidatureId: null
    })
    expect(facettes.commercialisation).toEqual(['Attribuée', 'En cours', 'Signature bail à faire'])
    expect(facettes.travaux).toEqual(['EDL sortie à faire', 'En retard'])
    expect(facettes.disponibilite_du_logement_le).toEqual(['Sans date'])

    expect(
      classifyRotationStatus({
        hasIncomingLease: true,
        hasOccupantLease: true
      })
    ).toBe('bail_signe')
    expect(
      classifyRotationStatus({
        hasIncomingLease: false,
        hasOccupantLease: false
      })
    ).toBe('vacant')
    expect(
      classifyRotationStatus({
        hasIncomingLease: false,
        hasOccupantLease: true
      })
    ).toBe('en_preavis')

    const rotA = {
      id_lot: 'L1',
      statut: 'vacant',
      jours_de_vacance: 18,
      perte_vacance_en_euros: 320
    } as RelocationRotation
    const rotB = {
      id_lot: 'L2',
      statut: 'en_preavis',
      jours_de_vacance: -3,
      perte_vacance_en_euros: null
    } as RelocationRotation
    const rotC = {
      id_lot: 'L3',
      statut: 'bail_signe',
      jours_de_vacance: null,
      perte_vacance_en_euros: null
    } as RelocationRotation
    const rotD = {
      id_lot: 'L0',
      statut: 'vacant',
      jours_de_vacance: null,
      perte_vacance_en_euros: null
    } as RelocationRotation
    expect(compareRelocationRotations(rotA, rotB)).toBeLessThan(0)
    expect(compareRelocationRotations(rotB, rotC)).toBeLessThan(0)
    expect(compareRelocationRotations(rotD, rotC)).toBeLessThan(0)
  })
})
