import { Database } from 'bun:sqlite'
import { describe, expect, test } from 'bun:test'

import type { ActivityFeedSyncData, ActivityListItem } from '../../../../../../shared/activities'
import {
  ActivityFeedQuerySchema as Query,
  etagForActivityFeed as etagFor
} from '../../../../../routes/activities'
import { queryActivityFeed } from '../../../../../utils/activities/query'
import baselineSql from '../../../../../utils/migrations/000.sql' with { type: 'text' }

function activity(read: boolean): ActivityListItem {
  return {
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
  }
}

describe('GET /activities/feed', () => {
  test('parses bounded feed windows and unique authors', () => {
    const parsed = Query.parse({
      authors: '@alice,@alice',
      unreadOnly: 'false',
      inboxLimit: '75',
      authoredLimit: '80',
      tasksLimit: '30'
    })
    expect(parsed).toMatchObject({
      authors: ['@alice'],
      unreadOnly: false,
      inboxLimit: 75,
      authoredLimit: 80,
      tasksLimit: 30
    })
    expect(Query.parse({})).toMatchObject({
      authors: [],
      unreadOnly: false,
      inboxLimit: 50,
      authoredLimit: 50,
      tasksLimit: 50
    })
  })

  test('changes the ETag when mention read state or tasks change', () => {
    const empty = { authored: [], tasksMine: [], tasksDelegated: [] }
    const unread: ActivityFeedSyncData = {
      notifications: [activity(false)],
      ...empty
    }
    const read: ActivityFeedSyncData = {
      notifications: [activity(true)],
      ...empty
    }
    expect(etagFor(unread)).not.toBe(etagFor(read))
    expect(etagFor(unread)).toBe(etagFor(unread))
  })

  test('partitions tasksMine and tasksDelegated without starving delegated tasks', () => {
    const db = new Database(':memory:')
    try {
      db.run(baselineSql)
      const insert = db.query(
        `INSERT INTO activites (
           module, id_dossier, type, date_heure, modifie_le, auteur, statut, objet, contenu,
           echeance_le, details, technique
         ) VALUES (?1, ?2, ?3, ?4, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11)`
      )

      // 3 open tasks assigned to @alice (earliest due dates)
      for (let i = 1; i <= 3; i++) {
        insert.run(
          'impayes',
          `LOC-${i}`,
          'tache',
          `2026-12-0${i}T09:00:00Z`,
          '@bob',
          'ouvert',
          `Mine ${i}`,
          null,
          `2026-12-1${i}`,
          JSON.stringify({ assignes: ['@alice'] }),
          JSON.stringify({
            interactions: { '@alice': { role: 'assignation' } }
          })
        )
      }
      // 2 open tasks authored by @alice and delegated to @bob (later due dates)
      for (let i = 1; i <= 2; i++) {
        insert.run(
          'reclamations',
          `REC-${i}`,
          'tache',
          `2026-12-0${i}T10:00:00Z`,
          '@alice',
          'ouvert',
          `Delegated ${i}`,
          null,
          `2026-12-2${i}`,
          JSON.stringify({ assignes: ['@bob'] }),
          JSON.stringify({ interactions: { '@bob': { role: 'assignation' } } })
        )
      }
      // Closed task must be excluded
      insert.run(
        'impayes',
        'LOC-9',
        'tache',
        '2026-12-01T08:00:00Z',
        '@alice',
        'termine',
        'Done task',
        null,
        '2026-12-01',
        JSON.stringify({ assignes: ['@alice'] }),
        null
      )

      const feed = queryActivityFeed(db, '@alice', {
        modules: ['impayes', 'reclamations'],
        authors: ['@bob'],
        unreadOnly: false,
        inboxLimit: 50,
        authoredLimit: 50,
        tasksLimit: 2
      })

      expect(feed.tasksMine.map((row) => row.subject)).toEqual(['Mine 1', 'Mine 2'])
      expect(feed.tasksDelegated.map((row) => row.subject)).toEqual(['Delegated 1', 'Delegated 2'])
      expect(feed.notifications).toHaveLength(3)
      expect(feed.authored).toHaveLength(3)
    } finally {
      db.close()
    }
  })
})
