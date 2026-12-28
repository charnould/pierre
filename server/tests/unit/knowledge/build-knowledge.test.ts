import { Database } from 'bun:sqlite'
import { describe, expect, it } from 'bun:test'
import { mkdirSync } from 'node:fs'
import { rm } from 'node:fs/promises'
import { basename, join } from 'node:path'

import { HIERARCHY_CONVENTION } from '../../../../shared/hierarchy'
import { normalizeKnowledgeName } from '../../../../shared/knowledge'
import { importCoreDataSnapshot } from '../../../utils/knowledge/core-import'
import { buildProfileDatabase, documentParts } from '../../../utils/knowledge/project-profile'
import { importRows } from '../../../utils/knowledge/sqlite-table-import'
import { migrateDatastore } from '../../../utils/migrations'
import { withTestDatastore } from '../../helpers/with-test-datastore'

const CONFIG_ID = 'cfg'
const paths = withTestDatastore('knowledge', {
  scope: 'each',
  init: 'none',
  afterInit: (p) => {
    mkdirSync(join(p.knowledge, CONFIG_ID), { recursive: true })
  }
})
const KNOWLEDGE_ROOT = paths.knowledge
const SOURCE_DIR = `${KNOWLEDGE_ROOT}/${CONFIG_ID}`
const DB_PATH = `${SOURCE_DIR}/db.sqlite`

function enc(text: string) {
  return new TextEncoder().encode(text)
}

function writeJson(filename: string, rows: object[]) {
  const columns = [...new Set(rows.flatMap((row) => Object.keys(row)))]
  return Bun.write(`${SOURCE_DIR}/${filename}`, JSON.stringify({ columns, rows }))
}

function parseReadme(content: string) {
  return JSON.parse(content.replace(/^```json\n/, '').replace(/\n```$/, ''))
}

async function writeMd(relPath: string, content: string) {
  const fullPath = `${SOURCE_DIR}/${relPath}`
  const dir = fullPath.split('/').slice(0, -1).join('/')
  mkdirSync(dir, { recursive: true })
  await Bun.write(fullPath, content)
}

function openDb() {
  return new Database(DB_PATH)
}

async function buildProfileFromDir() {
  mkdirSync(paths.root, { recursive: true })
  await migrateDatastore(paths.database)
  await rm(DB_PATH, { force: true })
  const db = new Database(paths.database)
  const sqlTables: Array<{ source: string; target: string }> = []
  for await (const path of new Bun.Glob('**/*.json').scan({
    cwd: SOURCE_DIR,
    onlyFiles: true
  })) {
    const payload = JSON.parse(await Bun.file(join(SOURCE_DIR, path)).text()) as {
      columns?: unknown
      rows?: unknown
    }
    if (!Array.isArray(payload.columns) || !Array.isArray(payload.rows)) continue
    const target = normalizeKnowledgeName(basename(path, '.json'))
    const source = `stage_${target}`
    await importRows(db, source, payload.rows, {
      columns: payload.columns.filter((column): column is string => typeof column === 'string')
    })
    sqlTables.push({ source, target })
  }
  db.close()

  const documents = []
  for await (const path of new Bun.Glob('**/*.md').scan({
    cwd: SOURCE_DIR,
    onlyFiles: true
  })) {
    documents.push({
      filename: normalizeKnowledgeName(basename(path, '.md')),
      ...documentParts(await Bun.file(join(SOURCE_DIR, path)).text())
    })
  }
  mkdirSync(SOURCE_DIR, { recursive: true })
  buildProfileDatabase({
    path: DB_PATH,
    datastorePath: paths.database,
    sqlTables,
    documents,
    fingerprint: 'test'
  })
}

