import { Database } from 'bun:sqlite'
import { describe, expect, it } from 'bun:test'

import { Hono } from 'hono'

import { listTickets as get_app_tickets } from '../../../../../routes/tickets'
import { importRows } from '../../../../../utils/knowledge/sqlite-table-import'
import { DEFAULT_TICKETS_SORT } from '../../../../../utils/tickets-query'
import { withTestDatastore } from '../../../../helpers/with-test-datastore'
import { seedInstanceSetup } from '../../../../seed-setup'

const FIXTURE_ROWS = [
  {
    id_reclamation: 'REQ-1',
    id_bail: 'LOC-A',
    id_lot: 'LOT-1',
    motif: 'fuite',
    type_affaire: 'sinistre'
  },
  {
    id_reclamation: 'REQ-2',
    id_bail: 'LOC-A',
    id_lot: 'LOT-2',
    motif: 'chauffage',
    type_affaire: 'technique'
  },
  {
    id_reclamation: 'REQ-3',
    id_bail: 'LOC-B',
    id_lot: 'LOT-1',
    motif: 'fuite',
    type_affaire: 'sinistre'
  },
  {
    id_reclamation: 'REQ-4',
    id_bail: 'LOC-B',
    id_lot: 'LOT-3',
    motif: 'ascenseur',
    type_affaire: 'technique'
  }
]

const paths = withTestDatastore('tickets_api', {
  scope: 'each',
  afterInit: () => seedInstanceSetup()
})
const DATASTORE_SQLITE = paths.database

const app = new Hono()
app.get('/tickets', get_app_tickets)
app.get('/tickets/meta', get_app_tickets)

async function seedTickets(): Promise<void> {
  const db = new Database(DATASTORE_SQLITE)
  try {
    await importRows(db, 'reclamations', FIXTURE_ROWS)
  } finally {
    db.close()
  }
}

function fetchTickets(query = ''): Promise<Response> {
  return Promise.resolve(app.fetch(new Request(`http://localhost/tickets${query}`)))
}

