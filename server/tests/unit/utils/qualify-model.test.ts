import { Database } from 'bun:sqlite'
import { describe, expect, it } from 'bun:test'

import type { CarlReclamationResult, CarlTravauxResult } from '../../../../shared/carl'
import { migrateDatastore } from '../../../utils/migrations'
import {
  buildQualificationValueFilter,
  hasQualifications,
  parseQualificationOutput,
  QualificationError,
  qualificationFingerprints,
  qualifyMissing
} from '../../../utils/qualify-model'
import { withTestDatastore } from '../../helpers/with-test-datastore'

const paths = withTestDatastore('qualify_model', {
  scope: 'each',
  init: 'none'
})

const reclamationSample: CarlReclamationResult = {
  domaine: 'technique',
  motif: 'chauffage_panne',
  integrite: 'intacte',
  ton: 'neutre',
  metiers: ['chauffage'],
  ouvrages: ['radiateur'],
  lieux: ['logement'],
  espaces: ['sejour'],
  imputations: ['bailleur'],
  signaux: []
}

const travauxSample: CarlTravauxResult = {
  actes: ['remplacement'],
  metiers: ['plomberie'],
  ouvrages: ['robinetterie'],
  lieux: ['logement'],
  espaces: ['salle_de_bain'],
  imputations: [],
  signaux: []
}

async function seedReclamations(
  rows: Array<{ id_reclamation: string; message_initial: string | null }>
) {
  await migrateDatastore(paths.database)
  const db = new Database(paths.database)
  db.run('DROP TABLE IF EXISTS reclamations')
  db.run('CREATE TABLE reclamations (id_reclamation TEXT PRIMARY KEY, message_initial TEXT)')
  const insert = db.prepare(
    'INSERT INTO reclamations (id_reclamation, message_initial) VALUES (?, ?)'
  )
  for (const row of rows) insert.run(row.id_reclamation, row.message_initial)
  insert.finalize()
  db.close()
}

async function seedPrestationsTravaux(
  rows: Array<{ id_prestation: string; libelle_prestation: string | null }>
) {
  await migrateDatastore(paths.database)
  const db = new Database(paths.database)
  db.run('DROP TABLE IF EXISTS prestations_travaux')
  db.run(
    'CREATE TABLE prestations_travaux (id_prestation TEXT PRIMARY KEY, libelle_prestation TEXT)'
  )
  const insert = db.prepare(
    'INSERT INTO prestations_travaux (id_prestation, libelle_prestation) VALUES (?, ?)'
  )
  for (const row of rows) insert.run(row.id_prestation, row.libelle_prestation)
  insert.finalize()
  db.close()
}

