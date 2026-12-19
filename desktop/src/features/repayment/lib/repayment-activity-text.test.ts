import { beforeAll, describe, expect, test } from 'bun:test'

import {
  blankAdult,
  blankChild,
  emptyRepaymentCaseFile,
  splitRepaymentCaseFile
} from '@pierre/shared/repayment-case-file'
import { loadCustomizationFixture } from '@test/instance-customization-fixture'

import type {
  CaseFileStatus,
  ChangeActivity,
  NoteActivity,
  RepaymentCaseFileActivity
} from '@/shared/types/activities'

import {
  formatRepaymentActivityBody,
  formatRepaymentStatusChangeText,
  formatStatusChangeTimelineSentence,
  latestCaseFileActivity,
  parseRepaymentCaseFile,
  parseRepaymentStatusChange,
  parseRepaymentStatusChangeComment,
  statusChangeTimelineSentence
} from './repayment-activity-text'

const base = {
  id: 1,
  threadId: null,
  module: 'impayes' as const,
  targetRef: 'LOC-1',
  id_bail: 'LOC-1',
  id_lot: null,
  id_reclamation: null,
  id_client: 'CLI-1',
  occurredAt: '2026-08-22T10:00:00Z',
  updatedAt: null,
  author: '@alice',
  updatedBy: null,
  dueOn: null,
  channel: null,
  recipient: null,
  mentions: [],
  idempotencyKey: null,
  externalId: null
}

function noteRow(overrides: Partial<NoteActivity> = {}): NoteActivity {
  return {
    ...base,
    type: 'note',
    status: null,
    subject: null,
    content: '',
    details: null,
    ...overrides
  }
}

function changeRow(params: {
  id?: number
  subject: 'etape' | 'referents' | 'etiquettes'
  avant: string | string[] | null
  apres: string | string[] | null
  content?: string | null
}): ChangeActivity {
  return {
    ...base,
    id: params.id ?? 1,
    type: 'changement',
    status: null,
    subject: params.subject,
    content: params.content ?? null,
    details: { avant: params.avant, apres: params.apres }
  }
}

function caseFileRow(
  id: number,
  caseFile = emptyRepaymentCaseFile(),
  status: CaseFileStatus = 'brouillon'
): RepaymentCaseFileActivity {
  const { details, contenu } = splitRepaymentCaseFile(caseFile)
  return {
    ...base,
    id,
    type: 'dossier_impayes',
    status,
    subject: null,
    content: contenu,
    details,
    caseFile
  }
}

describe('repayment phase and assignment activities', () => {
  beforeAll(() => {
    loadCustomizationFixture()
  })

  test('lit un changement de phase explicite', () => {
    const row = changeRow({
      subject: 'etape',
      avant: 'Recouvrement amiable',
      apres: 'Contentieux'
    })

    expect(parseRepaymentStatusChange(row)).toEqual({
      champ: 'bucket',
      avant: 'Recouvrement amiable',
      apres: 'Contentieux',
      avantUnset: false
    })
    expect(formatRepaymentStatusChangeText(row)).toContain('→')
    expect(formatStatusChangeTimelineSentence(parseRepaymentStatusChange(row)!)).toBe(
      'a changé la phase de Recouvrement amiable vers Contentieux'
    )
    expect(parseRepaymentStatusChangeComment(row)).toBeNull()
  })

  test('lit le commentaire porté par un changement de groupe', () => {
    expect(
      parseRepaymentStatusChangeComment(
        changeRow({
          subject: 'etape',
          avant: 'Recouvrement amiable',
          apres: 'Contentieux',
          content: '  Échec des relances amiables.  '
        })
      )
    ).toBe('Échec des relances amiables.')
  })

  test('lit une affectation explicite', () => {
    const change = parseRepaymentStatusChange(
      changeRow({
        subject: 'referents',
        avant: null,
        apres: ['@alice']
      })
    )
    expect(change).toEqual({
      champ: 'gestionnaire',
      avant: null,
      apres: '@alice',
      login: 'alice',
      avantUnset: true
    })
    expect(formatStatusChangeTimelineSentence(change!)).toBe('a affecté le dossier à Alice')
    expect(
      parseRepaymentStatusChangeComment(
        changeRow({
          subject: 'referents',
          avant: null,
          apres: ['@alice'],
          content: 'Dossier transféré.'
        })
      )
    ).toBe('Dossier transféré.')
  })

  test('formule une réaffectation de A vers B', () => {
    const change = parseRepaymentStatusChange(
      changeRow({
        subject: 'referents',
        avant: ['@abraconnier'],
        apres: ['@avwoillard']
      })
    )
    expect(statusChangeTimelineSentence(change!)).toEqual([
      { type: 'text', text: 'a réaffecté le dossier de' },
      { type: 'person', identity: 'abraconnier' },
      { type: 'text', text: 'à' },
      { type: 'person', identity: 'avwoillard' }
    ])
    expect(formatStatusChangeTimelineSentence(change!)).toBe(
      'a réaffecté le dossier de Abraconnier à Avwoillard'
    )
  })

  test('formate un snapshot de tags', () => {
    expect(
      formatRepaymentActivityBody(
        changeRow({
          subject: 'etiquettes',
          avant: [],
          apres: ['décès'],
          content: 'Prioritaire'
        })
      )
    ).toBe('décès\nPrioritaire')
    expect(
      formatRepaymentActivityBody(
        changeRow({
          subject: 'etiquettes',
          avant: ['décès'],
          apres: []
        })
      )
    ).toBe('Aucun tag')
  })
})

describe('repayment case file payload', () => {
  beforeAll(() => {
    loadCustomizationFixture()
  })

  test('lit le dossier enregistré', () => {
    const forms = emptyRepaymentCaseFile()
    forms.donnees_communes.identification.id_bail = 'LOC-1'
    forms.donnees_communes.identification.id_client = 'CLI-1'
    forms.donnees_communes.compte_locataire.solde_compte_en_euros = 1_200
    forms.donnees_communes.foyer.adultes.push(blankAdult('personne_2'))
    forms.donnees_communes.foyer.enfants.push({
      ...blankChild('personne_3'),
      prenom: 'Lina',
      nom: 'Martin'
    })
    const row = caseFileRow(2, forms, 'brouillon')

    expect(parseRepaymentCaseFile(row)?.donnees_communes.foyer.adultes).toHaveLength(2)
    expect(parseRepaymentCaseFile(row)?.donnees_communes.foyer.enfants).toHaveLength(1)
    expect(
      parseRepaymentCaseFile(row)?.donnees_communes.compte_locataire.solde_compte_en_euros
    ).toBe(1_200)
    expect(formatRepaymentActivityBody(row)).toBe('Plan d’apurement')
    expect(latestCaseFileActivity([noteRow(), row])?.id).toBe(row.id)
  })

  test('un dossier clôturé n’est pas un plan actif', () => {
    const forms = emptyRepaymentCaseFile()
    forms.donnees_communes.identification.id_client = 'CLI-1'
    forms.donnees_communes.identification.id_bail = 'LOC-1'
    const closedFull = caseFileRow(12, forms, 'cloture')
    expect(parseRepaymentCaseFile(closedFull)).not.toBeNull()
    expect(latestCaseFileActivity([closedFull])).toBeNull()
  })
})