describe('GET /tickets', () => {
  it('returns 200 with data, schema meta and defaultSort', async () => {
    await seedTickets()
    const res = await fetchTickets()
    expect(res.status).toBe(200)

    const body = (await res.json()) as {
      data: { id_reclamation: string }[]
      meta: {
        total: number
        limit: number
        offset: number
        columns: { name: string; type: string }[]
        defaultSort: string
      }
    }
    expect(body.data).toHaveLength(4)
    expect(body.meta.total).toBe(4)
    expect(body.meta.defaultSort).toBe(DEFAULT_TICKETS_SORT)
    expect(body.meta.columns.map((c) => c.name)).toEqual([
      'id_reclamation',
      'id_bail',
      'id_lot',
      'motif',
      'type_affaire',
      'domaine',
      'integrite',
      'ton',
      'metiers',
      'ouvrages',
      'lieux',
      'espaces',
      'imputations',
      'signaux'
    ])
  })

  it('returns metadata without ticket rows on the metadata route', async () => {
    const response = await app.request('/tickets/meta?limit=1')
    expect(response.status).toBe(200)
    const body = (await response.json()) as Record<string, unknown>
    expect(body).not.toHaveProperty('data')
    expect(body).toHaveProperty('meta')
  })

  it('paginates with limit query param', async () => {
    await seedTickets()
    const res = await fetchTickets('?limit=2')
    const body = (await res.json()) as {
      data: unknown[]
      meta: { total: number }
    }
    expect(body.data).toHaveLength(2)
    expect(body.meta.total).toBe(4)
  })

  it('paginates inside the configured default bucket', async () => {
    await seedTickets()
    const res = await fetchTickets('?bucket=non_traitees&limit=1')
    const body = (await res.json()) as {
      data: { id_reclamation: string; pierre_bucket: string }[]
      meta: { total: number }
    }

    expect(res.status).toBe(200)
    expect(body.meta.total).toBe(4)
    expect(body.data).toHaveLength(1)
    expect(body.data[0]?.pierre_bucket).toBe('non_traitees')
  })

  it('rejects an unknown bucket', async () => {
    await seedTickets()
    const res = await fetchTickets('?bucket=inconnu')
    expect(res.status).toBe(400)
  })

  it('filters by id_reclamation', async () => {
    await seedTickets()
    const res = await fetchTickets('?id_reclamation=REQ-2')
    const body = (await res.json()) as { data: { id_reclamation: string }[] }
    expect(body.data).toHaveLength(1)
    expect(body.data[0]?.id_reclamation).toBe('REQ-2')
  })

  it('filters by schema column motif', async () => {
    await seedTickets()
    const res = await fetchTickets('?id_bail=LOC-B&motif=fuite')
    const body = (await res.json()) as { data: { id_reclamation: string }[] }
    expect(body.data).toHaveLength(1)
    expect(body.data[0]?.id_reclamation).toBe('REQ-3')
  })

  it('returns 400 for limit above max', async () => {
    await seedTickets()
    const res = await fetchTickets('?limit=1001')
    expect(res.status).toBe(400)
    const body = (await res.json()) as { error: { code: string } }
    expect(body.error.code).toBe('invalid_query')
  })

  it('accepts custom limit 378', async () => {
    await seedTickets()
    const res = await fetchTickets('?limit=378')
    expect(res.status).toBe(200)
  })

  it('filters with repeated query params (IN)', async () => {
    await seedTickets()
    const res = await fetchTickets('?motif=fuite&motif=chauffage')
    const body = (await res.json()) as { data: unknown[] }
    expect(body.data).toHaveLength(3)
  })

  it('applies structured rules sent by the app', async () => {
    await seedTickets()
    const rules = encodeURIComponent(
      JSON.stringify([{ kind: 'values', column: 'type_affaire', values: ['sinistre'] }])
    )
    const res = await fetchTickets(`?rules=${rules}`)
    const body = (await res.json()) as { data: { id_reclamation: string }[] }
    expect(res.status).toBe(200)
    expect(body.data.map((row) => row.id_reclamation)).toEqual(['REQ-3', 'REQ-1'])
  })

  it('rejects malformed structured rules', async () => {
    await seedTickets()
    const res = await fetchTickets('?rules=not-json')
    expect(res.status).toBe(400)
    expect(await res.json()).toEqual({
      error: {
        code: 'invalid_query',
        message: 'rules must be a valid JSON array'
      }
    })
  })

  it('returns 400 for invalid sort column', async () => {
    await seedTickets()
    const res = await fetchTickets('?sort=bad')
    expect(res.status).toBe(400)
    const body = (await res.json()) as { error: { code: string } }
    expect(body.error.code).toBe('invalid_query')
  })

  it('returns 400 for unknown filter column', async () => {
    await seedTickets()
    const res = await fetchTickets('?unknown_col=x')
    expect(res.status).toBe(400)
    const body = (await res.json()) as { error: { code: string } }
    expect(body.error.code).toBe('invalid_query')
  })

  it('returns empty list when table is missing', async () => {
    new Database(DATASTORE_SQLITE).close()
    const res = await fetchTickets()
    expect(res.status).toBe(200)
    const body = (await res.json()) as {
      data: unknown[]
      meta: { total: number; columns: unknown[]; defaultSort: string }
    }
    expect(body.data).toEqual([])
    expect(body.meta.total).toBe(0)
    expect(body.meta.columns).toEqual([])
    expect(body.meta.defaultSort).toBe(DEFAULT_TICKETS_SORT)
  })

  it('returns last row with offset beyond first page', async () => {
    await seedTickets()
    const res = await fetchTickets('?offset=3&limit=10&sort=id_reclamation')
    const body = (await res.json()) as { data: { id_reclamation: string }[] }
    expect(body.data).toHaveLength(1)
    expect(body.data[0]?.id_reclamation).toBe('REQ-4')
  })

  it('does not expose draft markers as table columns', async () => {
    await seedTickets()
    const res = await fetchTickets('?id_reclamation=REQ-1')
    const body = (await res.json()) as {
      data: { id_reclamation: string; draft_id_skills?: string[] }[]
    }
    expect(body.data[0]?.draft_id_skills).toBeUndefined()
  })
})