async function seedCoreSnapshot(extra: Record<string, string> = {}, stamp = '2026-12-02T06:00:00') {
  await migrateDatastore(paths.database)
  const files: Record<string, string> = {
    'core.patrimoine.csv':
      'id_lot,id_bail_occupant,statut_patrimonial,nature_du_lot,adresse_voie,code_commune_insee,loyer_mensuel_hors_charges_en_euros\n' +
      'LOT-1,BAIL-1,en_exploitation,logement,1 rue Test,21231,450\n',
    'core.baux.csv':
      'id_bail,id_client,id_lot_principal,type_titulaire,noms_titulaires,emails_titulaires,telephones_titulaires,debut_bail_le\n' +
      'BAIL-1,CLI-1,LOT-1,personne_physique,Alice Martin,titulaire@example.org,+33611563959,2020-01-01\n',
    'core.communes.csv':
      'code_commune_insee,nom_commune,code_departement,nom_departement,nom_region\n' +
      '21231,Dijon,21,Côte-d’Or,Bourgogne-Franche-Comté\n',
    ...extra
  }
  const extractions = Object.fromEntries(Object.keys(files).map((name) => [name, stamp]))
  const meta = JSON.stringify({
    version_standard: '1.0',
    fuseau_horaire_iana: 'Europe/Paris',
    extractions
  })
  await importCoreDataSnapshot({
    delivered: Object.entries(files).map(([name, text]) => ({
      name,
      bytes: enc(text)
    })),
    expectedCoreFilenames: new Set(Object.keys(files)),
    manifestBytes: enc(meta),
    validProfileIds: new Set(['default']),
    autoBuild: false
  })
}

