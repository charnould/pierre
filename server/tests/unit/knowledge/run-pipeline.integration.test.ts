import { Database } from 'bun:sqlite'
import { describe, expect, it } from 'bun:test'
import { mkdir, readdir } from 'node:fs/promises'

import * as XLSX from 'xlsx'

import type { BusinessModuleId } from '../../../../shared/modules'
import { FIELDS } from '../../../utils/carl'
import { CORE_DATA_CONTRACT } from '../../../utils/datastore-tables'
import { create_intake, publish_intake } from '../../../utils/intakes/store'
import { importKnowledgeFiles } from '../../../utils/knowledge/import-files'
import { updateKnowledgeSourceMetadata } from '../../../utils/knowledge/knowledge-sources'
import { runKnowledgePipeline } from '../../../utils/knowledge/run-pipeline'
import { datastorePaths } from '../../../utils/paths'
import { withTestDatastore } from '../../helpers/with-test-datastore'
import { seedInstanceSetup } from '../../seed-setup'

const TEST_PROFILE = 'default'
const PROFILES = new Set(['default', 'repayment', 'about', 'report', 'replies'])

const knowledgeDatabase = () => `${datastorePaths().knowledge}/${TEST_PROFILE}/db.sqlite`

const upload = async (
  filename: string,
  body: string,
  entry: {
    profileIds?: string[]
    moduleIds?: BusinessModuleId[]
    title?: string
  } = {}
) => {
  const imported = await importKnowledgeFiles([new File([body], filename)], 'ui')
  const source = imported.sources[0]!.source
  if (!entry.profileIds && !entry.moduleIds && !entry.title) return source
  return updateKnowledgeSourceMetadata(
    source.id,
    {
      title: entry.title ?? source.title,
      profileIds: entry.profileIds ?? source.profileIds,
      moduleIds: entry.moduleIds ?? source.moduleIds
    },
    PROFILES
  )!
}

const paths = withTestDatastore('pipeline', {
  scope: 'each',
  init: 'migrate',
  afterInit: async (p) => {
    await mkdir(p.knowledge, { recursive: true })
    await seedInstanceSetup()
  }
})

