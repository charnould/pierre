import { Database } from 'bun:sqlite'
import { describe, expect, it } from 'bun:test'

import { ensureDatastoreIndexes } from '../../../utils/datastore-indexes'

function listIndexes(db: Database) {
  return db
    .query<{ name: string; tbl_name: string; sql: string }, []>(
      `SELECT name, tbl_name, sql FROM sqlite_master
       WHERE type = 'index' AND sql IS NOT NULL
       ORDER BY name`
    )
    .all()
}

function createAllCoreTables(db: Database) {
  db.run('CREATE TABLE communes (code_commune_insee TEXT PRIMARY KEY)')
  db.run(
    'CREATE TABLE patrimoine (id_lot TEXT PRIMARY KEY, id_bail_occupant TEXT, batiment TEXT, code_commune_insee TEXT)'
  )
  db.run('CREATE TABLE baux (id_bail TEXT PRIMARY KEY, id_client TEXT, id_lot_principal TEXT)')
  db.run(
    'CREATE TABLE ecritures_locataires (id_ecriture TEXT PRIMARY KEY, id_bail TEXT, exigible_le TEXT)'
  )
  db.run(
    'CREATE TABLE reclamations (id_reclamation TEXT PRIMARY KEY, id_bail TEXT, id_lot TEXT, id_client_declarant TEXT)'
  )
  db.run('CREATE TABLE candidatures (id_candidature TEXT PRIMARY KEY, id_lot TEXT)')
  db.run(
    'CREATE TABLE prestations_travaux (id_prestation TEXT PRIMARY KEY, id_commande TEXT, id_bail TEXT, id_lot TEXT, id_reclamation TEXT)'
  )
}

describe('ensure_datastore_indexes', () => {
  it('creates all 14 secondary operational indexes across the 7 Core Data HLM v1.0 tables', () => {
    using db = new Database(':memory:')
    createAllCoreTables(db)

    ensureDatastoreIndexes(db)

    const indexes = listIndexes(db)
    expect(indexes.map((row) => row.name)).toEqual([
      'idx_baux_id_client',
      'idx_baux_id_lot_principal',
      'idx_candidatures_id_lot',
      'idx_ecritures_locataires_bail_date',
      'idx_patrimoine_batiment',
      'idx_patrimoine_code_commune_insee',
      'idx_patrimoine_id_bail_occupant',
      'idx_prestations_travaux_bail_lot',
      'idx_prestations_travaux_id_commande',
      'idx_prestations_travaux_id_lot',
      'idx_prestations_travaux_id_reclamation',
      'idx_reclamations_id_bail',
      'idx_reclamations_id_client_declarant',
      'idx_reclamations_id_lot'
    ])
    expect(indexes).toHaveLength(14)
    for (const index of indexes) {
      expect(index.sql.toUpperCase()).not.toContain(' WHERE ')
    }
  })

  it('indexes only the requested table and ignores non-Core-Data tables', () => {
    using db = new Database(':memory:')
    createAllCoreTables(db)
    db.run('CREATE TABLE _src_custom (id_bail TEXT)')

    ensureDatastoreIndexes(db, '_src_custom')
    expect(listIndexes(db)).toEqual([])

    ensureDatastoreIndexes(db, 'ecritures_locataires')
    expect(listIndexes(db).map((row) => row.name)).toEqual(['idx_ecritures_locataires_bail_date'])
  })

  it('guards every index with PRAGMA table_info', () => {
    using db = new Database(':memory:')
    db.run('CREATE TABLE ecritures_locataires (id_ecriture TEXT PRIMARY KEY, id_bail TEXT)')
    db.run('CREATE TABLE patrimoine (id_lot TEXT PRIMARY KEY, batiment TEXT)')

    ensureDatastoreIndexes(db)

    const names = listIndexes(db).map((row) => row.name)
    expect(names).toEqual(['idx_patrimoine_batiment'])
    expect(names).not.toContain('idx_ecritures_locataires_bail_date')
  })
})
