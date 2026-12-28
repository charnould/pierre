import { Database } from 'bun:sqlite'
import { describe, expect, it } from 'bun:test'

import { Hono } from 'hono'

import { DATASTORE_TABLES } from '../../../../../../shared/core-data'
import { listDatastoreTables as get_app_datastore_tables } from '../../../../../routes/datastore'
import { type DatastoreTablesResult } from '../../../../../utils/datastore-tables'
import { importRows } from '../../../../../utils/knowledge/sqlite-table-import'
import { withTestDatastore } from '../../../../helpers/with-test-datastore'

const paths = withTestDatastore('datastore_tables_api', { scope: 'each' })
const DATASTORE_SQLITE = paths.database

const app = new Hono()
app.get('/datastore', get_app_datastore_tables)

function fetchTables(): Promise<Response> {
  return Promise.resolve(app.fetch(new Request('http://localhost/datastore')))
}

describe('GET /datastore', () => {
  it('returns 200 with every canonical table and presence flags', async () => {
    const res = await fetchTables()
    expect(res.status).toBe(200)

    const { data: body } = (await res.json()) as {
      data: DatastoreTablesResult
    }

    expect(body.tables).toHaveLength(DATASTORE_TABLES.length)
    expect(
      body.tables.every((row) => (DATASTORE_TABLES as readonly string[]).includes(row.name))
    ).toBe(true)
    expect(body.tables.every((row) => !row.exists)).toBe(true)
  })

  it('returns 200 with imported tables marked present', async () => {
    const db = new Database(DATASTORE_SQLITE)
    try {
      await importRows(db, 'prestations_travaux', [
        { id_prestation: 'TRV-1-01', id_commande: 'TRV-1' }
      ])
    } finally {
      db.close()
    }

    const res = await fetchTables()
    expect(res.status).toBe(200)

    const { data: body } = (await res.json()) as {
      data: DatastoreTablesResult
    }

    expect(body.tables.find((row) => row.name === 'prestations_travaux')?.exists).toBe(true)
    expect(body.tables.filter((row) => row.exists)).toHaveLength(1)
  })
})
