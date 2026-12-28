import { Database } from 'bun:sqlite'
import { afterEach, beforeEach, describe, expect, it } from 'bun:test'

import { Hono } from 'hono'

import { postTelemetry as controller } from '../../../../routes/telemetry'
import { withTestDatastore } from '../../../helpers/with-test-datastore'

const paths = withTestDatastore('telemetry_post', { scope: 'each' })

const app = new Hono()
app.post('/telemetry', controller)

describe('POST /telemetry', () => {
  const prevCollector = Bun.env['PIERRE_TELEMETRY_COLLECTOR']
  beforeEach(() => {
    Bun.env['PIERRE_TELEMETRY_COLLECTOR'] = '1'
  })
  afterEach(() => {
    if (prevCollector === undefined) delete Bun.env['PIERRE_TELEMETRY_COLLECTOR']
    else Bun.env['PIERRE_TELEMETRY_COLLECTOR'] = prevCollector
  })

  it('returns 404 when collector mode is disabled', async () => {
    delete Bun.env['PIERRE_TELEMETRY_COLLECTOR']
    const res = await app.fetch(
      new Request('http://localhost/telemetry', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          host: 'https://IA.Bailleur.FR',
          events: [{ event: 'ia.discussion', createdAt: '2026-12-20T10:00:00Z' }]
        })
      })
    )
    expect(res.status).toBe(404)
  })

  it('persists a normalized batch of events in the telemetry table', async () => {
    const res = await app.fetch(
      new Request('http://localhost/telemetry', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          host: 'https://IA.Bailleur.FR',
          events: [
            { event: 'ia.discussion', createdAt: '2026-12-20T10:00:00Z' },
            {
              event: 'donnees.otto_sortant',
              createdAt: '2026-12-20T10:00:05Z',
              extra: true
            }
          ]
        })
      })
    )

    expect(res.status).toBe(204)
    expect(await res.text()).toBe('')

    using sql = new Database(`${paths.root}/datastore.sqlite`)
    const rows = sql
      .query<{ created_at: string; host: string; event: string }, []>(
        'SELECT created_at, host, event FROM telemetry ORDER BY id'
      )
      .all()

    expect(rows).toEqual([
      {
        created_at: '2026-12-20T10:00:00Z',
        host: 'ia.bailleur.fr',
        event: 'ia.discussion'
      },
      {
        created_at: '2026-12-20T10:00:05Z',
        host: 'ia.bailleur.fr',
        event: 'donnees.otto_sortant'
      }
    ])
  })

  it('returns 400 for disallowed hosts', async () => {
    for (const host of ['localhost', '127.0.0.1', 'pierre.local', 'bailleur.example.org']) {
      const res = await app.fetch(
        new Request('http://localhost/telemetry', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            host,
            events: [{ event: 'ia.discussion', createdAt: '2026-12-20T10:00:00Z' }]
          })
        })
      )
      expect(res.status, host).toBe(400)
      expect(await res.json()).toEqual({
        error: { code: 'invalid_host', message: 'Invalid telemetry host' }
      })
    }
  })

  it('returns 400 for invalid payload', async () => {
    const res = await app.fetch(
      new Request('http://localhost/telemetry', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ host: 'ia.bailleur.fr', events: [] })
      })
    )

    expect(res.status).toBe(400)
    expect((await res.json()) as unknown).toMatchObject({
      error: { code: 'invalid_body' }
    })
  })

  it('returns 400 for malformed JSON instead of 500', async () => {
    const res = await app.fetch(
      new Request('http://localhost/telemetry', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: '{bad json'
      })
    )

    expect(res.status).toBe(400)
  })
})
