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
  qualifyMissingBonsTravaux,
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

async function seedBonsTravaux(
  rows: Array<{ id_bon_travaux: string; prestations: string | null }>
) {
  await migrateDatastore(paths.database)
  const db = new Database(paths.database)
  db.run('DROP TABLE IF EXISTS bons_travaux')
  db.run('CREATE TABLE bons_travaux (id_bon_travaux TEXT PRIMARY KEY, prestations TEXT)')
  const insert = db.prepare('INSERT INTO bons_travaux (id_bon_travaux, prestations) VALUES (?, ?)')
  for (const row of rows) insert.run(row.id_bon_travaux, row.prestations)
  insert.finalize()
  db.close()
}

describe('qualify-model (versioned delta JSON cache)', () => {
  it('classifies missing reclamations once and re-qualifies automatically on model_version bump', async () => {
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
    expect(seen).toEqual(['', '', '   '])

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

  it('classifies bons_travaux with MARIO and skips cleanly when optional prestations column is absent', async () => {
    await migrateDatastore(paths.database)
    const db = new Database(paths.database)
    db.run('CREATE TABLE bons_travaux (id_bon_travaux TEXT PRIMARY KEY, bon_emis_le TEXT)')
    db.run("INSERT INTO bons_travaux VALUES ('BT-1', '2026-12-01')")
    db.close()

    expect(await qualifyMissingBonsTravaux(async () => marioSample, 'mario-1.0.0')).toBe(0)

    await seedBonsTravaux([
      { id_bon_travaux: 'BT-1', prestations: 'Remplacement mitigeur douche' },
      { id_bon_travaux: 'BT-2', prestations: null }
    ])

    const seen: string[] = []
    const count = await qualifyMissingBonsTravaux(async (text) => {
      seen.push(text)
      return marioSample
    }, 'mario-1.0.0')
    expect(count).toBe(2)
    expect(seen).toEqual(['Remplacement mitigeur douche', ''])

    const ro = new Database(paths.database, { readonly: true })
    const row = ro
      .query<{ output: string }, [string]>(
        "SELECT output FROM model_qualifications WHERE model = 'mario' AND item_id = ?"
      )
      .get('BT-1')
    expect(qualificationFingerprints(ro).get('mario')).toBe('mario-1.0.0:2')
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
