import { describe, expect, test } from 'bun:test'

import type { ChangeActivity } from '@/shared/types/activities'

import {
  buildCaseAssignmentActivity,
  buildCaseBucketChangeActivity,
  buildCaseTagChangeActivity,
  deriveCaseAssignment,
  deriveCaseBucket,
  deriveCaseTags
} from './case-activities'

function changeActivity(
  subject: string,
  details: ChangeActivity['details'],
  date = '2026-09-03T10:00:00Z'
): ChangeActivity {
  return {
    id: 1,
    threadId: null,
    module: 'reclamations',
    type: 'changement',
    targetRef: 'REC-1',
    id_bail: 'LOC-1',
    id_lot: null,
    id_reclamation: 'REC-1',
    id_client: null,
    occurredAt: date,
    updatedAt: null,
    author: '@alice',
    updatedBy: null,
    dueOn: null,
    channel: null,
    recipient: null,
    status: null,
    subject,
    content: null,
    details,
    mentions: [],
    idempotencyKey: null,
    externalId: null
  }
}

describe('case activity capabilities', () => {
  test('builds context-neutral assignment and tag activities', () => {
    const assignment = buildCaseAssignmentActivity({
      module: 'reclamations',
      ref: 'REC-1',
      user: { login: 'alice', email: 'alice@example.fr' },
      previousHandles: [],
      comment: '@bob prise en charge'
    })
    expect(assignment).toEqual({
      module: 'reclamations',
      targetRef: 'REC-1',
      type: 'changement',
      field: 'referents',
      after: ['@alice'],
      content: '@bob prise en charge'
    })

    const tags = buildCaseTagChangeActivity({
      module: 'reclamations',
      ref: 'REC-1',
      tags: ['Urgent', 'Technique'],
      previousTags: [],
      comment: ''
    })
    expect(tags).toEqual({
      module: 'reclamations',
      targetRef: 'REC-1',
      type: 'changement',
      field: 'etiquettes',
      after: ['Urgent', 'Technique']
    })
  })

  test('derives the latest persisted snapshots with source-data fallback', () => {
    expect(
      deriveCaseAssignment(
        [changeActivity('referents', { avant: [], apres: ['@alice'] })],
        'source@example.fr'
      )
    ).toEqual({ handle: '@alice', login: 'alice' })
    expect(
      deriveCaseTags([changeActivity('etiquettes', { avant: [], apres: ['Urgent'] })])
    ).toEqual(['Urgent'])
    expect(deriveCaseAssignment([], 'source@example.fr')).toEqual({
      handle: '@source',
      login: 'source'
    })
    expect(
      deriveCaseBucket(
        [changeActivity('etape', { avant: 'non_traitees', apres: 'en_cours' })],
        'non_traitees'
      )
    ).toBe('en_cours')
  })

  test('builds only real bucket transitions', () => {
    expect(
      buildCaseBucketChangeActivity({
        module: 'reclamations',
        ref: 'REC-1',
        bucket: 'en_attente',
        previousBucket: 'en_cours',
        comment: '@bob attente entreprise'
      })
    ).toEqual({
      module: 'reclamations',
      targetRef: 'REC-1',
      type: 'changement',
      field: 'etape',
      after: 'en_attente',
      content: '@bob attente entreprise'
    })
    expect(
      buildCaseBucketChangeActivity({
        module: 'reclamations',
        ref: 'REC-1',
        bucket: 'en_cours',
        previousBucket: 'en_cours'
      })
    ).toBeNull()
  })
})
