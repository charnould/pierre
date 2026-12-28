import { beforeEach, describe, expect, test } from 'bun:test'

import type { ChangeActivity } from '@pierre/shared/activities'
import { loadCustomizationFixture } from '@test/instance-customization-fixture'

import { sortRepaymentActivitiesDesc } from './repayment-advancement'
import {
  canonicalizeRepaymentTags,
  deriveRepaymentTags,
  deriveRepaymentTagsFromSorted,
  getRepaymentTagMeta,
  REPAYMENT_TAG_COLOR,
  repaymentTagOptions,
  sameRepaymentTagSet
} from './repayment-tags'

function tagsChangeActivity(params: {
  id: number
  occurredAt: string
  avant: string[]
  apres: string[]
}): ChangeActivity {
  return {
    id: params.id,
    threadId: null,
    module: 'impayes',
    type: 'changement',
    targetRef: 'LOC-1',
    id_bail: 'LOC-1',
    id_lot: null,
    id_reclamation: null,
    id_client: null,
    occurredAt: params.occurredAt,
    updatedAt: null,
    author: '@alice',
    updatedBy: null,
    dueOn: null,
    channel: null,
    recipient: null,
    status: null,
    subject: 'etiquettes',
    content: null,
    details: { avant: params.avant, apres: params.apres },
    mentions: [],
    idempotencyKey: null,
    externalId: null
  }
}

describe('repayment-tags', () => {
  beforeEach(() => {
    loadCustomizationFixture()
  })

  test('lit la liste fermée du store, dans l’ordre', () => {
    expect(repaymentTagOptions()).toEqual(['décès', '+65 ans'])
  })

  test('tous les tags partagent la même paire hex', () => {
    expect(REPAYMENT_TAG_COLOR).toEqual({
      bgColor: '#E8E8E8',
      textColor: '#333333'
    })
    for (const label of repaymentTagOptions()) {
      expect(getRepaymentTagMeta(label)).toEqual({
        label,
        color: REPAYMENT_TAG_COLOR
      })
    }
  })

  test('canonise dans l’ordre de configuration et ignore hors config', () => {
    expect(canonicalizeRepaymentTags(['+65 ans', 'décès', 'décès', 'inconnu'])).toEqual([
      'décès',
      '+65 ans'
    ])
  })

  test('compare les ensembles sans tenir à l’ordre de saisie', () => {
    expect(sameRepaymentTagSet(['décès', '+65 ans'], ['+65 ans', 'décès'])).toBe(true)
    expect(sameRepaymentTagSet(['décès'], ['décès', '+65 ans'])).toBe(false)
  })

  test('dérive le dernier snapshot, y compris un retrait total', () => {
    expect(
      deriveRepaymentTags([
        tagsChangeActivity({
          id: 1,
          occurredAt: '2026-06-10T10:00:00Z',
          avant: [],
          apres: ['décès']
        }),
        tagsChangeActivity({
          id: 2,
          occurredAt: '2026-06-11T11:00:00Z',
          avant: ['décès'],
          apres: []
        })
      ])
    ).toEqual([])
  })

  test('lit le snapshot le plus récent', () => {
    expect(
      deriveRepaymentTags([
        tagsChangeActivity({
          id: 1,
          occurredAt: '2026-06-10T10:00:00Z',
          avant: [],
          apres: ['décès']
        }),
        tagsChangeActivity({
          id: 2,
          occurredAt: '2026-06-11T11:00:00Z',
          avant: ['décès'],
          apres: ['+65 ans']
        })
      ])
    ).toEqual(['+65 ans'])
  })

  test('FromSorted égale le wrapper après tri canonique', () => {
    const unsorted = [
      tagsChangeActivity({
        id: 1,
        occurredAt: '2026-06-10T10:00:00Z',
        avant: [],
        apres: ['décès']
      }),
      tagsChangeActivity({
        id: 2,
        occurredAt: '2026-06-11T11:00:00Z',
        avant: ['décès'],
        apres: ['+65 ans']
      })
    ]

    expect(deriveRepaymentTagsFromSorted(sortRepaymentActivitiesDesc(unsorted))).toEqual(
      deriveRepaymentTags(unsorted)
    )
  })

  test('ignore un snapshot dont plus aucun tag n’est configuré', () => {
    expect(
      deriveRepaymentTags([
        tagsChangeActivity({
          id: 1,
          occurredAt: '2026-06-11T11:00:00Z',
          avant: [],
          apres: ['inconnu']
        })
      ])
    ).toEqual([])
  })
})
