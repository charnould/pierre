import { describe, expect, test } from 'bun:test'

import {
  amountToSettle,
  assembleRepaymentCaseFile,
  blankInstallment,
  blankMonthlyLine,
  type Child,
  type CommonData,
  emptyRepaymentCaseFile,
  installmentMetrics,
  readCommonData,
  readRepaymentCaseFile,
  readSocialFinancialDiagnosis,
  recalculateSchedule,
  refreshCaseFile,
  scheduleGap,
  splitRepaymentCaseFile
} from './repayment-case-file'

const common = {
  identification: {
    id_client: 'CL-1042',
    id_bail: 'BAIL-8831',
    id_lot: 'LOT-218'
  },
  logement: {
    adresse: '12 rue des Tilleuls',
    code_postal: '21000',
    commune: 'Dijon'
  },
  bail: {
    debut_bail_le: '2021-03-01',
    contentieux_anterieur: false,
    situation_banque_de_france: 'aucune' as 'aucune' | 'moratoire',
    date_fin_moratoire: null as string | null,
    retrait_dettes: null as CommonData['bail']['retrait_dettes'],
    garant: null
  },
  foyer: {
    adultes: [
      {
        id_personne: 'personne_1',
        prenom: 'Camille',
        nom: 'Martin',
        date_naissance: '1988-05-14',
        type_emploi: 'Salarié en CDI',
        employeur: 'Entreprise Exemple',
        allocataire_caf: '1234567',
        adresse_correspondance: null,
        statut_bail: 'titulaire_actuel' as const,
        mode_residence: 'permanente' as const,
        date_reception_preavis: null,
        date_effet_conge: null,
        date_fin_solidarite: null
      }
    ],
    enfants: []
  },
  compte_locataire: {
    solde_compte_en_euros: 153.54,
    date_arrete_compte: '2026-11-06',
    date_premier_loyer_impaye: '2026-07-01',
    statut_contestation: 'non_conteste' as 'non_conteste' | 'conteste' | 'inconnu',
    montant_conteste_en_euros: 0,
    motifs_contestation: [] as string[],
    motifs_impaye: ['Baisse d’activité ou de revenus'],
    ancienne_dette_hors_solde_en_euros: 0
  },
  budget: {
    ressources_mensuelles: [
      {
        type: 'salaire_net',
        id_personne: 'personne_1',
        montant_en_euros: 1480,
        date_debut: null,
        date_fin: null,
        niveau_preuve: 'justifie' as const,
        date_niveau_preuve: '2026-11-06'
      }
    ],
    ressources_ponctuelles: [],
    charges_mensuelles: [
      {
        type: 'cout_logement_net',
        id_personne: null,
        montant_en_euros: 512.4,
        date_debut: null,
        date_fin: null,
        niveau_preuve: 'justifie' as const,
        date_niveau_preuve: '2026-11-06'
      },
      {
        type: 'energie_eau',
        id_personne: null,
        montant_en_euros: 120,
        date_debut: null,
        date_fin: null,
        niveau_preuve: 'declare' as const,
        date_niveau_preuve: '2026-11-06'
      }
    ],
    charges_ponctuelles: []
  },
  travailleur_social: null,
  aides_mobilisables: []
}

const installment = {
  date_echeance: '2026-12-01',
  montant_en_euros: 153.54,
  ressources_totales_du_mois_en_euros: 1480,
  charges_totales_du_mois_en_euros: 632.4,
  unites_de_consommation: 1,
  taux_effort_loyer_net: 0.449959,
  reste_a_vivre_loyer_net_par_unite_consommation_et_par_jour_en_euros: 27.14,
  taux_effort_global: 0.531041,
  reste_a_vivre_global_par_unite_consommation_et_par_jour_en_euros: 23.14
}

const schedule = {
  traitement_montant_conteste: 'non_concerne' as const,
  inclure_ancienne_dette_locative: false,
  montant_a_apurer_en_euros: 153.54,
  echeances: [installment]
}

