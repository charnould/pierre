import { beforeEach, describe, expect, it } from 'bun:test'

import { UNIT_FACET_IDS, type UnitFacet } from '../../../../shared/units'
import { createApp } from '../../../app'
import { openDatastore } from '../../../utils/datastore-db'
import { importCoreDataSqlite } from '../../../utils/knowledge/core-import'
import { findKnowledgeSourcesByFilename } from '../../../utils/knowledge/knowledge-sources'
import { searchUnits } from '../../../utils/units'
import { BASE_CORE_CSVS, buildCoreSqliteBytes } from '../../helpers/core-sqlite'
import { withTestDatastore } from '../../helpers/with-test-datastore'
import { seedInstanceSetup } from '../../seed-setup'
import { createTestUser } from '../../test-user'

const PATRIMOINE = `id_lot,id_bail_occupant,statut_patrimonial,nature_du_lot,numero_etage,residence,adresse_voie,code_commune_insee
LOT-42,B-1,en_exploitation,logement,2,Les Tilleuls,12 rue de l’Église,21231
LOT-420,B-3,en_exploitation,logement,1,Les Tilleuls,14 rue de l’Église,21231
GAR-7,B-1,en_exploitation,garage,,Les Tilleuls,12 rue de l’Église,21231
LOT-9,,en_exploitation,logement,3,Les Érables,3 avenue Foch,21231
LOT-V,,sorti_du_patrimoine,logement,3,Vendue,5 avenue Foch,21231
0123.01.0004,B-5,en_exploitation,logement,0,Le Parc,1 allée du Parc,21231
`
const BAUX = `id_bail,id_client,id_lot_principal,ids_lots_annexes,type_titulaire,noms_titulaires,emails_titulaires,telephones_titulaires,debut_bail_le,fin_juridique_bail_le,liberation_physique_le
B-1,C-1,LOT-42,GAR-7,personne_physique,DUPONT Camille,camille.dupont@exemple.fr,+33612345678,2020-01-01,,
B-2,C-2,LOT-9,,personne_physique,MARTIN Paul,,+262692123456,2015-01-01,2020-01-31,2020-01-31
B-3,C-3,LOT-420,,personne_physique,MARTIN Camille,,,2021-01-01,,
B-4,C-4,LOT-9,,personne_physique,DURAND Zoé,,,2099-01-01,,
B-5,C-5,0123.01.0004,,personne_physique,PETIT Ana,,,2021-01-01,,
B-6,C-6,LOT-9,,personne_physique,MARTIN Ancienne,,,2020-03-01,2024-01-31,2024-01-31
B-7,C-7,LOT-420,,personne_physique,LOUIS Ada,,,2001-01-01,2002-01-31,2002-01-31
B-8,C-8,LOT-420,,personne_physique,LOUIS Bea,,,2003-01-01,2004-01-31,2004-01-31
`

function importCore(baux = BAUX) {
  return importCoreDataSqlite({
    bytes: buildCoreSqliteBytes({
      ...BASE_CORE_CSVS,
      'core.patrimoine.csv': PATRIMOINE,
      'core.baux.csv': baux
    }),
    schedulePostImport: false
  })
}

const app = createApp()

withTestDatastore('units', { scope: 'all', afterInit: () => seedInstanceSetup() })

// Avant chaque test : l’ordre est aléatoire, et « index lifecycle » supprime la table des baux.
beforeEach(async () => {
  await importCore()
})

function ids(query: string, search: readonly UnitFacet[] = UNIT_FACET_IDS, currentOnly = false) {
  return searchUnits({ query, search, display: ['identifiant'], currentOnly }).units.map(
    (unit) => unit.id_bail ?? unit.id_lot
  )
}

