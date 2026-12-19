import { Database } from 'bun:sqlite'
import { describe, expect, it } from 'bun:test'
import { rm } from 'node:fs/promises'

import {
  CORE_DATA_CONTRACT,
  DATASTORE_TABLES,
  type DatastoreTableStatus,
  get_datastore_tables
} from '../../../utils/datastore-tables'
import { import_rows } from '../../../utils/knowledge/sqlite-table-import'
import { withTestDatastore } from '../../helpers/with-test-datastore'

const paths = withTestDatastore('datastore_tables', { scope: 'each' })
const DATASTORE_SQLITE = paths.database

const all_missing = (): DatastoreTableStatus[] =>
  [...DATASTORE_TABLES].sort((a, b) => a.localeCompare(b)).map((name) => ({ name, exists: false }))

describe('get_datastore_tables', () => {
  it('exposes the canonical Core Data contract in business order', () => {
    expect(CORE_DATA_CONTRACT.map(({ table, filename }) => ({ table, filename }))).toEqual([
      { table: 'patrimoine', filename: 'core.patrimoine.csv' },
      { table: 'baux', filename: 'core.baux.csv' },
      { table: 'communes', filename: 'core.communes.csv' },
      { table: 'ecritures_locataires', filename: 'core.ecritures_locataires.csv' },
      { table: 'reclamations', filename: 'core.reclamations.csv' },
      { table: 'candidatures', filename: 'core.candidatures.csv' },
      { table: 'bons_travaux', filename: 'core.bons_travaux.csv' }
    ])
  })

  it('returns all tables as absent when none are imported', () => {
    expect(get_datastore_tables().tables).toEqual(all_missing())
  })

  it('returns all tables as absent when datastore.sqlite is missing', async () => {
    await rm(DATASTORE_SQLITE, { force: true })
    expect(get_datastore_tables().tables).toEqual(all_missing())
  })

  it('propagates datastore corruption instead of reporting every table absent', async () => {
    await rm(DATASTORE_SQLITE, { force: true })
    await Bun.write(DATASTORE_SQLITE, 'not a sqlite database')
    expect(() => get_datastore_tables()).toThrow()
  })

  it('marks only imported tables as present and sorts present rows first', async () => {
    const db = new Database(DATASTORE_SQLITE)
    try {
      await import_rows(db, 'reclamations', [
        { id_reclamation: 'REQ-1', id_bail: 'BAIL-A', id_lot: 'LOT-1' }
      ])
      await import_rows(db, 'ecritures_locataires', [
        {
          id_ecriture: 'EC-1',
          id_bail: 'BAIL-A',
          variation_dette_ttc_en_euros: 450
        }
      ])
    } finally {
      db.close()
    }

    const result = get_datastore_tables()

    expect(result.tables.map((t) => t.name)).toEqual([
      'ecritures_locataires',
      'reclamations',
      'baux',
      'bons_travaux',
      'candidatures',
      'communes',
      'patrimoine'
    ])
    expect(result.tables.filter((t) => t.exists).map((t) => t.name)).toEqual([
      'ecritures_locataires',
      'reclamations'
    ])
  })
})