describe('formulaires', () => {
  test('relit les objets du contrat strict Zod et un dossier vide', () => {
    expect(readCommonData(common).ok).toBe(true)
    expect(
      readSocialFinancialDiagnosis({
        consentement_dsf: 'accorde',
        position_menage: 'Le ménage souhaite rester.',
        observations_bailleur: 'Proposition soutenable.',
        vulnerabilites: [],
        risques_expulsion: [],
        orientation_logement: 'maintien',
        appreciation_echeancier: 'soutenable',
        motif_non_soutenabilite: null
      }).ok
    ).toBe(true)

    const read = readCommonData(common)
    if (!read.ok) throw new Error(read.error)
    const forms = emptyRepaymentCaseFile()
    forms.donnees_communes = read.value
    forms.echeancier = schedule
    expect(readRepaymentCaseFile(forms).ok).toBe(true)
    expect(readRepaymentCaseFile({ ...forms, version: 1 }).ok).toBe(false)
    expect(readRepaymentCaseFile(emptyRepaymentCaseFile()).ok).toBe(true)
  })

  test('sépare proprement 0-PII (details + contenu) et PII (technique.formulaire) puis réassemble à l’identique', () => {
    const read = readCommonData(common)
    if (!read.ok) throw new Error(read.error)
    const caseFile = refreshCaseFile({
      donnees_communes: read.value,
      diagnostic: {
        consentement_dsf: 'accorde',
        position_menage: 'Souhaite un échéancier.',
        observations_bailleur: 'Locataire de bonne foi.',
        vulnerabilites: ['Isolement'],
        risques_expulsion: ['Enfants mineurs'],
        orientation_logement: 'maintien',
        appreciation_echeancier: 'soutenable',
        motif_non_soutenabilite: null
      },
      echeancier: schedule,
      chronologie: [
        {
          realisee_le: '2026-10-15',
          libelle_action: 'Appel téléphonique',
          commentaire: 'Contact OK'
        }
      ]
    })

    const { details, contenu, formulaire } = splitRepaymentCaseFile(caseFile)
    const detailsText = JSON.stringify(details)
    expect(detailsText).not.toContain('Camille')
    expect(detailsText).not.toContain('12 rue des Tilleuls')
    expect(detailsText).not.toContain('1234567')
    expect(contenu).toBe('Locataire de bonne foi.')
    expect(formulaire.foyer.adultes[0]?.prenom).toBe('Camille')

    const reassembled = assembleRepaymentCaseFile(details, contenu, formulaire)
    expect(reassembled).toEqual(caseFile)
  })

  test('place le loyer net en tête des charges mensuelles', () => {
    const missing = structuredClone(common)
    missing.budget.charges_mensuelles = missing.budget.charges_mensuelles.filter(
      (line) => line.type !== 'cout_logement_net'
    )
    const inserted = readCommonData(missing)
    if (!inserted.ok) throw new Error(inserted.error)
    expect(inserted.value.budget.charges_mensuelles[0]?.type).toBe('cout_logement_net')
    expect(inserted.value.budget.charges_mensuelles[0]?.montant_en_euros).toBeNull()

    const later = structuredClone(common)
    const [rent, energy] = later.budget.charges_mensuelles
    if (!rent || !energy) throw new Error('missing charges')
    later.budget.charges_mensuelles = [energy, rent]
    const moved = readCommonData(later)
    if (!moved.ok) throw new Error(moved.error)
    expect(moved.value.budget.charges_mensuelles.map((line) => line.type)).toEqual([
      'cout_logement_net',
      'energie_eau'
    ])
    expect(moved.value.budget.charges_mensuelles[0]?.montant_en_euros).toBe(512.4)
  })

  test('refuse une contestation, une clé legacy ou une appréciation incohérentes', () => {
    const contested = structuredClone(common)
    contested.compte_locataire.statut_contestation = 'conteste'
    contested.compte_locataire.montant_conteste_en_euros = 0
    expect(readCommonData(contested).ok).toBe(false)

    const forms = emptyRepaymentCaseFile()
    expect(
      readRepaymentCaseFile({
        ...forms,
        plan_apurement: { version: 1 }
      }).ok
    ).toBe(false)

    const diagnosis = readSocialFinancialDiagnosis({
      consentement_dsf: 'accorde',
      position_menage: null,
      observations_bailleur: null,
      vulnerabilites: [],
      risques_expulsion: [],
      orientation_logement: 'maintien',
      appreciation_echeancier: 'non_soutenable',
      motif_non_soutenabilite: null
    })
    expect(diagnosis.ok).toBe(false)
  })

  test('borne la situation Banque de France et les risques d’expulsion', () => {
    const dated = structuredClone(common)
    dated.bail.date_fin_moratoire = '2026-12-01'
    expect(readCommonData(dated).ok).toBe(false)

    const moratoire = structuredClone(common)
    moratoire.bail.situation_banque_de_france = 'moratoire'
    moratoire.bail.date_fin_moratoire = '2026-12-01'
    expect(readCommonData(moratoire).ok).toBe(true)

    expect(
      readSocialFinancialDiagnosis({
        consentement_dsf: 'accorde',
        position_menage: null,
        observations_bailleur: null,
        vulnerabilites: [],
        risques_expulsion: ['Handicap'],
        orientation_logement: 'maintien',
        appreciation_echeancier: 'non_evalue',
        motif_non_soutenabilite: null
      }).ok
    ).toBe(false)
  })
})