describe('searchUnits', () => {
  it.each([
    ['Camille Dupont', ['B-1']],
    ['dupont camille', ['B-1']],
    ['dupont cam', ['B-1']],
    ['LOT-42', ['B-1']],
    ['lot-4', ['B-3', 'B-1', 'B-8', 'B-7']],
    ['GAR-7', ['B-1']],
    ['06 12 3', ['B-1']],
    ['06.12.34.56.78', ['B-1']],
    ['+33 6 12 34', ['B-1']],
    ['0033612345678', ['B-1']],
    ['0692 12 34 56', ['B-2']],
    ['+262692123456', ['B-2']],
    ['dupont 0612345678', ['B-1']],
    ['camille.dupont@exemple.fr', ['B-1']],
    ['B-5', ['B-5']],
    ['0123.01.0004', ['B-5']],
    ['0123.01.00', ['B-5']],
    ['rue eglise 14 martin', ['B-3']],
    ['foch', ['B-4', 'LOT-9', 'B-6', 'B-2']],
    ['vendue', []],
    ['dupontel', []],
    ['   ', []],
    ['—', []]
  ])('%s → %p', (query, expected) => {
    expect(ids(query)).toEqual(expected)
  })

  // Le Desktop s’y fie pour ne plus interroger le serveur pendant qu’on écrit une question.
  it('stays empty when a text without digits grows, but not a phone number', () => {
    function total(query: string) {
      return searchUnits({ query, search: UNIT_FACET_IDS, display: ['nom'], currentOnly: false })
        .total
    }
    for (const text of [
      'comment contester une facture ?',
      'dupont, que doit-il ?',
      'l’église œ—x'
    ]) {
      const totals = Array.from(text, (_, i) => total(text.slice(0, i + 1).trim() || 'a'))
      const firstEmpty = totals.indexOf(0)
      expect(firstEmpty).toBeGreaterThan(-1)
      expect(totals.slice(firstEmpty).every((n) => n === 0)).toBe(true)
    }
    expect(ids('0033')).toEqual([])
    expect(ids('003361')).toEqual(['B-1'])
  })

  it('qualifies each row and keeps one row per lot with currentOnly', () => {
    const all = searchUnits({
      query: 'foch',
      search: ['adresse'],
      display: ['nom'],
      currentOnly: false
    })
    expect(all.units).toEqual([
      { id_lot: 'LOT-9', noms_titulaires: 'DURAND Zoé', occupation: 'futur-client' },
      { id_lot: 'LOT-9', noms_titulaires: null, occupation: 'vacant' },
      { id_lot: 'LOT-9', noms_titulaires: 'MARTIN Ancienne', occupation: 'ex-client' },
      { id_lot: 'LOT-9', noms_titulaires: 'MARTIN Paul', occupation: 'ex-client' }
    ])
    expect(ids('foch', ['adresse'], true)).toEqual(['LOT-9'])
    expect(ids('martin paul', ['nom'], true)).toEqual([])
  })

  it('searches and returns only the requested facets', () => {
    expect(ids('0612345678', ['nom', 'adresse'])).toEqual([])
    const { units } = searchUnits({
      query: 'dupont',
      search: ['nom'],
      display: ['courriel'],
      currentOnly: true
    })
    expect(units).toEqual([{ id_lot: 'LOT-42', emails_titulaires: 'camille.dupont@exemple.fr' }])
  })

  it('returns only the total beyond the limit', () => {
    const { units, total } = searchUnits({
      query: 'dijon',
      search: ['adresse'],
      display: ['nom'],
      currentOnly: false
    })
    expect(units).toEqual([])
    expect(total).toBeGreaterThan(8)
  })
})

describe('POST /units', () => {
  async function cookieFor(email: string, moduleIds: string[]) {
    await createTestUser({ email, name: 'Test', isAdministrator: false, moduleIds } as never)
    const res = await app.request('/auth/sign-in/email', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email, password: 'test-password-123' })
    })
    return (res.headers.get('set-cookie') ?? '').split(';')[0] ?? ''
  }
  function post(body: unknown, cookie = '') {
    return app.request('/units', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: cookie },
      body: JSON.stringify(body)
    })
  }

  it('requires a session and a lease module, and validates the body', async () => {
    expect((await post({ query: 'dupont' })).status).toBe(401)
    expect((await post({ query: 'dupont' }, await cookieFor('b@x.fr', ['bulk']))).status).toBe(403)
    const cookie = await cookieFor('a@x.fr', ['about'])
    expect((await post({ query: 'x'.repeat(501) }, cookie)).status).toBe(400)
    expect((await post({ query: 'a', search: ['nom'] }, cookie)).status).toBe(400)
    const res = await post({ query: 'dupont cam' }, cookie)
    expect(res.status).toBe(200)
    expect(await res.json()).toMatchObject({
      data: [{ id_lot: 'LOT-42', id_bail: 'B-1', occupation: 'client' }],
      meta: { total: 1 }
    })
  })
})

describe('index lifecycle', () => {
  it('ignores unrelated writes, follows imports and source removal', async () => {
    const [first] = searchUnits({
      query: 'dupont',
      search: ['nom'],
      display: ['nom'],
      currentOnly: false
    }).units
    expect(first?.noms_titulaires).toBe('DUPONT Camille')
    {
      using db = openDatastore()
      db.run(`UPDATE baux SET noms_titulaires = 'DIRECT Write' WHERE id_bail = 'B-1'`)
    }
    expect(ids('dupont')).toEqual(['B-1'])
    await importCore(BAUX.replace('DUPONT Camille', 'NOUVEAU Nom'))
    expect(ids('dupont', ['nom'])).toEqual([])
    expect(ids('nouveau')).toEqual(['B-1'])
    {
      using db = openDatastore()
      for (const source of findKnowledgeSourcesByFilename('core.baux.csv'))
        db.run('DELETE FROM knowledge_records WHERE id = ?', [source.id])
      db.run('DROP TABLE baux')
    }
    expect(ids('nouveau')).toEqual([])
  })
})
