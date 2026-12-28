import { Database } from 'bun:sqlite'
import { describe, expect, it } from 'bun:test'
import { rm } from 'node:fs/promises'

import { CORE_DATA_CONTRACT, DATASTORE_TABLES } from '../../../../shared/core-data'
import { type DatastoreTableStatus, getDatastoreTables } from '../../../utils/datastore-tables'
import { importRows } from '../../../utils/knowledge/sqlite-table-import'
import { withTestDatastore } from '../../helpers/with-test-datastore'

const paths = withTestDatastore('datastore_tables', { scope: 'each' })
const DATASTORE_SQLITE = paths.database

function allMissing(): DatastoreTableStatus[] {
  return [...DATASTORE_TABLES]
    .toSorted((a, b) => a.localeCompare(b))
    .map((name) => ({ name, exists: false }))
}

describe('get_datastore_tables', () => {
  it('exposes the canonical Core Data contract in business order', () => {
    expect(CORE_DATA_CONTRACT.map(({ table, filename }) => ({ table, filename }))).toEqual([
      { table: 'patrimoine', filename: 'core.patrimoine.csv' },
      { table: 'baux', filename: 'core.baux.csv' },
      { table: 'communes', filename: 'core.communes.csv' },
      {
        table: 'ecritures_locataires',
        filename: 'core.ecritures_locataires.csv'
      },
      { table: 'reclamations', filename: 'core.reclamations.csv' },
      { table: 'candidatures', filename: 'core.candidatures.csv' },
      { table: 'prestations_travaux', filename: 'core.prestations_travaux.csv' }
    ])
  })

  it('returns all tables as absent when none are imported', () => {
    expect(getDatastoreTables().tables).toEqual(allMissing())
  })

  it('returns all tables as absent when datastore.sqlite is missing', async () => {
    await rm(DATASTORE_SQLITE, { force: true })
    expect(getDatastoreTables().tables).toEqual(allMissing())
  })

  it('propagates datastore corruption instead of reporting every table absent', async () => {
    await rm(DATASTORE_SQLITE, { force: true })
    await Bun.write(DATASTORE_SQLITE, 'not a sqlite database')
    expect(() => getDatastoreTables()).toThrow()
  })

  it('marks only imported tables as present and sorts present rows first', async () => {
    const db = new Database(DATASTORE_SQLITE)
    try {
      await importRows(db, 'reclamations', [
        { id_reclamation: 'REQ-1', id_bail: 'BAIL-A', id_lot: 'LOT-1' }
      ])
      await importRows(db, 'ecritures_locataires', [
        {
          id_ecriture: 'EC-1',
          id_bail: 'BAIL-A',
          variation_dette_ttc_en_euros: 450
        }
      ])
    } finally {
      db.close()
    }

    const result = getDatastoreTables()

    expect(result.tables.map((t) => t.name)).toEqual([
      'ecritures_locataires',
      'reclamations',
      'baux',
      'candidatures',
      'communes',
      'patrimoine',
      'prestations_travaux'
    ])
    expect(result.tables.filter((t) => t.exists).map((t) => t.name)).toEqual([
      'ecritures_locataires',
      'reclamations'
    ])
  })
})