describe('calculs', () => {
  function data(): CommonData {
    const read = readCommonData(structuredClone(common))
    if (!read.ok) throw new Error(read.error)
    return read.value
  }

  test('retrouve les quatre métriques de la fixture', () => {
    expect(installmentMetrics(data(), installment)).toEqual({
      ressources_totales_du_mois_en_euros: 1480,
      charges_totales_du_mois_en_euros: 632.4,
      unites_de_consommation: 1,
      taux_effort_loyer_net: 0.449959,
      reste_a_vivre_loyer_net_par_unite_consommation_et_par_jour_en_euros: 27.14,
      taux_effort_global: 0.531041,
      reste_a_vivre_global_par_unite_consommation_et_par_jour_en_euros: 23.14
    })
  })

  test('calcule le montant à apurer', () => {
    const file = data()
    const header = {
      traitement_montant_conteste: 'non_concerne' as const,
      inclure_ancienne_dette_locative: false
    }
    expect(amountToSettle(file, header)).toBe(153.54)
    file.compte_locataire.solde_compte_en_euros = -20
    expect(amountToSettle(file, header)).toBe(0)
    file.compte_locataire.solde_compte_en_euros = null
    expect(amountToSettle(file, header)).toBeNull()

    const due = data()
    due.compte_locataire.statut_contestation = 'conteste'
    due.compte_locataire.montant_conteste_en_euros = 50
    due.compte_locataire.motifs_contestation = ['Charges']
    expect(amountToSettle(due, { ...header, traitement_montant_conteste: 'exclu' })).toBe(103.54)
    expect(
      amountToSettle(due, {
        ...header,
        traitement_montant_conteste: 'a_decider'
      })
    ).toBeNull()
    expect(amountToSettle(due, { ...header, inclure_ancienne_dette_locative: true })).toBe(153.54)
  })

  test('ignore les résidents occasionnels et une naissance future', () => {
    const file = data()
    const child: Child = {
      id_personne: 'personne_2',
      prenom: 'Lina',
      nom: 'Martin',
      date_naissance: '2016-06-01',
      a_charge: 'oui',
      mode_residence: 'alternee'
    }
    file.foyer.enfants = [child]
    expect(installmentMetrics(file, installment).unites_de_consommation).toBe(1.3)
    child.date_naissance = '2012-12-01'
    expect(
      installmentMetrics(file, { ...installment, date_echeance: '2026-12-01' })
        .unites_de_consommation
    ).toBe(1.5)
    child.mode_residence = 'occasionnelle'
    expect(installmentMetrics(file, installment).unites_de_consommation).toBe(1)
    child.mode_residence = 'alternee'
    child.date_naissance = '2027-01-01'
    expect(installmentMetrics(file, installment).unites_de_consommation).toBe(1)
    child.date_naissance = null
    expect(installmentMetrics(file, installment).unites_de_consommation).toBeNull()
  })

  test('recalcule l’échéancier unique', () => {
    const file = data()
    const refreshed = recalculateSchedule(file, schedule)
    expect(refreshed.echeances[0]?.taux_effort_loyer_net).toBe(0.449959)
    expect(scheduleGap(refreshed)).toBe(0)
    expect(refreshCaseFile(emptyRepaymentCaseFile()).echeancier).toBeNull()
    expect(installmentMetrics(data(), blankInstallment(null, 10)).taux_effort_global).toBeNull()
    expect(blankMonthlyLine().type).toBeNull()
  })
})
