import { Database } from 'bun:sqlite'
import { describe, expect, it } from 'bun:test'

import { Hono } from 'hono'

import { listLedger as getLedger } from '../../../../../routes/ledger'
import { authenticate } from '../../../../../utils/authenticate-user'
import { import_rows } from '../../../../../utils/knowledge/sqlite-table-import'
import { withTestDatastore } from '../../../../helpers/with-test-datastore'

const route = new Hono()
route.get('/ledger', authenticate, getLedger)

const controller = new Hono()
controller.get('/ledger', getLedger)
controller.get('/ledger/meta', getLedger)

withTestDatastore('ledger_controller', {
  scope: 'each',
  afterInit: async (p) => {
    const db = new Database(p.database)
    await import_rows(db, 'ecritures_locataires', [
      {
        id_ecriture: 'EC-1',
        id_bail: 'BAIL-1',
        variation_dette_ttc_en_euros: 150,
        exigible_le: '2030-01-15'
      }
    ])
    db.run('INSERT INTO lease_balances (id_bail, balance_cents) VALUES (?, ?)', ['BAIL-1', 15000])
    db.close()
  }
})

describe('GET /ledger', () => {
  it('requires an authenticated app session', async () => {
    const response = await route.request('/ledger')
    expect(response.status).toBe(401)
    expect(await response.json()).toEqual({
      error: { code: 'unauthorized', message: 'Authentication required' }
    })
  })

  it('returns the paginated ledger contract without mutating it', async () => {
    const first = await controller.request('/ledger?limit=1&offset=0')
    const second = await controller.request('/ledger?limit=1&offset=0')
    expect(first.status).toBe(200)
    expect(await first.clone().json()).toEqual(await second.json())
    expect(await first.json()).toMatchObject({
      data: [{ id_bail: 'BAIL-1', solde_locataire: 150 }],
      meta: { total: 1, limit: 1, offset: 0 }
    })
  })

  it('returns metadata without ledger rows on the metadata route', async () => {
    const response = await controller.request('/ledger/meta?limit=1')
    expect(response.status).toBe(200)
    const body = (await response.json()) as Record<string, unknown>
    expect(body).not.toHaveProperty('data')
    expect(body).toHaveProperty('meta')
  })

  it('rejects invalid pagination, sort and filter columns', async () => {
    expect((await controller.request('/ledger?limit=0')).status).toBe(400)
    expect((await controller.request('/ledger?limit=1&limit=2')).status).toBe(400)
    expect((await controller.request('/ledger?sort=unknown')).status).toBe(400)
    expect((await controller.request('/ledger?unknown=value')).status).toBe(400)
  })
})
