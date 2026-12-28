import { Database } from 'bun:sqlite'
import { describe, expect, it } from 'bun:test'
import { mkdir, readdir } from 'node:fs/promises'

import * as XLSX from 'xlsx'

import { FIELDS } from '../../../utils/carl'
import { createIntake, publishIntake } from '../../../utils/intakes/store'
import { importKnowledgeFiles } from '../../../utils/knowledge/import-files'
import {
  getKnowledgeCatalogSnapshot,
  setKnowledgeProfileSources,
  updateKnowledgeSourceMetadata
} from '../../../utils/knowledge/knowledge-sources'
import { runKnowledgePipeline } from '../../../utils/knowledge/run-pipeline'
import { FIELDS as MARIO_FIELDS } from '../../../utils/mario'
import { datastorePaths } from '../../../utils/paths'
import { installedModelVersion } from '../../../utils/qualify-model'
import { withTestDatastore } from '../../helpers/with-test-datastore'
import { seedInstanceSetup } from '../../seed-setup'

const TEST_PROFILE = 'default'
const PROFILES = new Set(['default', 'repayment', 'about', 'report', 'replies'])

function knowledgeDatabase() {
  return `${datastorePaths().knowledge}/${TEST_PROFILE}/db.sqlite`
}

const BASE_CORE_FILES: Record<string, string> = {
  'core.patrimoine.csv':
    'id_lot,id_bail_occupant,statut_patrimonial,nature_du_lot,code_commune_insee\n' +
    'LOT-1,BAIL-1,en_exploitation,logement,21231\n',
  'core.baux.csv':
    'id_bail,id_client,id_lot_principal,type_titulaire,debut_bail_le\n' +
    'BAIL-1,CLI-1,LOT-1,personne_physique,2020-01-01\n',
  'core.communes.csv':
    'code_commune_insee,nom_commune,code_departement,nom_departement,nom_region\n' +
    '21231,Dijon,21,Côte-d’Or,Bourgogne-Franche-Comté\n'
}

async function uploadCoreZip(
  overrides: Record<string, string>,
  assignments: Record<string, string[]> = {},
  stamp = '2026-12-02T06:00:00'
) {
  const files = { ...BASE_CORE_FILES, ...overrides }
  const meta = JSON.stringify({
    version_standard: '1.0',
    fuseau_horaire_iana: 'Europe/Paris',
    extractions: Object.fromEntries(Object.keys(files).map((name) => [name, stamp]))
  })
  const bytes = await new Bun.Archive(
    {
      'core.meta.json': meta,
      ...files
    },
    { format: 'zip' }
  ).bytes()
  const file = new File([bytes], 'core-data-hlm.zip')
  const imported = await importKnowledgeFiles([file])
  for (const { source } of imported.sources) {
    const profileIds = assignments[source.title]
    if (profileIds) {
      for (const profileId of profileIds) {
        const current = getKnowledgeCatalogSnapshot()
          .sources.filter((item) => item.profileIds.includes(profileId))
          .map((item) => item.id)
        setKnowledgeProfileSources(profileId, [...new Set([...current, source.id])], PROFILES)
      }
    }
  }
  return imported.sources
}

