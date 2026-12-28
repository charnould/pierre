import { beforeAll, describe, expect, test } from 'bun:test'

import type {
  CaseFileStatus,
  NoteActivity,
  RepaymentCaseFileActivity
} from '@pierre/shared/activities'
import {
  blankAdult,
  blankChild,
  emptyRepaymentCaseFile,
  splitRepaymentCaseFile
} from '@pierre/shared/repayment-case-file'
import { loadCustomizationFixture } from '@test/instance-customization-fixture'

import { latestCaseFileActivity, parseRepaymentCaseFile } from './repayment-advancement'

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
