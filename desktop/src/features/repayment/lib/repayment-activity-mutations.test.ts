import { beforeEach, describe, expect, test } from 'bun:test'

import { loadCustomizationFixture } from '@test/instance-customization-fixture'

import {
  buildRepaymentAdvancementOperations,
  buildRepaymentAssignmentActivity,
  buildRepaymentMessageActivity,
  buildRepaymentTagChangeOperations,
  executeRepaymentAdvancementOperations,
  resolveAdvancementTenant
} from './repayment-activity-mutations'

beforeEach(() => {
  loadCustomizationFixture()
})

describe('buildRepaymentMessageActivity', () => {
  test('délègue les communications aux API communication', () => {
    const activity = buildRepaymentMessageActivity('LOC-1', 'Merci de rétablir l’APL.', 'email', {
      subject: 'Dossier APL',
      action: 'Contacter la CAF'
    })
    const rcs = buildRepaymentMessageActivity('LOC-1', 'Bonjour', 'rcs', {
      action: 'Envoyer un RCS de relance'
    })
    expect(activity).toBeNull()
    expect(rcs).toBeNull()
  })

  test('rejette un courriel ou un RCS sans action', () => {
    expect(
      buildRepaymentMessageActivity('LOC-1', 'Corps', 'email', { subject: 'Objet' })
    ).toBeNull()
    expect(buildRepaymentMessageActivity('LOC-1', 'Bonjour', 'rcs')).toBeNull()
  })

  test('rejette les notes, SMS et courriels vides', () => {
    expect(buildRepaymentMessageActivity('LOC-1', '  ', 'note')).toBeNull()
    expect(
      buildRepaymentMessageActivity('LOC-1', '  ', 'rcs', {
        action: 'Envoyer un SMS de relance'
      })
    ).toBeNull()
    expect(
      buildRepaymentMessageActivity('LOC-1', '  ', 'email', { action: 'Contacter la CAF' })
    ).toBeNull()
  })

  test('construit une note impayes', () => {
    expect(buildRepaymentMessageActivity('LOC-1', '  À relancer  ', 'note')).toEqual({
      module: 'impayes',
      targetRef: 'LOC-1',
      type: 'note',
      content: 'À relancer'
    })
  })
})

describe('buildRepaymentAdvancementOperations', () => {
  test('un commentaire seul ne réécrit pas bucket et action', () => {
    const operations = buildRepaymentAdvancementOperations({
      ref: 'LOC-1',
      bucket: 'amiable',
      comment: 'À suivre',
      previousBucket: 'amiable'
    })

    expect(operations.map((operation) => operation.kind)).toEqual(['note'])
  })

  test('ne produit que les changements réels', () => {
    const operations = buildRepaymentAdvancementOperations({
      ref: 'LOC-1',
      bucket: 'contentieux',
      comment: '',
      previousBucket: 'amiable'
    })

    expect(operations.map((operation) => operation.kind)).toEqual(['bucket'])
  })

  test('porte le commentaire sur le changement de phase', () => {
    const operations = buildRepaymentAdvancementOperations({
      ref: 'LOC-1',
      bucket: 'pre_contentieux',
      comment: 'Échec des relances amiables.',
      previousBucket: 'amiable'
    })

    expect(operations).toHaveLength(1)
    expect(operations[0]?.activity).toEqual({
      module: 'impayes',
      targetRef: 'LOC-1',
      type: 'changement',
      field: 'etape',
      after: 'pre_contentieux',
      content: 'Échec des relances amiables.'
    })
  })
})

