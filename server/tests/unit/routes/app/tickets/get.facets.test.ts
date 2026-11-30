import { Database } from 'bun:sqlite'
import { describe, expect, it } from 'bun:test'

import { Hono } from 'hono'

import { listTicketFacets as get_app_tickets_facets } from '../../../../../routes/tickets'
import { import_rows } from '../../../../../utils/knowledge/sqlite-table-import'
import { withTestDatastore } from '../../../../helpers/with-test-datastore'

const FIXTURE_ROWS = [
  {
    id_reclamation: 'REQ-1',
    id_locataire: 'LOC-A',
    id_lot: 'LOT-1',
    motif: 'fuite',
    type_affaire: 'sinistre'
  },
  {
    id_reclamation: 'REQ-2',
    id_locataire: 'LOC-A',
    id_lot: 'LOT-2',
    motif: 'chauffage',
    type_affaire: 'technique'
  }
]

const paths = withTestDatastore('tickets_facets_api', { scope: 'each', init: 'none' })
const DATASTORE_SQLITE = paths.database

const app = new Hono()
app.get('/tickets/facets', get_app_tickets_facets)

const seed_tickets = async (): Promise<void> => {
  const db = new Database(DATASTORE_SQLITE)
  try {
    await import_rows(db, 'reclamations', FIXTURE_ROWS)
  } finally {
    db.close()
  }
}

describe('GET /tickets/facets', () => {
  it('returns distinct values for a column', async () => {
    await seed_tickets()
    const res = await app.fetch(new Request('http://localhost/tickets/facets?column=motif'))
    expect(res.status).toBe(200)
    const body = (await res.json()) as {
      column: string
      values: string[]
      total: number
      filterable: boolean
    }
    expect(body.column).toBe('motif')
    expect(body.values).toEqual(['chauffage', 'fuite'])
    expect(body.total).toBe(2)
    expect(body.filterable).toBe(true)
  })

  it('returns filterable false when column has more than 99 distinct values', async () => {
    const rows = Array.from({ length: 100 }, (_, i) => ({
      id_reclamation: `REQ-${i + 1}`,
      id_locataire: 'LOC-A',
      id_lot: 'LOT-1',
      motif: `motif-${i + 1}`
    }))
    const db = new Database(DATASTORE_SQLITE)
    try {
      await import_rows(db, 'reclamations', rows)
    } finally {
      db.close()
    }

    const res = await app.fetch(new Request('http://localhost/tickets/facets?column=motif'))
    expect(res.status).toBe(200)
    const body = (await res.json()) as {
      values: string[]
      total: number
      filterable: boolean
    }
    expect(body.total).toBe(100)
    expect(body.filterable).toBe(false)
    expect(body.values).toEqual([])
  })

  it('returns search matches when column exceeds 99 distinct values and q is provided', async () => {
    const rows = Array.from({ length: 100 }, (_, i) => ({
      id_reclamation: `REQ-${i + 1}`,
      id_locataire: 'LOC-A',
      id_lot: 'LOT-1',
      motif: i === 0 ? 'fuite-unique' : `motif-${i + 1}`
    }))
    const db = new Database(DATASTORE_SQLITE)
    try {
      await import_rows(db, 'reclamations', rows)
    } finally {
      db.close()
    }

    const res = await app.fetch(new Request('http://localhost/tickets/facets?column=motif&q=fuite'))
    expect(res.status).toBe(200)
    const body = (await res.json()) as { values: string[]; filterable: boolean }
    expect(body.filterable).toBe(false)
    expect(body.values).toEqual(['fuite-unique'])
  })

  it('returns 400 when column is missing', async () => {
    await seed_tickets()
    const res = await app.fetch(new Request('http://localhost/tickets/facets'))
    expect(res.status).toBe(400)
  })

  it('returns 400 for unknown column', async () => {
    await seed_tickets()
    const res = await app.fetch(new Request('http://localhost/tickets/facets?column=bad'))
    expect(res.status).toBe(400)
  })
})
