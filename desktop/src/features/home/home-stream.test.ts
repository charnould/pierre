import { describe, expect, test } from 'bun:test'

import type { FeedEntry } from '@/features/activity/lib/feed-entry'
import type { ActivityListItem, TaskActivity } from '@/shared/types/activities'

import { buildPersonalStream } from './home-stream'

function task(
  id: number,
  subject: string,
  dueOn: string | null,
  overrides: Partial<TaskActivity> = {}
): TaskActivity {
  return {
    id,
    threadId: null,
    module: 'impayes',
    targetRef: `LOC-${id}`,
    id_bail: `LOC-${id}`,
    id_lot: null,
    id_reclamation: null,
    id_client: null,
    occurredAt: '2026-12-20T08:00:00Z',
    updatedAt: null,
    author: '@bob',
    updatedBy: null,
    dueOn,
    channel: null,
    recipient: null,
    externalId: null,
    idempotencyKey: null,
    mentions: [{ actor: '@alice', role: 'assignation' }],
    type: 'tache',
    status: 'ouvert',
    subject,
    content: null,
    details: { assignes: ['@alice'] },
    ...overrides
  }
}

function noteNotification(id: number, occurredAt: string, read: boolean): FeedEntry {
  const row: ActivityListItem = {
    id,
    threadId: null,
    module: 'reclamations',
    targetRef: `REC-${id}`,
    id_bail: null,
    id_lot: null,
    id_reclamation: `REC-${id}`,
    id_client: null,
    occurredAt,
    updatedAt: null,
    author: '@marie',
    updatedBy: null,
    dueOn: null,
    channel: null,
    recipient: null,
    externalId: null,
    idempotencyKey: null,
    mentions: [{ actor: '@alice', role: 'mention' }],
    type: 'note',
    status: null,
    subject: null,
    content: `Note ${id}`,
    details: null,
    my: { actor: '@alice', role: 'mention' },
    read,
    reaction: null,
    reactions: {}
  }
  return { kind: 'activity', row }
}

describe('buildPersonalStream', () => {
  const today = '2026-12-22'

  test('orders overdue -> today -> notifications -> upcoming and deduplicates tasks from notifications', () => {
    const overdueMine = task(1, 'Rappeler Mme Martin', '2026-12-18')
    const overdueDelegated = task(2, 'Relancer chauffagiste', '2026-12-19', {
      author: '@alice',
      details: { assignes: ['@bob'] }
    })
    const todayMine = task(3, 'Valider dispo', '2026-12-22')
    const upcomingMine = task(4, 'Préparer commission', '2026-12-28')

    // Assignment notification for task #1 must be deduplicated
    const taskNotif: FeedEntry = {
      kind: 'activity',
      row: {
        ...overdueMine,
        my: { actor: '@alice', role: 'assignation' },
        read: false,
        reaction: null,
        reactions: {}
      }
    }
    const unreadNote = noteNotification(10, '2026-12-22T08:14:00Z', false)
    const readNote = noteNotification(11, '2026-12-22T07:00:00Z', true)

    const result = buildPersonalStream({
      notifications: [taskNotif, unreadNote, readNote],
      tasksMine: [upcomingMine, todayMine, overdueMine],
      tasksDelegated: [overdueDelegated],
      todayIso: today,
      filter: 'all',
      includeRead: false
    })

    expect(result.items.map((item) => item.key)).toEqual([
      'task:1',
      'task:2',
      'task:3',
      'activity:10',
      'task:4'
    ])
    expect(result.upcomingDividerIndex).toBe(4)
    expect(result.counts).toEqual({ all: 5, mine: 3, delegated: 1, unread: 1 })
    const first = result.items[0]
    expect(first?.kind === 'task' && first.overdueDays).toBe(4)
    expect(first?.kind === 'task' && first.unreadEntry).toBe(taskNotif)
  })

  test('respects includeRead boundary and segmented filters', () => {
    const unreadNote = noteNotification(10, '2026-12-22T08:14:00Z', false)
    const readNote = noteNotification(11, '2026-12-22T07:00:00Z', true)

    const homeStream = buildPersonalStream({
      notifications: [unreadNote, readNote],
      tasksMine: [],
      tasksDelegated: [],
      todayIso: today,
      filter: 'all',
      includeRead: false
    })
    expect(homeStream.items.map((item) => item.key)).toEqual(['activity:10'])

    const panelStream = buildPersonalStream({
      notifications: [unreadNote, readNote],
      tasksMine: [],
      tasksDelegated: [],
      todayIso: today,
      filter: 'all',
      includeRead: true
    })
    expect(panelStream.items.map((item) => item.key)).toEqual(['activity:10', 'activity:11'])

    const unreadOnly = buildPersonalStream({
      notifications: [unreadNote, readNote],
      tasksMine: [task(1, 'Tâche', '2026-12-22')],
      tasksDelegated: [],
      todayIso: today,
      filter: 'unread',
      includeRead: true
    })
    expect(unreadOnly.items.map((item) => item.key)).toEqual(['activity:10'])
  })
})