describe('profile database projection & _readme', () => {
  it('creates SQLite tables with exact types (INTEGER, REAL, TEXT) and sanitized names', async () => {
    await writeJson('stats.json', [
      {
        'Nom complet': 'Paris',
        population: 2161000,
        score: 9.5,
        __empty1: 'ignored'
      },
      {
        'Nom complet': 'Lyon',
        population: 515695,
        score: 8.1,
        __empty1: 'ignored'
      }
    ])

    await buildProfileFromDir()

    const db = openDb()
    const colInfo = db.query<{ name: string; type: string }, []>('PRAGMA table_info("stats")').all()
    const rows = db.query<Record<string, unknown>, []>('SELECT * FROM stats').all()
    db.close()

    const typeOf = Object.fromEntries(colInfo.map((r) => [r.name, r.type]))
    expect(typeOf).toEqual({
      nom_complet: 'TEXT',
      population: 'INTEGER',
      score: 'REAL'
    })
    expect(rows[0]).toEqual({
      nom_complet: 'Paris',
      population: 2161000,
      score: 9.5
    })
  })

  it('projects Core Data directly from datastore.sqlite via ATTACH: strips PII, includes communes with patrimoine, keeps operational indexes out of cold DB', async () => {
    await seedCoreSnapshot({
      'core.ecritures_locataires.csv':
        'id_ecriture,id_bail,exigible_le,categorie_ecriture,variation_dette_ttc_en_euros\n' +
        'EC-1,BAIL-1,2026-11-01,loyer_principal,120.5\n'
    })

    buildProfileDatabase({
      path: DB_PATH,
      datastorePath: paths.database,
      sqlTables: [
        { source: 'patrimoine', target: 'patrimoine' },
        { source: 'baux', target: 'baux' },
        { source: 'ecritures_locataires', target: 'ecritures_locataires' }
      ],
      documents: [],
      fingerprint: 'core-profile'
    })

    const datastoreDb = new Database(paths.database, { readonly: true })
    expect(
      datastoreDb
        .query<{ emails_titulaires: string }, []>('SELECT emails_titulaires FROM baux')
        .get()
    ).toEqual({ emails_titulaires: 'titulaire@example.org' })
    expect(
      datastoreDb
        .query<{ status: string }, []>(
          "SELECT status FROM contacts WHERE address = 'titulaire@example.org'"
        )
        .get()
    ).toEqual({ status: 'ok' })
    expect(
      datastoreDb
        .query<{ id_bail: string; balance_cents: number }, []>(
          'SELECT id_bail, balance_cents FROM lease_balances'
        )
        .get()
    ).toEqual({ id_bail: 'BAIL-1', balance_cents: 12050 })
    const dupSourceTables = datastoreDb
      .query<{ name: string }, []>(
        "SELECT name FROM sqlite_master WHERE type = 'table' AND name LIKE 'knowledge_source_%'"
      )
      .all()
    expect(dupSourceTables).toEqual([])
    datastoreDb.close()

    using knowledgeDb = openDb()
    const bauxCols = knowledgeDb
      .query<{ name: string }, []>('PRAGMA table_info("baux")')
      .all()
      .map((c) => c.name)
    expect(bauxCols).not.toContain('emails_titulaires')
    expect(bauxCols).not.toContain('telephones_titulaires')
    expect(bauxCols).not.toContain('noms_titulaires')

    const joined = knowledgeDb
      .query<{ nom_commune: string }, []>(
        `SELECT c.nom_commune FROM patrimoine p
         JOIN communes c ON c.code_commune_insee = p.code_commune_insee`
      )
      .get()
    expect(joined).toEqual({ nom_commune: 'Dijon' })

    const ecriture = knowledgeDb
      .query<{ variation_dette_ttc_en_euros: number }, []>(
        'SELECT variation_dette_ttc_en_euros FROM ecritures_locataires'
      )
      .get()
    expect(ecriture).toEqual({ variation_dette_ttc_en_euros: 120.5 })

    const indexes = knowledgeDb
      .query<{ name: string }, []>(
        "SELECT name FROM sqlite_master WHERE type = 'index' AND sql IS NOT NULL ORDER BY name"
      )
      .all()
      .map((r) => r.name)
    expect(indexes).toEqual(['idx_communes_code_commune_insee'])
  })

  it('rolls back Core Data import atomically on duplicate primary key', async () => {
    await seedCoreSnapshot({
      'core.reclamations.csv':
        'id_reclamation,date_heure_creation,message_initial\nREQ-LIVE,2026-12-01T08:00:00,OK\n'
    })

    await expect(
      seedCoreSnapshot(
        {
          'core.reclamations.csv':
            'id_reclamation,date_heure_creation,message_initial\n' +
            'REQ-DUP,2026-12-01T08:00:00,A\n' +
            'REQ-DUP,2026-12-01T09:00:00,B\n'
        },
        '2026-12-03T06:00:00'
      )
    ).rejects.toThrow(/UNIQUE/)

    using db = new Database(paths.database, { readonly: true })
    expect(
      db.query<{ id_reclamation: string }, []>('SELECT id_reclamation FROM reclamations').all()
    ).toEqual([{ id_reclamation: 'REQ-LIVE' }])
  })

  it('generates _readme with hierarchy conventions, discrete/numeric/date stats, and FTS5 documents', async () => {
    await writeJson('reclamations_custom.json', [
      {
        qualification_hierarchie: 'technique > plomberie > fuite_de_lavabo',
        status: 'actif'
      },
      { qualification_hierarchie: 'technique > plomberie', status: 'inactif' }
    ])
    await writeJson(
      'measures.json',
      Array.from({ length: 25 }, (_, i) => ({
        score: i + 1,
        date_signature: new Date(Date.UTC(2020, 0, i + 1)).toISOString().slice(0, 10)
      }))
    )
    await writeMd('guide.md', '---\nurl: https://example.com/guide.pdf\n---\n\n# Guide\nContenu.')

    await buildProfileFromDir()

    using db = openDb()
    const row = db.query<{ content: string }, []>('SELECT content FROM _readme').get()
    const schema = parseReadme(row!.content)
    expect(schema.conventions.hierarchy).toEqual(HIERARCHY_CONVENTION)

    const measures = schema.tables.find((t: { name: string }) => t.name === 'measures')
    expect(measures.columns.find((c: { name: string }) => c.name === 'score')).toMatchObject({
      nature: 'continuous_numeric',
      min: 1,
      max: 25
    })
    expect(
      measures.columns.find((c: { name: string }) => c.name === 'date_signature')
    ).toMatchObject({
      nature: 'date',
      min: '2020-01-01',
      max: '2020-01-25'
    })

    const docs = schema.tables.find((t: { name: string }) => t.name === 'documents')
    expect(docs).toMatchObject({ engine: 'fts5', rows: 1 })
    const docRow = db
      .query<{ url: string; content: string }, []>(
        "SELECT url, content FROM documents WHERE filename = 'guide'"
      )
      .get()
    expect(docRow?.url).toBe('https://example.com/guide.pdf')
    expect(docRow?.content).not.toContain('---')
  })
})