describe('knowledge pipeline', () => {
  it('indexes an assigned Markdown source and keeps only db.sqlite in the profile directory', async () => {
    await mkdir(`${datastorePaths().knowledge}/${TEST_PROFILE}`, { recursive: true })
    await Bun.write(`${datastorePaths().knowledge}/${TEST_PROFILE}/stale.txt`, 'old')
    await upload('Guide.md', '# Guide test\n\nContenu propriétaire.', {
      title: 'Guide test',
      profileIds: [TEST_PROFILE]
    })

    await runKnowledgePipeline(Bun.randomUUIDv7())

    const db = new Database(knowledgeDatabase(), { readonly: true })
    const row = db
      .query<{ content: string }, [string]>(
        'SELECT content FROM documents WHERE content LIKE ? LIMIT 1'
      )
      .get('%Contenu propriétaire%')
    db.close()
    expect(row?.content).toContain('Contenu propriétaire')
    expect(await readdir(`${datastorePaths().knowledge}/${TEST_PROFILE}`)).toEqual(['db.sqlite'])
  }, 20_000)

  it('publishes Core CSV PII only to the datastore', async () => {
    const contract = CORE_DATA_CONTRACT.find(({ table }) => table === 'baux')!
    await upload(
      contract.filename,
      'id_locataire;id_lot;email_locataire;telephone_locataire;numero_allocataire_caf\n' +
        'LOC-1;LOT-1;locataire@example.org;06 11 56 39 59;0012345',
      { profileIds: [TEST_PROFILE] }
    )

    await runKnowledgePipeline(Bun.randomUUIDv7())

    const datastore = new Database(paths.database, { readonly: true })
    expect(
      datastore
        .query<{ email_locataire: string; telephone_locataire: string }, []>(
          'SELECT email_locataire, telephone_locataire FROM baux'
        )
        .get()
    ).toEqual({
      email_locataire: 'locataire@example.org',
      telephone_locataire: '+33611563959'
    })
    expect(
      datastore
        .query<{ value: string; status: string }, [string]>(
          'SELECT value, status FROM contacts WHERE value = ?'
        )
        .get('+33611563959')
    ).toEqual({ value: '+33611563959', status: 'rcs_compatible' })
    datastore.close()
    const knowledge = new Database(knowledgeDatabase(), { readonly: true })
    const columns = knowledge
      .query<{ name: string }, []>('PRAGMA table_info("baux")')
      .all()
      .map(({ name }) => name)
    knowledge.close()
    expect(columns).not.toContain('email_locataire')
    expect(columns).not.toContain('telephone_locataire')
    expect(columns).not.toContain('numero_allocataire_caf')
  }, 20_000)

  it('publishes an unassigned Core CSV to the datastore only', async () => {
    const contract = CORE_DATA_CONTRACT.find(({ table }) => table === 'travaux')!
    await upload(contract.filename, 'id_travaux;contexte\nTRV-1;toiture')

    const result = await runKnowledgePipeline(Bun.randomUUIDv7())

    expect(result.coreFingerprint).toBeString()
    const datastore = new Database(paths.database, { readonly: true })
    expect(
      datastore
        .query<{ id_travaux: string; contexte: string }, []>(
          'SELECT id_travaux, contexte FROM travaux'
        )
        .get()
    ).toEqual({ id_travaux: 'TRV-1', contexte: 'toiture' })
    datastore.close()
    const knowledge = new Database(knowledgeDatabase(), { readonly: true })
    const tables = knowledge
      .query<{ name: string }, []>(
        "SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'travaux'"
      )
      .all()
    knowledge.close()
    expect(tables).toHaveLength(0)
  }, 20_000)

  it('publishes Core CSV assigned only to a module without skills', async () => {
    const contract = CORE_DATA_CONTRACT.find(({ table }) => table === 'comptes')!
    await upload(contract.filename, 'id_locataire;id_client;montant_en_euros\nLOC-1;CLI-1;120', {
      moduleIds: ['repayment']
    })

    await runKnowledgePipeline(Bun.randomUUIDv7())

    const datastore = new Database(paths.database, { readonly: true })
    expect(
      datastore
        .query<{ montant_en_euros: number }, []>('SELECT montant_en_euros FROM comptes')
        .get()
    ).toEqual({ montant_en_euros: 120 })
    datastore.close()
    const knowledge = new Database(knowledgeDatabase(), { readonly: true })
    const tables = knowledge
      .query<{ name: string }, []>(
        "SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'comptes'"
      )
      .all()
    knowledge.close()
    expect(tables).toHaveLength(0)
  }, 20_000)

  it('does not index an unassigned source', async () => {
    await upload('Private.md', '# Non affecté')
    await runKnowledgePipeline(Bun.randomUUIDv7())

    const db = new Database(knowledgeDatabase(), { readonly: true })
    const matches = db
      .query<{ n: number }, []>("SELECT COUNT(*) AS n FROM documents WHERE filename = 'private'")
      .get()?.n
    db.close()
    expect(matches).toBe(0)
  }, 20_000)

  it('rejects assignments to profiles that no longer exist', async () => {
    const source = await upload('Retired.md', '# Retiré')
    expect(() =>
      updateKnowledgeSourceMetadata(
        source.id,
        {
          title: source.title,
          profileIds: ['retired-profile'],
          moduleIds: source.moduleIds
        },
        PROFILES
      )
    ).toThrow('Unknown knowledge profile: retired-profile')
  })

  it('drops a Core table that the catalog does not own', async () => {
    const db = new Database(datastorePaths().database)
    db.run('CREATE TABLE reclamations (id_reclamation TEXT PRIMARY KEY)')
    db.run("INSERT INTO reclamations VALUES ('REQ-EXISTING-DATA')")
    db.close()

    await runKnowledgePipeline(Bun.randomUUIDv7())

    const updated = new Database(datastorePaths().database, { readonly: true })
    const tables = updated
      .query<{ name: string }, []>(
        "SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'reclamations'"
      )
      .all()
    updated.close()
    expect(tables).toHaveLength(0)
  }, 20_000)

  it('keeps the live database when canonical content disappears', async () => {
    const source = await upload('Guide.md', '# Version valide', { profileIds: [TEST_PROFILE] })
    await runKnowledgePipeline(Bun.randomUUIDv7())
    const db = new Database(paths.database)
    db.run(
      `UPDATE knowledge_records
       SET content = NULL, document = json_set(document, '$.content_hash', ?)
       WHERE id = ?`,
      ['b'.repeat(64), source.id]
    )
    db.close()

    await expect(runKnowledgePipeline(Bun.randomUUIDv7())).rejects.toThrow('Contenu introuvable')

    const knowledge = new Database(knowledgeDatabase(), { readonly: true })
    const row = knowledge
      .query<{ content: string }, [string]>(
        'SELECT content FROM documents WHERE content LIKE ? LIMIT 1'
      )
      .get('%Version valide%')
    knowledge.close()
    expect(row?.content).toContain('Version valide')
  }, 20_000)

  it('publishes cached CARL columns for an unassigned reclamations file', async () => {
    const db = new Database(paths.database)
    db.run(
      `INSERT INTO carl_qualifications (
         id_reclamation, domaine, sous_domaine, motif, integrite_physique, lieu,
         obligation_reglementaire, ton
       ) VALUES ('req-1', 'cache-preuve', 'sous', 'motif', 'intacte', 'logement', 'bailleur', 'neutre')`
    )
    db.close()
    await upload('core.reclamations.csv', 'id_reclamation;message;domaine\nreq-1;fuite;source')

    await runKnowledgePipeline(Bun.randomUUIDv7())

    const datastore = new Database(paths.database, { readonly: true })
    const columns = datastore
      .query<{ name: string }, []>('PRAGMA table_info("reclamations")')
      .all()
      .map(({ name }) => name)
    const row = datastore.query<{ domaine: string }, []>('SELECT domaine FROM reclamations').get()
    const activities = datastore
      .query<{ n: number }, []>(
        "SELECT COUNT(*) AS n FROM activites WHERE type = 'ticket.field_changed'"
      )
      .get()?.n
    datastore.close()
    expect(columns).toEqual(['id_reclamation', 'message', ...FIELDS])
    expect(row).toEqual({ domaine: 'cache-preuve' })
    expect(activities).toBe(0)
    const knowledge = new Database(knowledgeDatabase(), { readonly: true })
    const tables = knowledge
      .query<{ n: number }, []>(
        "SELECT COUNT(*) AS n FROM sqlite_master WHERE type = 'table' AND name = 'reclamations'"
      )
      .get()?.n
    knowledge.close()
    expect(tables).toBe(0)
  }, 20_000)

  it('publishes the same CARL columns to an assigned knowledge profile', async () => {
    const db = new Database(paths.database)
    db.run(
      `INSERT INTO carl_qualifications (
         id_reclamation, domaine, sous_domaine, motif, integrite_physique, lieu,
         obligation_reglementaire, ton
       ) VALUES ('req-1', 'cache-preuve', 'sous', 'motif', 'intacte', 'logement', 'bailleur', 'neutre')`
    )
    db.close()
    await upload('core.reclamations.csv', 'id_reclamation;message;domaine\nreq-1;fuite;source', {
      profileIds: [TEST_PROFILE]
    })

    await runKnowledgePipeline(Bun.randomUUIDv7())

    const knowledge = new Database(knowledgeDatabase(), { readonly: true })
    const columns = knowledge
      .query<{ name: string }, []>('PRAGMA table_info("reclamations")')
      .all()
      .map(({ name }) => name)
    const row = knowledge.query<{ domaine: string }, []>('SELECT domaine FROM reclamations').get()
    knowledge.close()
    expect(columns).toEqual(['id_reclamation', 'message', ...FIELDS])
    expect(row).toEqual({ domaine: 'cache-preuve' })
  }, 20_000)

  it('creates CARL columns for a header-only reclamations file', async () => {
    await upload('core.reclamations.csv', 'id_reclamation;message\n')

    await runKnowledgePipeline(Bun.randomUUIDv7())

    const datastore = new Database(paths.database, { readonly: true })
    const columns = datastore
      .query<{ name: string }, []>('PRAGMA table_info("reclamations")')
      .all()
      .map(({ name }) => name)
    const count = datastore.query<{ n: number }, []>('SELECT COUNT(*) AS n FROM reclamations').get()
    datastore.close()
    expect(columns).toEqual(['id_reclamation', 'message', ...FIELDS])
    expect(count?.n).toBe(0)
  }, 20_000)

  it('does not publish reclamations when the message column is missing', async () => {
    const db = new Database(paths.database)
    db.run('CREATE TABLE reclamations (id_reclamation TEXT PRIMARY KEY)')
    db.run("INSERT INTO reclamations VALUES ('REQ-EXISTING')")
    db.close()
    await upload('core.reclamations.csv', 'id_reclamation;canal\nreq-1;appel')

    await expect(runKnowledgePipeline(Bun.randomUUIDv7())).rejects.toThrow(
      'La colonne message est absente.'
    )

    const datastore = new Database(paths.database, { readonly: true })
    const row = datastore
      .query<{ id_reclamation: string }, []>('SELECT id_reclamation FROM reclamations')
      .get()
    const cached = datastore
      .query<{ n: number }, []>('SELECT COUNT(*) AS n FROM carl_qualifications')
      .get()?.n
    datastore.close()
    expect(row).toEqual({ id_reclamation: 'REQ-EXISTING' })
    expect(cached).toBe(0)
  }, 20_000)

  it('publishes selected multi-sheet xlsx tables with custom headers and merges into the profile database', async () => {
    const patrimoine = XLSX.utils.aoa_to_sheet([
      ['Extraction patrimoine', null, null],
      ['Catégorie', 'Résidence', null],
      ['Collectif', 'Les Lilas', null],
      [null, 'Les Acacias', null]
    ])
    patrimoine['!merges'] = [
      { s: { r: 0, c: 0 }, e: { r: 0, c: 2 } },
      { s: { r: 1, c: 1 }, e: { r: 1, c: 2 } },
      { s: { r: 2, c: 0 }, e: { r: 3, c: 0 } },
      { s: { r: 2, c: 1 }, e: { r: 2, c: 2 } },
      { s: { r: 3, c: 1 }, e: { r: 3, c: 2 } }
    ]
    const contacts = XLSX.utils.aoa_to_sheet([
      ['Nom', 'Agence'],
      ['Alice', 'Nord']
    ])
    const book = XLSX.utils.book_new()
    XLSX.utils.book_append_sheet(book, patrimoine, 'Patrimoine')
    XLSX.utils.book_append_sheet(book, contacts, 'Contacts')
    const bytes = new Uint8Array(XLSX.write(book, { type: 'array', bookType: 'xlsx' }) as number[])

    const first = await importKnowledgeFiles([new File([bytes], 'Carnet.xlsx')], 'ui', {
      sheetName: 'Patrimoine',
      headerRow: 2,
      title: 'Inventaire'
    })
    const second = await importKnowledgeFiles([new File([bytes], 'Carnet.xlsx')], 'ui', {
      sheetName: 'Contacts',
      headerRow: 1,
      title: 'Contacts agences'
    })
    for (const source of [first.sources[0]!.source, second.sources[0]!.source]) {
      updateKnowledgeSourceMetadata(
        source.id,
        { title: source.title, profileIds: [TEST_PROFILE], moduleIds: [] },
        PROFILES
      )
    }

    await runKnowledgePipeline(Bun.randomUUIDv7())

    const db = new Database(knowledgeDatabase(), { readonly: true })
    expect(
      db.query<{ categorie: string; residence: string }, []>('SELECT * FROM inventaire').all()
    ).toEqual([
      { categorie: 'collectif', residence: 'les lilas' },
      { categorie: 'collectif', residence: 'les acacias' }
    ])
    expect(
      db.query<{ nom: string; agence: string }, []>('SELECT * FROM contacts_agences').all()
    ).toEqual([{ nom: 'alice', agence: 'nord' }])
    db.close()
  }, 20_000)

  it('does not rebuild an unchanged profile', async () => {
    await upload('Guide.md', '# Stable', { profileIds: [TEST_PROFILE] })
    await runKnowledgePipeline(Bun.randomUUIDv7())
    const first = await Bun.file(knowledgeDatabase()).arrayBuffer()
    await runKnowledgePipeline(Bun.randomUUIDv7())
    const second = await Bun.file(knowledgeDatabase()).arrayBuffer()
    expect(new Uint8Array(second)).toEqual(new Uint8Array(first))
  }, 20_000)

  it('only attaches intake descriptions to profiles where that intake is assigned', async () => {
    await upload('interventions.csv', 'code;libelle\nA1;Ascenseur\n', {
      profileIds: [TEST_PROFILE],
      title: 'interventions'
    })
    const draft = create_intake('alice@example.org', {
      name: 'Collecte interventions',
      description: 'Description privée de la collecte',
      tableName: 'interventions',
      publishToKnowledge: true,
      config: {
        form: {
          title: 'Collecte interventions',
          fields: [{ type: 'short_text', label: 'Objet', required: true }]
        },
        access: { passwords: [] },
        notifications: { frequency: 'none' }
      }
    })
    publish_intake(draft.id, { email: 'alice@example.org', isAdministrator: true })

    await runKnowledgePipeline(Bun.randomUUIDv7())

    using db = new Database(knowledgeDatabase(), { readonly: true })
    const readme = db.query<{ content: string }, []>('SELECT content FROM _readme').get()
    expect(readme?.content).not.toContain('Description privée de la collecte')
  }, 20_000)
})