describe('buildRepaymentTagChangeOperations', () => {
  test('écrit le snapshot et la note sur un vrai changement', () => {
    const operations = buildRepaymentTagChangeOperations({
      ref: 'LOC-1',
      tags: ['+65 ans', 'décès'],
      previousTags: ['décès'],
      comment: '  Relance avec @bob  '
    })
    expect(operations).toHaveLength(1)
    expect(operations[0]?.kind).toBe('tags')
    expect(operations[0]?.activity).toEqual({
      module: 'impayes',
      targetRef: 'LOC-1',
      type: 'changement',
      field: 'etiquettes',
      after: ['décès', '+65 ans'],
      content: 'Relance avec @bob'
    })
  })

  test('une note seule ne réécrit pas les tags', () => {
    const operations = buildRepaymentTagChangeOperations({
      ref: 'LOC-1',
      tags: ['décès'],
      previousTags: ['décès'],
      comment: 'À suivre'
    })
    expect(operations.map((operation) => operation.kind)).toEqual(['note'])
  })

  test('ignore un no-op sans note, y compris un simple réordonnancement', () => {
    expect(
      buildRepaymentTagChangeOperations({
        ref: 'LOC-1',
        tags: ['+65 ans', 'décès'],
        previousTags: ['décès', '+65 ans'],
        comment: '  '
      })
    ).toEqual([])
  })

  test('écarte les tags hors configuration du snapshot', () => {
    const operations = buildRepaymentTagChangeOperations({
      ref: 'LOC-1',
      tags: ['décès', 'inconnu'],
      previousTags: ['inconnu'],
      comment: ''
    })
    expect(operations[0]?.activity).toEqual({
      module: 'impayes',
      targetRef: 'LOC-1',
      type: 'changement',
      field: 'etiquettes',
      after: ['décès']
    })
  })

  test('autorise un retrait total', () => {
    const operations = buildRepaymentTagChangeOperations({
      ref: 'LOC-1',
      tags: [],
      previousTags: ['décès'],
      comment: ''
    })
    expect(operations[0]?.activity).toEqual({
      module: 'impayes',
      targetRef: 'LOC-1',
      type: 'changement',
      field: 'etiquettes',
      after: []
    })
  })
})

describe('buildRepaymentAssignmentActivity', () => {
  test('marque l’assignation manuelle du Board', () => {
    const activity = buildRepaymentAssignmentActivity(
      'LOC-1',
      { login: 'Alice', email: ' alice@bailleur.fr ' },
      '@bob',
      'manual'
    )
    expect(activity).toEqual({
      module: 'impayes',
      targetRef: 'LOC-1',
      type: 'changement',
      field: 'referents',
      after: ['@alice']
    })
  })

  test('omet le commentaire quand il est absent ou vide', () => {
    const activity = buildRepaymentAssignmentActivity(
      'LOC-1',
      { login: 'alice', email: 'alice@bailleur.fr' },
      null,
      undefined,
      '   '
    )
    expect(activity).toEqual({
      module: 'impayes',
      targetRef: 'LOC-1',
      type: 'changement',
      field: 'referents',
      after: ['@alice']
    })
  })

  test('porte le commentaire avec mentions', () => {
    const activity = buildRepaymentAssignmentActivity(
      'LOC-1',
      { login: 'alice', email: 'alice@bailleur.fr' },
      null,
      'manual',
      '  Relance avec @bob  '
    )
    expect(activity).toEqual({
      module: 'impayes',
      targetRef: 'LOC-1',
      type: 'changement',
      field: 'referents',
      after: ['@alice'],
      content: 'Relance avec @bob'
    })
  })
})

describe('resolveAdvancementTenant', () => {
  test('cible le locataire explicite même si un autre dossier est sélectionné', () => {
    const a = { id_bail: 'LOC-A' }
    const b = { id_bail: 'LOC-B' }
    expect(resolveAdvancementTenant([a, b], a, 'LOC-B')).toEqual({
      id_bail: 'LOC-B',
      row: b
    })
  })

  test('retombe sur la sélection du Board sans id explicite', () => {
    const a = { id_bail: 'LOC-A' }
    expect(resolveAdvancementTenant([a], a)).toEqual({ id_bail: 'LOC-A', row: a })
  })

  test('retourne null sans sélection ni id', () => {
    expect(resolveAdvancementTenant([], null)).toBeNull()
  })
})

describe('executeRepaymentAdvancementOperations', () => {
  test('appelle onBucketStart puis onBucketFail si la création échoue', async () => {
    const started: string[] = []
    const failed: string[] = []
    const operations = buildRepaymentAdvancementOperations({
      ref: 'LOC-B',
      bucket: 'contentieux',
      comment: '',
      previousBucket: 'amiable'
    })
    const result = await executeRepaymentAdvancementOperations({
      operations,
      createActivity: async () => null,
      onBucketStart: () => started.push('start'),
      onBucketFail: () => failed.push('fail')
    })
    expect(result).toEqual({ allSucceeded: false, anySucceeded: false })
    expect(started).toEqual(['start'])
    expect(failed).toEqual(['fail'])
  })
})
