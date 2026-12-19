import { Database } from 'bun:sqlite'
import { describe, expect, it } from 'bun:test'

import { type Mention } from '../../../utils/carl'
import { CarlReclamationsError, qualifyMissingReclamations } from '../../../utils/carl-reclamations'
import { migrate_datastore } from '../../../utils/migrations'
import { withTestDatastore } from '../../helpers/with-test-datastore'

const paths = withTestDatastore('carl_reclamations', { scope: 'each', init: 'none' })

const mention = {
  domaine: 'technique',
  sous_domaine: 'chauffage',
  motif: 'panne',
  integrite_physique: 'intacte',
  lieu: 'logement',
  obligation_reglementaire: 'bailleur',
  ton: 'neutre'
} satisfies Mention

const seedReclamations = async (
  rows: Array<{ id_reclamation: string; message_initial: string | null }>
) => {
  await migrate_datastore(paths.database)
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

describe('qualifyMissingReclamations (delta-only)', () => {
  it('classifies each missing reclamation once and caches results in carl_qualifications', async () => {
    await seedReclamations([
      { id_reclamation: 'a', message_initial: null },
      { id_reclamation: 'b', message_initial: '' },
      { id_reclamation: 'c', message_initial: '   ' }
    ])

    const seen: string[] = []
    const first = await qualifyMissingReclamations(async (text) => {
      seen.push(text)
      return mention
    })
    expect(first).toBe(3)
    expect(seen).toEqual(['', '', '   '])

    // Second run: all cached -> zero calls
    seen.length = 0
    const second = await qualifyMissingReclamations(async () => {
      seen.push('unexpected')
      return { ...mention, domaine: 'administratif' }
    })
    expect(second).toBe(0)
    expect(seen).toEqual([])

    const db = new Database(paths.database, { readonly: true })
    const row = db
      .query<Mention, [string]>(
        'SELECT domaine, sous_domaine, motif, integrite_physique, lieu, obligation_reglementaire, ton FROM carl_qualifications WHERE id_reclamation = ?'
      )
      .get('a')
    db.close()
    expect(row).toEqual(mention)
  })

  it('rejects a reclamations table missing message_initial', async () => {
    await migrate_datastore(paths.database)
    const db = new Database(paths.database)
    db.run('CREATE TABLE reclamations (id_reclamation TEXT PRIMARY KEY)')
    db.close()

    await expect(qualifyMissingReclamations(async () => mention)).rejects.toThrow(
      new CarlReclamationsError('La colonne message_initial est absente.')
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
      })
    ).rejects.toThrow('panne')

    const db = new Database(paths.database, { readonly: true })
    const cached = db
      .query<{ n: number }, []>('SELECT COUNT(*) AS n FROM carl_qualifications')
      .get()
    db.close()
    expect(cached?.n).toBe(100)

    const resumed: string[] = []
    const remaining = await qualifyMissingReclamations(async (text) => {
      resumed.push(text)
      return mention
    })
    expect(remaining).toBe(1)
    expect(resumed).toEqual(['message-100'])
  })
})
