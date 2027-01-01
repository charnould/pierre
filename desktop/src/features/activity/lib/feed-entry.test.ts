import { describe, expect, mock, test } from 'bun:test'

import type { ActivityListItem } from '@pierre/shared/activities'

import type { ActivityTarget } from '@/features/activity/lib/activity-rail-context'
import type { ReaderTarget } from '@/features/activity/lib/reader-target'

import {
  activityRowKey,
  activityToTarget,
  canOpenFeedEntry,
  type FeedEntry,
  feedEntryKey,
  moduleLabel,
  openFeedEntry
} from './feed-entry'

function baseActivity(overrides: Partial<ActivityListItem> = {}): ActivityListItem {
  return {
    id: 10,
    threadId: null,
    module: 'reclamations',
    targetRef: 'REC-42',
    id_bail: null,
    id_lot: null,
    id_reclamation: 'REC-42',
    id_client: null,
    occurredAt: '2026-12-22T09:00:00Z',
    updatedAt: null,
    author: '@alice',
    updatedBy: null,
    dueOn: null,
    channel: null,
    recipient: null,
    externalId: null,
    idempotencyKey: null,
    mentions: [],
    type: 'note',
    status: null,
    subject: null,
    content: 'Bonjour',
    details: null,
    my: null,
    read: false,
    reaction: null,
    reactions: {},
    ...overrides
  } as ActivityListItem
}

describe('feed-entry', () => {
  test('derives stable keys and module labels', () => {
    const row = baseActivity({
      boost: {
        reactor: '@bob',
        emoji: '👍',
        reactedAt: '2026-12-22T10:00:00Z'
      }
    })
    expect(activityRowKey(row)).toBe('boost:10:@bob')
    expect(feedEntryKey({ kind: 'activity', row })).toBe('activity:boost:10:@bob')
    expect(moduleLabel('assurances')).toBe('Assurances')
    expect(moduleLabel('relocation')).toBe('Relocation')
    expect(moduleLabel('impayes')).toBe('Impayés')
  })

  test('opens insurance, relocation, tickets, repayment, intake and update targets', () => {
    const openedTargets: ActivityTarget[] = []
    const openedReaders: ReaderTarget[] = []
    const markedRead: FeedEntry[] = []
    const deps = {
      openContextTarget: (target: ActivityTarget) => openedTargets.push(target),
      openReader: (target: ReaderTarget) => openedReaders.push(target),
      markEntryRead: mock((entry: FeedEntry) => {
        markedRead.push(entry)
      })
    }

    const insuranceEntry: FeedEntry = {
      kind: 'activity',
      row: baseActivity({
        id: 21,
        module: 'assurances',
        targetRef: 'LOC-218',
        id_bail: 'LOC-218'
      })
    }
    expect(canOpenFeedEntry(insuranceEntry)).toBe(true)
    expect(activityToTarget(insuranceEntry.row)).toEqual({
      view: 'insurance',
      id_bail: 'LOC-218',
      activityId: 21
    })
    openFeedEntry(insuranceEntry, deps)

    const relocationEntry: FeedEntry = {
      kind: 'activity',
      row: baseActivity({
        id: 22,
        module: 'relocation',
        targetRef: 'ROT-1',
        id_lot: 'LOT-089'
      })
    }
    expect(canOpenFeedEntry(relocationEntry)).toBe(true)
    openFeedEntry(relocationEntry, deps)

    const intakeEntry: FeedEntry = {
      kind: 'activity',
      row: baseActivity({
        id: 23,
        module: 'collectes',
        targetRef: 'COL-1',
        type: 'collecte',
        subject: 'Enquête annuelle',
        content: 'Réponse locataire',
        details: { id_soumission: 'SUB-1', valeurs: { Nom: 'Dupont' } }
      })
    }
    openFeedEntry(intakeEntry, deps)

    const updateEntry: FeedEntry = {
      kind: 'update',
      entry: { slug: 'v2', title: 'Nouvelle version', date: '2026-12-20' },
      isRead: false
    }
    openFeedEntry(updateEntry, deps)

    expect(openedTargets).toEqual([
      { view: 'insurance', id_bail: 'LOC-218', activityId: 21 },
      {
        view: 'relocation',
        id_lot: 'LOT-089',
        rotationId: 'ROT-1',
        activityId: 22
      }
    ])
    expect(openedReaders).toHaveLength(2)
    expect(openedReaders[0]?.kind).toBe('intake')
    expect(openedReaders[1]).toEqual({
      kind: 'update',
      slug: 'v2',
      title: 'Nouvelle version',
      date: '2026-12-20'
    })
    expect(markedRead).toHaveLength(4)
  })
})
