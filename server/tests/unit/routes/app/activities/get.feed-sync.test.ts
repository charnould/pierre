import { describe, expect, test } from 'bun:test'

import type { ActivityFeedSyncData, ActivityListItem } from '../../../../../../shared/activities'
import {
  ActivityFeedQuery as Query,
  etagForActivityFeed as etagFor
} from '../../../../../routes/activities'

const activity = (read: boolean): ActivityListItem => ({
  id: 1,
  threadId: null,
  module: 'reclamations',
  targetRef: 'REC-1',
  id_bail: null,
  id_lot: null,
  id_reclamation: 'REC-1',
  id_client: null,
  occurredAt: '2026-08-31T10:00:00Z',
  updatedAt: null,
  author: '@alice',
  updatedBy: null,
  dueOn: null,
  channel: null,
  recipient: null,
  externalId: null,
  idempotencyKey: null,
  mentions: [{ actor: '@bob', role: 'mention' }],
  type: 'note',
  status: null,
  subject: null,
  content: 'Test',
  details: null,
  my: { actor: '@bob', role: 'mention' },
  read,
  reaction: null,
  reactions: {}
})

describe('GET /activities/feed', () => {
  test('parses bounded feed windows and unique authors', () => {
    const parsed = Query.parse({
      authors: '@alice,@alice',
      unreadOnly: 'false',
      inboxLimit: '75',
      authoredLimit: '80'
    })
    expect(parsed).toMatchObject({
      authors: ['@alice'],
      unreadOnly: false,
      inboxLimit: 75,
      authoredLimit: 80
    })
    expect(Query.parse({})).toMatchObject({
      authors: [],
      unreadOnly: false,
      inboxLimit: 50,
      authoredLimit: 50
    })
  })

  test('changes the ETag when mention read state changes', () => {
    const unread: ActivityFeedSyncData = { notifications: [activity(false)], authored: [] }
    const read: ActivityFeedSyncData = { notifications: [activity(true)], authored: [] }
    expect(etagFor(unread)).not.toBe(etagFor(read))
    expect(etagFor(unread)).toBe(etagFor(unread))
  })
})