describe('qualify-model (versioned delta JSON cache)', () => {
  it('classifies missing reclamations once (deduplicating identical texts) and re-qualifies automatically on model_version bump', async () => {
    await seedReclamations([
      { id_reclamation: 'a', message_initial: null },
      { id_reclamation: 'b', message_initial: '' },
      { id_reclamation: 'c', message_initial: '   ' }
    ])

    const seen: string[] = []
    const first = await qualifyMissing(
      'reclamations',
      async (text) => {
        seen.push(text)
        return reclamationSample
      },
      'carl-2.0.0'
    )
    expect(first).toBe(3)
    expect(seen).toEqual([''])

    // Same model_version: 100% cache hit
    seen.length = 0
    const second = await qualifyMissing(
      'reclamations',
      async () => {
        seen.push('unexpected')
        return { ...reclamationSample, domaine: 'administratif' }
      },
      'carl-2.0.0'
    )
    expect(second).toBe(0)
    expect(seen).toEqual([])

    // Model upgrade: invalidates stale version automatically
    const upgraded = await qualifyMissing(
      'reclamations',
      async () => ({ ...reclamationSample, motif: 'chauffage_insuffisant' }),
      'carl-2.1.0'
    )
    expect(upgraded).toBe(3)

    const db = new Database(paths.database, { readonly: true })
    const row = db
      .query<{ model_version: string; output: string }, [string]>(
        "SELECT model_version, output FROM model_qualifications WHERE table_name = 'reclamations' AND item_id = ?"
      )
      .get('a')
    expect(qualificationFingerprints(db).get('reclamations')).toBe('carl-2.1.0:3')
    expect(hasQualifications(db, 'reclamations')).toBe(true)
    expect(hasQualifications(db, 'prestations_travaux')).toBe(false)
    db.close()
    expect(row?.model_version).toBe('carl-2.1.0')
    expect(JSON.parse(row!.output)).toEqual({
      ...reclamationSample,
      motif: 'chauffage_insuffisant'
    })
  })

  it('classifies prestations_travaux with CARL travaux register, deduplicates identical labels, and skips when libelle_prestation is absent', async () => {
    await migrateDatastore(paths.database)
    const db = new Database(paths.database)
    db.run(
      'CREATE TABLE prestations_travaux (id_prestation TEXT PRIMARY KEY, commande_emise_le TEXT)'
    )
    db.run("INSERT INTO prestations_travaux VALUES ('BT-1-01', '2026-12-01')")
    db.close()

    expect(
      await qualifyMissing('prestations_travaux', async () => travauxSample, 'carl-2.0.0')
    ).toBe(0)

    await seedPrestationsTravaux([
      { id_prestation: 'BT-1-01', libelle_prestation: 'Remplacement mitigeur douche' },
      { id_prestation: 'BT-2-01', libelle_prestation: '  Remplacement mitigeur douche  ' },
      { id_prestation: 'BT-3-01', libelle_prestation: null }
    ])

    const seen: string[] = []
    const count = await qualifyMissing(
      'prestations_travaux',
      async (text) => {
        seen.push(text)
        return travauxSample
      },
      'carl-2.0.0'
    )
    expect(count).toBe(3)
    expect(seen).toEqual(['Remplacement mitigeur douche', ''])

    const ro = new Database(paths.database, { readonly: true })
    const row = ro
      .query<{ output: string }, [string]>(
        "SELECT output FROM model_qualifications WHERE table_name = 'prestations_travaux' AND item_id = ?"
      )
      .get('BT-2-01')
    expect(qualificationFingerprints(ro).get('prestations_travaux')).toBe('carl-2.0.0:3')
    ro.close()
    expect(parseQualificationOutput(row?.output)).toEqual({
      actes: ['remplacement'],
      metiers: ['plomberie'],
      ouvrages: ['robinetterie'],
      lieux: ['logement'],
      espaces: ['salle_de_bain']
    })
  })

  it('builds scalar and json_each SQL filters cleanly', () => {
    expect(buildQualificationValueFilter('domaine', 'expr', ['technique'])).toEqual({
      sql: 'expr = ?',
      params: ['technique']
    })
    expect(buildQualificationValueFilter('metiers', 'expr', ['plomberie', 'gaz'])).toEqual({
      sql: 'EXISTS (SELECT 1 FROM json_each(expr) WHERE value IN (?, ?))',
      params: ['plomberie', 'gaz']
    })
  })

  it('rejects a reclamations table missing message_initial', async () => {
    await migrateDatastore(paths.database)
    const db = new Database(paths.database)
    db.run('CREATE TABLE reclamations (id_reclamation TEXT PRIMARY KEY)')
    db.close()

    await expect(
      qualifyMissing('reclamations', async () => reclamationSample, 'carl-2.0.0')
    ).rejects.toThrow(new QualificationError('La colonne message_initial est absente.'))
  })

  it('keeps committed batches when classification fails and resumes the rest', async () => {
    await seedReclamations(
      Array.from({ length: 101 }, (_, index) => ({
        id_reclamation: `id-${index}`,
        message_initial: `message-${index}`
      }))
    )

    let calls = 0
    await expect(
      qualifyMissing(
        'reclamations',
        async () => {
          calls += 1
          if (calls === 101) throw new Error('panne')
          return reclamationSample
        },
        'carl-2.0.0'
      )
    ).rejects.toThrow('panne')

    const db = new Database(paths.database, { readonly: true })
    const cached = db
      .query<{ n: number }, []>(
        "SELECT COUNT(*) AS n FROM model_qualifications WHERE table_name = 'reclamations'"
      )
      .get()
    db.close()
    expect(cached?.n).toBe(100)

    const resumed: string[] = []
    const remaining = await qualifyMissing(
      'reclamations',
      async (text) => {
        resumed.push(text)
        return reclamationSample
      },
      'carl-2.0.0'
    )
    expect(remaining).toBe(1)
    expect(resumed).toEqual(['message-100'])
  })
})
