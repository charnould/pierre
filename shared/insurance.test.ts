import { describe, expect, test } from 'bun:test'

import { ACTIVITY_DETAILS_SCHEMAS, TechniquePayloadSchema } from './activities'
import {
  compareInsuranceCases,
  DEFAULT_INSURANCE_CONFIG,
  DEFAULT_INSURANCE_MESSAGES,
  insuranceTabForStatus,
  isInsuranceRenewedStatus,
  parseInsuranceConfig,
  postalWorkflowSteps,
  resolveWorkflowProgress
} from './insurance'

describe('insurance config & contracts', () => {
  test('parses DEFAULT_INSURANCE_CONFIG cleanly and preserves defaults on partial input', () => {
    expect(parseInsuranceConfig(DEFAULT_INSURANCE_CONFIG)).toEqual(DEFAULT_INSURANCE_CONFIG)
    expect(parseInsuranceConfig({})).toEqual(DEFAULT_INSURANCE_CONFIG)
    expect(
      parseInsuranceConfig({
        senderEmail: null,
        window_days: 30,
        autonomy: 'full_auto',
        decisions: {
          on_validate: {
            message_action: 'validation',
            create_task: 'Mettre à jour l’ERP'
          },
          on_reject: {
            message_action: null,
            resume_workflow: false,
            create_task: 'Appeler'
          }
        }
      })
    ).toEqual({
      ...DEFAULT_INSURANCE_CONFIG,
      senderEmail: null,
      window_days: 30,
      autonomy: 'full_auto',
      decisions: {
        on_validate: {
          message_action: 'validation',
          create_task: 'Mettre à jour l’ERP'
        },
        on_reject: {
          message_action: null,
          resume_workflow: false,
          create_task: 'Appeler'
        }
      }
    })
    expect(postalWorkflowSteps(DEFAULT_INSURANCE_CONFIG.workflow).map((step) => step.id)).toEqual([
      'courrier_1',
      'lrar_1'
    ])
    expect(DEFAULT_INSURANCE_MESSAGES).toHaveLength(6)
  })

  test('rejects invalid config keys, ranges, channels, duplicate ids, decisions and missing message_action', () => {
    expect(() => parseInsuranceConfig([])).toThrow('objet JSON')
    expect(() => parseInsuranceConfig({ unknown: true })).toThrow('clé inconnue')
    expect(() => parseInsuranceConfig({ enabled: 'yes' })).toThrow('booléen')
    expect(() => parseInsuranceConfig({ senderEmail: 'not-an-email' })).toThrow('senderEmail')
    expect(() => parseInsuranceConfig({ window_days: 0 })).toThrow('window_days')
    expect(() => parseInsuranceConfig({ window_days: 181 })).toThrow('window_days')
    expect(() => parseInsuranceConfig({ autonomy: 'yolo' })).toThrow('autonomy')
    expect(() => parseInsuranceConfig({ workflow: [] })).toThrow('1 et 20')
    expect(() =>
      parseInsuranceConfig({
        decisions: { on_reject: { resume_workflow: 'oui' } }
      })
    ).toThrow('booléen')
    expect(() => parseInsuranceConfig({ decisions: { on_validate: { unknown: true } } })).toThrow(
      'clé inconnue'
    )
    expect(() =>
      parseInsuranceConfig({
        workflow: [
          {
            id: 'Bad-Id',
            label: 'A',
            channel: 'email',
            day_offset: -10,
            message_action: 'a'
          }
        ]
      })
    ).toThrow('id invalide')
    expect(() =>
      parseInsuranceConfig({
        workflow: [
          {
            id: 'email_1',
            label: 'A',
            channel: 'email',
            day_offset: -10,
            message_action: 'a'
          },
          {
            id: 'email_1',
            label: 'B',
            channel: 'email',
            day_offset: 0,
            message_action: 'b'
          }
        ]
      })
    ).toThrow('en double')
    expect(() =>
      parseInsuranceConfig({
        workflow: [{ id: 'email_1', label: 'A', channel: 'email', day_offset: -10 }]
      })
    ).toThrow('message_action requis')
    expect(() =>
      parseInsuranceConfig({
        workflow: [
          {
            id: 'lrar_1',
            label: 'LRAR',
            channel: 'lrar',
            day_offset: 30,
            message_action: 'lrar_1'
          }
        ]
      })
    ).toThrow('message_action interdit')
    expect(() =>
      parseInsuranceConfig({
        workflow: [{ id: 'lrar_1', label: 'LRAR', channel: 'lrar', day_offset: 200 }]
      })
    ).toThrow('day_offset')
  })

  test('maps statuses to the 3 tabs and distinguishes auto vs human renewals', () => {
    expect(insuranceTabForStatus('a_valider')).toBe('anomalies')
    expect(insuranceTabForStatus('coordonnees_a_corriger')).toBe('anomalies')
    expect(insuranceTabForStatus('en_cours')).toBe('en_cours')
    expect(insuranceTabForStatus('renouvele_auto')).toBe('renouvele')
    expect(insuranceTabForStatus('renouvele_humain')).toBe('renouvele')
    expect(isInsuranceRenewedStatus('renouvele_auto')).toBe(true)
    expect(isInsuranceRenewedStatus('renouvele_humain')).toBe(true)
    expect(isInsuranceRenewedStatus('en_cours')).toBe(false)
  })

  test('resolves workflow progress with sent date, theoretical next date, short codes, pause & terminal statuses', () => {
    const workflow = DEFAULT_INSURANCE_CONFIG.workflow

    expect(
      resolveWorkflowProgress({
        workflow,
        sentDatesByAction: new Map(),
        statut: 'en_cours',
        en_pause: false,
        echeance_assurance_habitation_le: '2026-12-30'
      })
    ).toEqual({
      derniere: null,
      prochaine: {
        id: 'email_1',
        code: 'EMAIL 1',
        label: 'Email 1 — Demande initiale',
        date: '2026-11-20'
      },
      en_pause: false
    })

    expect(
      resolveWorkflowProgress({
        workflow,
        sentDatesByAction: new Map([
          ['email_1', '2026-11-20'],
          ['email_2', '2026-12-05']
        ]),
        statut: 'en_cours',
        en_pause: false,
        echeance_assurance_habitation_le: '2026-12-30'
      })
    ).toEqual({
      derniere: {
        id: 'email_2',
        code: 'EMAIL 2',
        label: 'Email 2 — Première relance',
        date: '2026-12-05'
      },
      prochaine: {
        id: 'rcs_1',
        code: 'RCS 1',
        label: 'RCS 1 — Relance mobile',
        date: '2026-12-20'
      },
      en_pause: false
    })

    expect(
      resolveWorkflowProgress({
        workflow,
        sentDatesByAction: new Map([['email_1', '2026-11-20']]),
        statut: 'en_cours',
        en_pause: true,
        echeance_assurance_habitation_le: '2026-12-30'
      })
    ).toEqual({
      derniere: {
        id: 'email_1',
        code: 'EMAIL 1',
        label: 'Email 1 — Demande initiale',
        date: '2026-11-20'
      },
      prochaine: null,
      en_pause: true
    })

    expect(
      resolveWorkflowProgress({
        workflow,
        sentDatesByAction: new Map([['rcs_1', '2026-12-18']]),
        statut: 'renouvele_auto',
        en_pause: false,
        echeance_assurance_habitation_le: '2027-12-30'
      })
    ).toEqual({
      derniere: {
        id: 'rcs_1',
        code: 'RCS 1',
        label: 'RCS 1 — Relance mobile',
        date: '2026-12-18'
      },
      prochaine: null,
      en_pause: false
    })
  })

  test('sorts cases by action priority then jours_expiration descending (most overdue first)', () => {
    const rows = [
      {
        id_bail: 'BAIL-0005',
        statut: 'renouvele_auto' as const,
        jours_expiration: -300
      },
      {
        id_bail: 'BAIL-0007',
        statut: 'renouvele_humain' as const,
        jours_expiration: -280
      },
      {
        id_bail: 'BAIL-0004',
        statut: 'en_cours' as const,
        jours_expiration: -12
      },
      {
        id_bail: 'BAIL-0003',
        statut: 'en_cours' as const,
        jours_expiration: null
      },
      {
        id_bail: 'BAIL-0002',
        statut: 'en_cours' as const,
        jours_expiration: 25
      },
      {
        id_bail: 'BAIL-0001',
        statut: 'a_valider' as const,
        jours_expiration: -5
      },
      {
        id_bail: 'BAIL-0006',
        statut: 'coordonnees_a_corriger' as const,
        jours_expiration: -8
      }
    ]
    expect([...rows].toSorted(compareInsuranceCases).map((row) => row.id_bail)).toEqual([
      'BAIL-0001',
      'BAIL-0006',
      'BAIL-0003',
      'BAIL-0002',
      'BAIL-0004',
      'BAIL-0007',
      'BAIL-0005'
    ])
  })

  test('validates attestation_assurance details (0 PII) and technique payload strictly', () => {
    expect(
      ACTIVITY_DETAILS_SCHEMAS.attestation_assurance.safeParse({
        id_document: 'attestation-maif-mrh-ecart-nom',
        source: 'pepin',
        assureur: 'MAIF',
        couverture_debut_le: '2026-12-01',
        couverture_fin_le: '2027-12-01',
        confiance: 0.89,
        controles: [
          {
            cle: 'nature_document',
            libelle: 'Attestation MRH',
            statut: 'pass'
          },
          {
            cle: 'titulaire',
            libelle: 'Nom d’usage différent',
            statut: 'warn'
          }
        ]
      }).success
    ).toBe(true)

    expect(
      ACTIVITY_DETAILS_SCHEMAS.attestation_assurance.safeParse({
        source: 'pepin',
        titulaire: 'PII INTERDITE',
        controles: []
      }).success
    ).toBe(false)

    expect(
      TechniquePayloadSchema.safeParse({
        attestation: {
          attendu: {
            titulaire: 'MARTIN Camille',
            adresse: '12 avenue Champollion',
            echeance: '2026-12-10'
          },
          lu: {
            titulaire: 'MARTIN C.',
            assureur: 'MAIF',
            police: '123456A',
            periode: '2026-12-01 → 2027-12-01'
          },
          motif: null,
          signaux: ['Nom d’usage raccourci']
        }
      }).success
    ).toBe(true)
  })
})