async function uploadAnnex(
  filename: string,
  body: string,
  entry: { profileIds?: string[]; title?: string } = {}
) {
  const imported = await importKnowledgeFiles([new File([body], filename)])
  let source = imported.sources[0]!.source
  if (entry.title && entry.title !== source.title) {
    source = updateKnowledgeSourceMetadata(source.id, { title: entry.title }, PROFILES)!
  }
  if (entry.profileIds) {
    for (const profileId of entry.profileIds) {
      const current = getKnowledgeCatalogSnapshot()
        .sources.filter((item) => item.profileIds.includes(profileId))
        .map((item) => item.id)
      setKnowledgeProfileSources(profileId, [...new Set([...current, source.id])], PROFILES)
    }
  }
  return source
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
    await mkdir(`${datastorePaths().knowledge}/${TEST_PROFILE}`, {
      recursive: true
    })
    await Bun.write(`${datastorePaths().knowledge}/${TEST_PROFILE}/stale.txt`, 'old')
    await uploadAnnex('Guide.md', '# Guide test\n\nContenu propriétaire.', {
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

  it('publishes Core CSV PII only to the datastore and keeps zero duplicate knowledge_source_* tables', async () => {
    await uploadCoreZip(
      {
        'core.baux.csv':
          'id_bail,id_client,id_lot_principal,type_titulaire,noms_titulaires,emails_titulaires,telephones_titulaires,debut_bail_le\n' +
          'BAIL-1,CLI-1,LOT-1,personne_physique,Alice Martin,titulaire@example.org,+33611563959,2020-01-01\n',
        'core.candidatures.csv':
          'id_candidature,id_lot,numero_demande_sne,proposition_emise_le\n' +
          'CAND-1,LOT-1,0012345,2026-01-01\n'
      },
      { baux: ['about'], candidatures: ['about'] }
    )

    await runKnowledgePipeline(Bun.randomUUIDv7())

    const datastore = new Database(paths.database, { readonly: true })
    expect(
      datastore
        .query<{ emails_titulaires: string; telephones_titulaires: string }, []>(
          'SELECT emails_titulaires, telephones_titulaires FROM baux'
        )
        .get()
    ).toEqual({
      emails_titulaires: 'titulaire@example.org',
      telephones_titulaires: '+33611563959'
    })
    expect(
      datastore
        .query<{ address: string; status: string }, [string]>(
          'SELECT address, status FROM contacts WHERE address = ?'
        )
        .get('+33611563959')
    ).toEqual({ address: '+33611563959', status: 'rcs_compatible' })
    expect(
      datastore
        .query<{ n: number }, []>(
          "SELECT COUNT(*) AS n FROM sqlite_master WHERE type = 'table' AND name LIKE 'knowledge_source_%'"
        )
        .get()?.n
    ).toBe(0)
    datastore.close()

    const knowledge = new Database(`${datastorePaths().knowledge}/about/db.sqlite`, {
      readonly: true
    })
    const bauxCols = knowledge
      .query<{ name: string }, []>('PRAGMA table_info("baux")')
      .all()
      .map(({ name }) => name)
    const candCols = knowledge
      .query<{ name: string }, []>('PRAGMA table_info("candidatures")')
      .all()
      .map(({ name }) => name)
    knowledge.close()
    expect(bauxCols).not.toContain('emails_titulaires')
    expect(bauxCols).not.toContain('telephones_titulaires')
    expect(bauxCols).not.toContain('noms_titulaires')
    expect(candCols).not.toContain('numero_demande_sne')
  }, 20_000)

  it('publishes an unassigned Core CSV to the datastore only', async () => {
    await uploadCoreZip({
      'core.prestations_travaux.csv':
        'id_prestation,id_commande,contexte_intervention,commande_emise_le\nTRV-1-01,TRV-1,entretien_courant,2026-11-01\n'
    })

    const result = await runKnowledgePipeline(Bun.randomUUIDv7())

    expect(result.coreFingerprint).toBeString()
    const datastore = new Database(paths.database, { readonly: true })
    expect(
      datastore
        .query<{ id_prestation: string; id_commande: string; contexte_intervention: string }, []>(
          'SELECT id_prestation, id_commande, contexte_intervention FROM prestations_travaux'
        )
        .get()
    ).toEqual({
      id_prestation: 'TRV-1-01',
      id_commande: 'TRV-1',
      contexte_intervention: 'entretien_courant'
    })
    datastore.close()

    const knowledge = new Database(knowledgeDatabase(), { readonly: true })
    const tables = knowledge
      .query<{ name: string }, []>(
        "SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'prestations_travaux'"
      )
      .all()
    knowledge.close()
    expect(tables).toHaveLength(0)
  }, 20_000)

  it('stores ecritures_locataires verbatim with exact lease_balances and restricts profile exposure', async () => {
    await uploadCoreZip(
      {
        'core.ecritures_locataires.csv':
          'id_ecriture,id_bail,exigible_le,categorie_ecriture,variation_dette_ttc_en_euros\n' +
          'EC-1,BAIL-1,2026-11-01,loyer_principal,120\n'
      },
      { ecritures_locataires: ['repayment'] }
    )

    await runKnowledgePipeline(Bun.randomUUIDv7())

    const datastore = new Database(paths.database, { readonly: true })
    expect(
      datastore
        .query<{ variation_dette_ttc_en_euros: number }, []>(
          'SELECT variation_dette_ttc_en_euros FROM ecritures_locataires'
        )
        .get()
    ).toEqual({ variation_dette_ttc_en_euros: 120 })
    expect(
      datastore
        .query<{ id_bail: string; balance_cents: number }, []>(
          'SELECT id_bail, balance_cents FROM lease_balances'
        )
        .get()
    ).toEqual({ id_bail: 'BAIL-1', balance_cents: 12000 })
    datastore.close()

    const knowledge = new Database(knowledgeDatabase(), { readonly: true })
    const tables = knowledge
      .query<{ name: string }, []>(
        "SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'ecritures_locataires'"
      )
      .all()
    knowledge.close()
    expect(tables).toHaveLength(0)
  }, 20_000)

  it('does not index an unassigned source', async () => {
    await uploadAnnex('Private.md', '# Non affecté')
    await runKnowledgePipeline(Bun.randomUUIDv7())

    const db = new Database(knowledgeDatabase(), { readonly: true })
    const matches = db
      .query<{ n: number }, []>("SELECT COUNT(*) AS n FROM documents WHERE filename = 'private'")
      .get()?.n
    db.close()
    expect(matches).toBe(0)
  }, 20_000)

  it('rejects assignments to profiles that no longer exist', async () => {
    const source = await uploadAnnex('Retired.md', '# Retiré')
    expect(() => setKnowledgeProfileSources('retired-profile', [source.id], PROFILES)).toThrow(
      'Profil introuvable.'
    )
  })

  it('keeps the live database when canonical content disappears', async () => {
    const source = await uploadAnnex('Guide.md', '# Version valide', {
      profileIds: [TEST_PROFILE]
    })
    await runKnowledgePipeline(Bun.randomUUIDv7())
    const db = new Database(paths.database)
    db.run(
      `UPDATE knowledge_records
       SET content = NULL, payload = json_set(payload, '$.content_hash', ?)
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

  it('projects cached CARL and MARIO JSON columns (including future keys) into assigned profiles via pure-SQL LEFT JOIN', async () => {
    const carlVersion = installedModelVersion('carl')
    const marioVersion = installedModelVersion('mario')
    const db = new Database(paths.database)
    db.run(
      `INSERT INTO model_qualifications (model, item_id, model_version, output, date_heure)
       VALUES ('carl', 'req-1', ?, ?, '2026-05-01T10:00:00Z'),
              ('mario', 'TRV-1-01', ?, ?, '2026-05-01T10:00:00Z')`,
      [
        carlVersion,
        JSON.stringify({
          domaine: 'cache-preuve',
          sous_domaine: 'sous',
          motif: 'motif',
          integrite_physique: 'intacte',
          lieu: 'logement',
          obligation_reglementaire: 'bailleur',
          ton: 'neutre',
          future_signal: 'v2'
        }),
        marioVersion,
        JSON.stringify({
          corps_etat: ['enveloppe', 'platrerie'],
          acte: ['intervention'],
          lieu: ['toit_facade', 'logement'],
          espaces: ['chambre'],
          signaux: ['sinistre'],
          sous_domaines_carl: ['enveloppe', 'revetements', 'sinistre']
        })
      ]
    )
    db.close()
    await uploadCoreZip(
      {
        'core.reclamations.csv':
          'id_reclamation,date_heure_creation,message_initial\nreq-1,2026-12-01T08:00:00,fuite\n',
        'core.prestations_travaux.csv':
          'id_prestation,id_commande,commande_emise_le,libelle_prestation\nTRV-1-01,TRV-1,2026-12-01,Reprise plafond placo\n'
      },
      { reclamations: ['replies'], prestations_travaux: ['replies'] }
    )

    await runKnowledgePipeline(Bun.randomUUIDv7())

    const knowledge = new Database(`${datastorePaths().knowledge}/replies/db.sqlite`, {
      readonly: true
    })
    const recColumns = knowledge
      .query<{ name: string }, []>('PRAGMA table_info("reclamations")')
      .all()
      .map(({ name }) => name)
    const recRow = knowledge
      .query<{ domaine: string; future_signal: string }, []>(
        'SELECT domaine, future_signal FROM reclamations'
      )
      .get()
    const workColumns = knowledge
      .query<{ name: string }, []>('PRAGMA table_info("prestations_travaux")')
      .all()
      .map(({ name }) => name)
    const workRow = knowledge
      .query<{ corps_etat: string; sous_domaines_carl: string }, []>(
        'SELECT corps_etat, sous_domaines_carl FROM prestations_travaux'
      )
      .get()
    const readme = knowledge.query<{ content: string }, []>('SELECT content FROM _readme').get()
    knowledge.close()

    expect(recColumns).toEqual([
      'id_reclamation',
      'date_heure_creation',
      'message_initial',
      ...FIELDS,
      'future_signal'
    ])
    expect(recRow).toEqual({ domaine: 'cache-preuve', future_signal: 'v2' })
    expect(workColumns).toEqual([
      'id_prestation',
      'id_commande',
      'commande_emise_le',
      'libelle_prestation',
      ...MARIO_FIELDS
    ])
    expect(JSON.parse(workRow!.corps_etat)).toEqual(['enveloppe', 'platrerie'])
    expect(JSON.parse(workRow!.sous_domaines_carl)).toEqual([
      'enveloppe',
      'revetements',
      'sinistre'
    ])
    expect(readme?.content).toContain('"nature":"json_array"')
    expect(readme?.content).toContain('"enveloppe"')
  }, 20_000)

  it('fails CARL qualification cleanly when message_initial column is missing', async () => {
    await uploadCoreZip({
      'core.reclamations.csv': 'id_reclamation,date_heure_creation\nreq-1,2026-12-01T08:00:00\n'
    })

    await expect(runKnowledgePipeline(Bun.randomUUIDv7())).rejects.toThrow(
      'La colonne message_initial est absente.'
    )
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

    const imported = await importKnowledgeFiles([new File([bytes], 'Carnet.xlsx')])
    const patSource = imported.sources.find(
      (item) => item.source.sheetName === 'Patrimoine'
    )!.source
    const contactsSource = imported.sources.find(
      (item) => item.source.sheetName === 'Contacts'
    )!.source
    updateKnowledgeSourceMetadata(patSource.id, { title: 'Inventaire', headerRow: 2 }, PROFILES)
    updateKnowledgeSourceMetadata(
      contactsSource.id,
      { title: 'Contacts agences', headerRow: 1 },
      PROFILES
    )
    setKnowledgeProfileSources(TEST_PROFILE, [patSource.id, contactsSource.id], PROFILES)

    await runKnowledgePipeline(Bun.randomUUIDv7())

    const db = new Database(knowledgeDatabase(), { readonly: true })
    expect(
      db.query<{ categorie: string; residence: string }, []>('SELECT * FROM inventaire').all()
    ).toEqual([
      { categorie: 'Collectif', residence: 'Les Lilas' },
      { categorie: 'Collectif', residence: 'Les Acacias' }
    ])
    expect(
      db.query<{ nom: string; agence: string }, []>('SELECT * FROM contacts_agences').all()
    ).toEqual([{ nom: 'Alice', agence: 'Nord' }])
    db.close()
  }, 20_000)

  it('does not rebuild an unchanged profile', async () => {
    await uploadAnnex('Guide.md', '# Stable', { profileIds: [TEST_PROFILE] })
    await runKnowledgePipeline(Bun.randomUUIDv7())
    const first = await Bun.file(knowledgeDatabase()).arrayBuffer()
    await runKnowledgePipeline(Bun.randomUUIDv7())
    const second = await Bun.file(knowledgeDatabase()).arrayBuffer()
    expect(new Uint8Array(second)).toEqual(new Uint8Array(first))
  }, 20_000)

  it('only attaches intake descriptions to profiles where that intake is assigned', async () => {
    await uploadAnnex('interventions.csv', 'code;libelle\nA1;Ascenseur\n', {
      profileIds: [TEST_PROFILE],
      title: 'interventions'
    })
    const draft = createIntake('alice@example.org', {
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
    publishIntake(draft.id, {
      email: 'alice@example.org',
      isAdministrator: true
    })

    await runKnowledgePipeline(Bun.randomUUIDv7())

    using db = new Database(knowledgeDatabase(), { readonly: true })
    const readme = db.query<{ content: string }, []>('SELECT content FROM _readme').get()
    expect(readme?.content).not.toContain('Description privée de la collecte')
  }, 20_000)
})
