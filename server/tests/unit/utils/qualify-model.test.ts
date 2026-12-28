import { Database } from 'bun:sqlite'
import { describe, expect, it } from 'bun:test'

import { type Mention } from '../../../utils/carl'
import { type MarioResult } from '../../../utils/mario'
import { migrateDatastore } from '../../../utils/migrations'
import {
  parseQualificationOutput,
  QualificationError,
  qualificationFingerprints,
  qualificationOutputKeys,
  qualifyMissingPrestationsTravaux,
  qualifyMissingReclamations
} from '../../../utils/qualify-model'
import { withTestDatastore } from '../../helpers/with-test-datastore'

const paths = withTestDatastore('qualify_model', {
  scope: 'each',
  init: 'none'
})

const mention = {
  domaine: 'technique',
  sous_domaine: 'chauffage',
  motif: 'panne',
  integrite_physique: 'intacte',
  lieu: 'logement',
  obligation_reglementaire: 'bailleur',
  ton: 'neutre'
} satisfies Mention

const marioSample = {
  corps_etat: ['plomberie'],
  acte: ['intervention'],
  lieu: ['logement'],
  espaces: ['salle_de_bain'],
  signaux: [],
  sous_domaines_carl: ['eau', 'sanitaires']
} satisfies MarioResult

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
    const first = await qualifyMissingReclamations(async (text) => {
      seen.push(text)
      return mention
    }, 'carl-1.0.1')
    expect(first).toBe(3)
    expect(seen).toEqual([''])

    // Same model_version: 100% cache hit
    seen.length = 0
    const second = await qualifyMissingReclamations(async () => {
      seen.push('unexpected')
      return { ...mention, domaine: 'administratif' }
    }, 'carl-1.0.1')
    expect(second).toBe(0)
    expect(seen).toEqual([])

    // Model upgrade: invalidates stale version automatically
    const upgraded = await qualifyMissingReclamations(async () => {
      return { ...mention, motif: 'radiateur_froid' }
    }, 'carl-2.0.0')
    expect(upgraded).toBe(3)

    const db = new Database(paths.database, { readonly: true })
    const row = db
      .query<{ model_version: string; output: string }, [string]>(
        "SELECT model_version, output FROM model_qualifications WHERE model = 'carl' AND item_id = ?"
      )
      .get('a')
    expect(qualificationFingerprints(db).get('carl')).toBe('carl-2.0.0:3')
    expect(qualificationOutputKeys(db, 'carl')).toContain('domaine')
    db.close()
    expect(row?.model_version).toBe('carl-2.0.0')
    expect(JSON.parse(row!.output)).toEqual({
      ...mention,
      motif: 'radiateur_froid'
    })
  })

  it('classifies prestations_travaux with MARIO, deduplicates identical labels in memory, and skips when libelle_prestation is absent', async () => {
    await migrateDatastore(paths.database)
    const db = new Database(paths.database)
    db.run(
      'CREATE TABLE prestations_travaux (id_prestation TEXT PRIMARY KEY, commande_emise_le TEXT)'
    )
    db.run("INSERT INTO prestations_travaux VALUES ('BT-1-01', '2026-12-01')")
    db.close()

    expect(await qualifyMissingPrestationsTravaux(async () => marioSample, 'mario-1.0.0')).toBe(0)

    await seedPrestationsTravaux([
      { id_prestation: 'BT-1-01', libelle_prestation: 'Remplacement mitigeur douche' },
      { id_prestation: 'BT-2-01', libelle_prestation: '  Remplacement mitigeur douche  ' },
      { id_prestation: 'BT-3-01', libelle_prestation: null }
    ])

    const seen: string[] = []
    const count = await qualifyMissingPrestationsTravaux(async (text) => {
      seen.push(text)
      return marioSample
    }, 'mario-1.0.0')
    expect(count).toBe(3)
    expect(seen).toEqual(['Remplacement mitigeur douche', ''])

    const ro = new Database(paths.database, { readonly: true })
    const row = ro
      .query<{ output: string }, [string]>(
        "SELECT output FROM model_qualifications WHERE model = 'mario' AND item_id = ?"
      )
      .get('BT-2-01')
    expect(qualificationFingerprints(ro).get('mario')).toBe('mario-1.0.0:3')
    ro.close()
    expect(parseQualificationOutput(row?.output)).toEqual({
      corps_etat: ['plomberie'],
      acte: ['intervention'],
      lieu: ['logement'],
      espaces: ['salle_de_bain'],
      sous_domaines_carl: ['eau', 'sanitaires']
    })
  })

  it('rejects a reclamations table missing message_initial', async () => {
    await migrateDatastore(paths.database)
    const db = new Database(paths.database)
    db.run('CREATE TABLE reclamations (id_reclamation TEXT PRIMARY KEY)')
    db.close()

    await expect(qualifyMissingReclamations(async () => mention, 'carl-1.0.1')).rejects.toThrow(
      new QualificationError('La colonne message_initial est absente.')
    )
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
      qualifyMissingReclamations(async () => {
        calls += 1
        if (calls === 101) throw new Error('panne')
        return mention
      }, 'carl-1.0.1')
    ).rejects.toThrow('panne')

    const db = new Database(paths.database, { readonly: true })
    const cached = db
      .query<{ n: number }, []>(
        "SELECT COUNT(*) AS n FROM model_qualifications WHERE model = 'carl'"
      )
      .get()
    db.close()
    expect(cached?.n).toBe(100)

    const resumed: string[] = []
    const remaining = await qualifyMissingReclamations(async (text) => {
      resumed.push(text)
      return mention
    }, 'carl-1.0.1')
    expect(remaining).toBe(1)
    expect(resumed).toEqual(['message-100'])
  })
})
