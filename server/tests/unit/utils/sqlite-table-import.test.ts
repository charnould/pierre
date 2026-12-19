import { Database } from 'bun:sqlite'
import { describe, expect, test } from 'bun:test'

import { import_rows } from '../../../utils/knowledge/sqlite-table-import'

describe('sqlite-table-import (non-core tables)', () => {
  test('stores values verbatim without mutating casing, accents, hierarchies, or dates', async () => {
    const db = new Database(':memory:')
    await import_rows(db, 'tableau_annexe', [
      {
        date_export: '2026-06-15T14:30:00',
        id_lot: 'LOT-01A',
        code_commune_insee: '2A004',
        classe_dpe: 'f',
        nom_batiment: 'Résidence Cœur d’Île',
        gestion_hierarchie: 'direction_relation_client > agence_mansart',
        surface_en_m2: 64.5,
        nb_places: 2
      }
    ])
    const row = db.query<Record<string, unknown>, []>('SELECT * FROM tableau_annexe').get()
    const cols = new Map(
      db
        .query<{ name: string; type: string }, []>('PRAGMA table_info("tableau_annexe")')
        .all()
        .map((c) => [c.name, c.type])
    )
    db.close()

    expect(row).toEqual({
      date_export: '2026-06-15T14:30:00',
      id_lot: 'LOT-01A',
      code_commune_insee: '2A004',
      classe_dpe: 'f',
      nom_batiment: 'Résidence Cœur d’Île',
      gestion_hierarchie: 'direction_relation_client > agence_mansart',
      surface_en_m2: 64.5,
      nb_places: 2
    })
    expect(cols.get('surface_en_m2')).toBe('REAL')
    expect(cols.get('nb_places')).toBe('INTEGER')
    expect(cols.get('code_commune_insee')).toBe('TEXT')
  })

  test('forces TEXT type on an all-null *_le column', async () => {
    const db = new Database(':memory:')
    await import_rows(db, 'suivi', [
      { id_bail: 'B-1', conge_recu_le: null },
      { id_bail: 'B-2', conge_recu_le: null }
    ])

    const info = db
      .query<{ name: string; type: string }, []>('PRAGMA table_info("suivi")')
      .all()
      .find((column) => column.name === 'conge_recu_le')

    expect(info?.type).toBe('TEXT')
    db.close()
  })
})
