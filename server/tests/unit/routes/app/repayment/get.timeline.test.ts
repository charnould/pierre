import { Database } from 'bun:sqlite'
import { describe, expect, it } from 'bun:test'

import { Hono } from 'hono'

import { activityTimestamp } from '../../../../../../shared/activities'
import { listRepayment as controller } from '../../../../../routes/repayment'
import type { User } from '../../../../../utils/_schema'
import { createActivity, createTrustedActivity } from '../../../../../utils/activities/write'
import { importRows } from '../../../../../utils/knowledge/sqlite-table-import'
import { withTestDatastore } from '../../../../helpers/with-test-datastore'
import { createTestUser } from '../../../../test-user'

const user: User = {
  email: 'alice@example.org',
  isAdministrator: false,
  moduleIds: ['repayment'],
  chatbotIds: ['default']
}

const app = new Hono<{ Variables: { user: User } }>()
app.use('*', async (context, next) => {
  if (context.req.header('x-authenticated') === 'true') context.set('user', user)
  await next()
})
app.get('/repayment', controller)

const paths = withTestDatastore('repayment_timeline', {
  scope: 'each',
  afterInit: async (p) => {
    await createTestUser(user)
    const db = new Database(p.database)
    await importRows(db, 'ecritures_locataires', [
      {
        id_ecriture: 'EC-1',
        id_bail: 'BAIL-1',
        variation_dette_ttc_en_euros: 420,
        exigible_le: '2030-01-05'
      },
      {
        id_ecriture: 'EC-2',
        id_bail: 'BAIL-2',
        variation_dette_ttc_en_euros: 900,
        exigible_le: '2030-01-06'
      }
    ])
    db.close()
  }
})

function request(query: string, authenticated = true) {
  return app.request(`/repayment${query}`, {
    headers: authenticated ? { 'x-authenticated': 'true' } : {}
  })
}

describe('GET /repayment', () => {
  it('validates one exact lease id', async () => {
    for (const query of [
      '',
      '?id_bail=',
      '?id_bail=BAIL-1&id_bail=BAIL-2',
      '?id_bail=BAIL-1&extra=true',
      '?id_bail=BAIL-1&limit=501',
      '?id_bail=BAIL-1&offset=-1'
    ]) {
      const response = await request(query)
      expect(response.status).toBe(400)
      expect(await response.json()).toMatchObject({
        error: { code: 'invalid_query' }
      })
    }
  })

  it('combines movements, repayment activities and current open actions', async () => {
    createTrustedActivity({
      module: 'impayes',
      targetRef: 'BAIL-1',
      type: 'changement',
      field: 'etape',
      after: 'amiable',
      author: 'systeme'
    })
    createActivity(user.email, {
      module: 'impayes',
      targetRef: 'BAIL-1',
      type: 'tache',
      subject: 'Appeler le locataire',
      assignees: [user.email],
      dueOn: '2030-02-05'
    })

    const response = await request('?id_bail=BAIL-1')
    expect(response.status).toBe(200)
    expect(await response.json()).toMatchObject({
      data: {
        movements: [{ id_bail: 'BAIL-1', variation_dette_ttc_en_euros: 420 }],
        notifications: [
          { module: 'impayes', targetRef: 'BAIL-1' },
          { module: 'impayes', targetRef: 'BAIL-1' }
        ],
        openActionEvents: [
          {
            module: 'impayes',
            targetRef: 'BAIL-1',
            type: 'tache',
            status: 'ouvert'
          }
        ]
      },
      errors: { movements: false, notifications: false, openActions: false }
    })
  })

  it('does not leak a sibling lease and repeated reads are idempotent', async () => {
    createTrustedActivity({
      module: 'impayes',
      targetRef: 'BAIL-2',
      type: 'changement',
      field: 'etiquettes',
      after: ['fragile'],
      author: 'systeme'
    })

    const first = await request('?id_bail=BAIL-1')
    const second = await request('?id_bail=BAIL-1')
    const firstBody = await first.json()
    expect(firstBody).toEqual(await second.json())
    expect(JSON.stringify(firstBody)).not.toContain('BAIL-2')

    const db = new Database(paths.database, { readonly: true })
    expect(
      db.query<{ count: number }, []>('SELECT COUNT(*) AS count FROM activites').get()?.count
    ).toBe(1)
    db.close()
  })

  it('keeps activity data when the optional ledger table is absent', async () => {
    const db = new Database(paths.database)
    db.run('DROP TABLE ecritures_locataires')
    db.close()
    createTrustedActivity({
      module: 'impayes',
      targetRef: 'BAIL-1',
      type: 'changement',
      field: 'etiquettes',
      after: ['fragile'],
      author: 'systeme'
    })

    const response = await request('?id_bail=BAIL-1')
    expect(await response.json()).toMatchObject({
      data: {
        movements: [],
        notifications: [{ type: 'changement', subject: 'etiquettes' }]
      },
      errors: { movements: false, notifications: false, openActions: false }
    })
  })

  it('returns more than 2,000 activities and 500 actions/movements without truncation', async () => {
    const db = new Database(paths.database)
    await importRows(
      db,
      'ecritures_locataires',
      Array.from({ length: 501 }, (_, index) => ({
        id_ecriture: `EC-${index}`,
        id_bail: 'BAIL-1',
        variation_dette_ttc_en_euros: index % 2 === 0 ? 10 : -5,
        exigible_le: `2030-01-${String((index % 28) + 1).padStart(2, '0')}`,
        sequence: index
      }))
    )
    const insertTag = db.prepare(
      `INSERT INTO activites (
         module, type, id_dossier, id_bail, date_heure, modifie_le, auteur, objet, details
       ) VALUES ('impayes', 'changement', 'BAIL-1', 'BAIL-1', ?1, ?1, 'systeme', 'etiquettes', ?2)`
    )
    const insertAction = db.prepare(
      `INSERT INTO activites (
         module, type, id_dossier, id_bail, date_heure, modifie_le, echeance_le, auteur, statut, objet, details
       ) VALUES ('impayes', 'tache', 'BAIL-1', 'BAIL-1', ?1, ?1, '2041-01-01', '@alice', 'ouvert', ?2, ?3)`
    )
    db.transaction(() => {
      for (let index = 0; index < 2_001; index += 1) {
        const ts = activityTimestamp(new Date(Date.UTC(2035, 0, 1, 0, 0, index)))
        insertTag.run(ts, JSON.stringify({ avant: [], apres: [`tag-${index}`] }))
      }
      for (let index = 0; index < 501; index += 1) {
        const ts = activityTimestamp(new Date(Date.UTC(2040, 0, 1, 0, 0, index)))
        insertAction.run(ts, `Action ${index}`, JSON.stringify({ assignes: ['@alice'] }))
      }
    }).immediate()
    db.close()

    const response = await request('?id_bail=BAIL-1')
    expect(response.status).toBe(200)
    const body = (await response.json()) as {
      data: {
        movements: Record<string, unknown>[]
        notifications: Array<{ id: number }>
        openActionEvents: Array<{ id: number }>
      }
      errors: Record<string, boolean>
      meta?: unknown
    }
    expect(body.data.movements).toHaveLength(501)
    expect(body.data.notifications).toHaveLength(2_502)
    expect(body.data.openActionEvents).toHaveLength(501)
    expect(new Set(body.data.notifications.map((activity) => activity.id)).size).toBe(2_502)
    expect(new Set(body.data.openActionEvents.map((activity) => activity.id)).size).toBe(501)
    expect(body.errors).toEqual({
      movements: false,
      notifications: false,
      openActions: false
    })
    expect(body).not.toHaveProperty('meta')
  })
})
