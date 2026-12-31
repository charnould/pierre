import { Database } from 'bun:sqlite'
import { describe, expect, it } from 'bun:test'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { pullBundle } from '../../../../../etl/pull'
import { createApp } from '../../../../app'
import { insertActiviteRow } from '../../../../utils/activities/rows'
import { storeDocument, updateDocumentWithDb } from '../../../../utils/documents'
import { createOttoToken } from '../../../../utils/otto-tokens'
import { datastorePaths } from '../../../../utils/paths'
import { withTestDatastore } from '../../../helpers/with-test-datastore'
import { createTestUser } from '../../../test-user'

function bearer(token: string) {
  return { Authorization: `Bearer ${token}` }
}

async function signInCookie(app: ReturnType<typeof createApp>, email: string): Promise<string> {
  const res = await app.request('/auth/sign-in/email', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email, password: 'test-password-123' })
  })
  expect(res.status).toBe(200)
  return res.headers.get('set-cookie')?.split(';')[0] ?? ''
}

function seedBaseTables(db: Database) {
  db.run(`CREATE TABLE patrimoine (
    id_lot TEXT PRIMARY KEY NOT NULL,
    adresse_voie TEXT
  ) STRICT`)
  db.run(`CREATE TABLE baux (
    id_bail TEXT PRIMARY KEY NOT NULL,
    id_lot_principal TEXT,
    id_client TEXT,
    debut_bail_le TEXT,
    etat_des_lieux_sortie_prevu_le TEXT,
    emails_titulaires TEXT,
    telephones_titulaires TEXT
  ) STRICT`)
  db.run(`CREATE TABLE reclamations (
    id_reclamation TEXT PRIMARY KEY NOT NULL,
    id_bail TEXT,
    message_initial TEXT
  ) STRICT`)
  db.run(`CREATE TABLE prestations_travaux (
    id_prestation TEXT PRIMARY KEY NOT NULL,
    id_commande TEXT NOT NULL,
    id_bail TEXT,
    libelle_prestation TEXT
  ) STRICT`)

  db.run(
    `INSERT INTO patrimoine (id_lot, adresse_voie) VALUES ('LOT-1', '10 rue A'), ('LOT-2', '20 rue B')`
  )
  db.run(
    `INSERT INTO baux (id_bail, id_lot_principal, id_client, debut_bail_le, etat_des_lieux_sortie_prevu_le, emails_titulaires, telephones_titulaires)
     VALUES
       ('BAIL-1', 'LOT-1', 'CLI-1', '2023-01-01', '2026-01-01', 'bounce@example.fr\nsoft@example.fr', '+33612345678\n+33142685300'),
       ('BAIL-2', 'LOT-2', 'CLI-2', '2024-01-01', NULL, 'ok@example.fr', '+33699887766')`
  )
  db.run(
    `INSERT INTO reclamations (id_reclamation, id_bail, message_initial)
     VALUES ('REC-1', 'BAIL-1', 'Fuite eau'), ('REC-2', 'BAIL-2', 'Chauffage')`
  )
  db.run(
    `INSERT INTO prestations_travaux (id_prestation, id_commande, id_bail, libelle_prestation)
     VALUES ('BT-1-01', 'BT-1', 'BAIL-1', 'Plomberie')`
  )

  db.run(
    `INSERT INTO contacts (address, status, checked_at) VALUES
       ('bounce@example.fr', 'hard_bounce', '2026-06-10T08:00:00Z'),
       ('soft@example.fr', 'soft_bounce', '2026-06-01T08:00:00Z'),
       ('+33612345678', 'rcs_compatible', '2026-06-01T08:00:00Z'),
       ('+33142685300', 'invalid', '2026-06-01T08:00:00Z'),
       ('+33699887766', 'sms_compatible', '2026-06-01T08:00:00Z')`
  )

  db.run(
    `INSERT INTO model_qualifications (table_name, item_id, model_version, output) VALUES
       ('reclamations', 'REC-1', 'carl-2.0.0', ?),
       ('prestations_travaux', 'BT-1-01', 'carl-2.0.0', ?)`,
    [
      JSON.stringify({
        domaine: 'technique',
        motif: 'eau_fuite_indeterminee',
        integrite: 'intacte',
        ton: 'neutre',
        metiers: ['plomberie'],
        ouvrages: [],
        lieux: ['logement'],
        espaces: [],
        imputations: ['bailleur'],
        signaux: []
      }),
      JSON.stringify({
        actes: ['remplacement'],
        metiers: ['plomberie'],
        ouvrages: ['robinetterie'],
        lieux: ['logement'],
        espaces: [],
        imputations: [],
        signaux: []
      })
    ]
  )

  // Configure Relocation date source owned by PIERRE
  db.run(`INSERT OR REPLACE INTO settings (key, value) VALUES ('relocation', ?)`, [
    new TextEncoder().encode(
      JSON.stringify({
        dateSources: { etat_des_lieux_sortie_prevu_le: 'pierre' }
      })
    )
  ])

  // Record source import timestamps at 2026-06-01 so delta since 2026-06-05 only surfaces PIERRE changes
  for (const name of [
    'core.patrimoine.csv',
    'core.baux.csv',
    'core.reclamations.csv',
    'core.prestations_travaux.csv'
  ]) {
    db.run(
      `INSERT INTO knowledge_records (id, kind, created_at, updated_at, payload, content)
       VALUES (?, 'source', '2026-06-01T06:00:00.000Z', '2026-06-01T06:00:00.000Z', ?, NULL)`,
      [Bun.randomUUIDv7(), JSON.stringify({ original_name: name })]
    )
  }

  insertActiviteRow(db, {
    module: 'relocation',
    type: 'changement',
    id_dossier: 'LOT-1::BAIL-1',
    facets: {
      id_bail: 'BAIL-1',
      id_lot: 'LOT-1',
      id_reclamation: null,
      id_client: 'CLI-1'
    },
    date_heure: '2026-06-08T10:00:00Z',
    auteur: '@alice',
    objet: 'etat_des_lieux_sortie_prevu_le',
    details: { avant: '2026-01-01', apres: '2026-06-25' }
  })
}

describe('API ouverte Core Data HLM (/otto) & /documents & /communications/erp', () => {
  withTestDatastore('otto_out', { scope: 'each' })

  it('enforces Bearer auth, rejects internal tables, and returns manifest with discovered tables', async () => {
    const app = createApp()
    const { token } = createOttoToken('sync-ci')
    using db = new Database(datastorePaths().database)
    seedBaseTables(db)

    expect((await app.request('/otto')).status).toBe(401)
    expect((await app.request('/otto/users', { headers: bearer(token) })).status).toBe(404)
    expect((await app.request('/otto/otto_tokens', { headers: bearer(token) })).status).toBe(404)
    expect((await app.request('/otto/settings', { headers: bearer(token) })).status).toBe(404)

    const res = await app.request('/otto', { headers: bearer(token) })
    expect(res.status).toBe(200)
    const body = (await res.json()) as {
      data: {
        syncedAt: string
        tables: Array<{ name: string; primaryKey: string; rows: number }>
      }
    }
    const names = body.data.tables.map((t) => t.name)
    expect(names).toEqual([
      'patrimoine',
      'baux',
      'reclamations',
      'prestations_travaux',
      'activites',
      'documents'
    ])
    expect(body.data.tables.find((t) => t.name === 'baux')?.rows).toBe(2)
  })

  it('serves enriched baux (Relocation PIERRE + contacts), qualified reclamations/prestations_travaux, pagination, single-row, and pure RFC 4180 CSV', async () => {
    const app = createApp()
    const { token } = createOttoToken('bi')
    using db = new Database(datastorePaths().database)
    seedBaseTables(db)

    // baux enriched + keyset pagination
    const page1Res = await app.request('/otto/baux?limit=1', {
      headers: bearer(token)
    })
    expect(page1Res.status).toBe(200)
    const page1 = (await page1Res.json()) as {
      data: Array<Record<string, unknown>>
      meta: { nextAfter: string | null }
    }
    expect(page1.data).toHaveLength(1)
    expect(page1.meta.nextAfter).toBe('BAIL-1')
    const b1 = page1.data[0]!
    expect(b1['etat_des_lieux_sortie_prevu_le']).toBe('2026-06-25')
    expect(b1['emails_hard_bounce']).toBe('bounce@example.fr')
    expect(b1['emails_soft_bounce']).toBe('soft@example.fr')
    expect(b1['emails_invalides']).toBeNull()
    expect(b1['telephones_rcs']).toBe('+33612345678')
    expect(b1['telephones_non_mobiles']).toBe('+33142685300')

    const page2Res = await app.request('/otto/baux?limit=1&after=BAIL-1', {
      headers: bearer(token)
    })
    const page2 = (await page2Res.json()) as {
      data: Array<Record<string, unknown>>
      meta: { nextAfter: string | null }
    }
    expect(page2.data).toHaveLength(1)
    expect(page2.data[0]!['id_bail']).toBe('BAIL-2')
    expect(page2.data[0]!['telephones_sms']).toBe('+33699887766')
    expect(page2.meta.nextAfter).toBeNull()

    // Single-row lookup on qualified reclamation
    const recRes = await app.request('/otto/reclamations/REC-1', {
      headers: bearer(token)
    })
    expect(recRes.status).toBe(200)
    const rec = ((await recRes.json()) as { data: Record<string, unknown> }).data
    expect(rec['domaine']).toBe('technique')
    expect(rec['model_version']).toBe('carl-2.0.0')

    // Array filter via json_each on qualified reclamations & prestations_travaux
    const filteredRecs = (await (
      await app.request('/otto/reclamations?metiers=plomberie', { headers: bearer(token) })
    ).json()) as { data: Array<Record<string, unknown>> }
    expect(filteredRecs.data.map((row) => row['id_reclamation'])).toEqual(['REC-1'])

    const filteredTravaux = (await (
      await app.request('/otto/prestations_travaux?actes=remplacement', { headers: bearer(token) })
    ).json()) as { data: Array<Record<string, unknown>> }
    expect(filteredTravaux.data.map((row) => row['id_prestation'])).toEqual(['BT-1-01'])

    // CSV RFC 4180 without spreadsheet formula corruption on @alice or +33...
    const csvRes = await app.request('/otto/activites.csv', {
      headers: bearer(token)
    })
    expect(csvRes.status).toBe(200)
    expect(csvRes.headers.get('content-type')).toContain('text/csv')
    const csvText = await csvRes.text()
    expect(csvText).toContain(',@alice,')
    expect(csvText).not.toContain("'@alice")

    const bauxCsvRes = await app.request('/otto/baux', {
      headers: { ...bearer(token), Accept: 'text/csv' }
    })
    expect(bauxCsvRes.status).toBe(200)
    const bauxCsv = await bauxCsvRes.text()
    expect(bauxCsv).toContain('+33612345678')
    expect(bauxCsv).not.toContain("'+33612345678")
  })

  it('handles ?since= deltas without triggers across Core Data, CARL, baux, activites, and rejects invalid since', async () => {
    const app = createApp()
    const { token } = createOttoToken('delta')
    using db = new Database(datastorePaths().database)
    seedBaseTables(db)

    expect(
      (
        await app.request('/otto/activites?since=not-a-date', {
          headers: bearer(token)
        })
      ).status
    ).toBe(400)

    // Pure Core Data table unchanged since 2026-06-05 -> []
    const patRes = await app.request('/otto/patrimoine?since=2026-06-05', {
      headers: bearer(token)
    })
    expect(((await patRes.json()) as { data: unknown[] }).data).toEqual([])

    // Baux: only BAIL-1 had Relocation change (06-08) & hard_bounce contact (06-10)
    const bauxRes = await app.request('/otto/baux?since=2026-06-05T00:00:00Z', {
      headers: bearer(token)
    })
    const baux = ((await bauxRes.json()) as { data: Array<Record<string, unknown>> }).data
    expect(baux.map((b) => b['id_bail'])).toEqual(['BAIL-1'])
  })

  it('exposes only validated documents on /otto with ETag 304 and enforces RBAC on Desktop /documents/:id/content', async () => {
    const app = createApp()
    const { token } = createOttoToken('ged')
    const pdfBytes = new TextEncoder().encode('%PDF-1.4 test content')

    const pending = storeDocument({
      module: 'impayes',
      type: 'plan_apurement',
      id_dossier: 'BAIL-1',
      id_bail: 'BAIL-1',
      statut: 'en_attente',
      auteur: '@alice',
      nom_fichier: 'plan.pdf',
      type_mime: 'application/pdf',
      date_heure: '2026-06-01T10:00:00Z',
      contenu: pdfBytes
    })

    // Not visible on /otto while en_attente
    const listBefore = (await (
      await app.request('/otto/documents', { headers: bearer(token) })
    ).json()) as { data: unknown[] }
    expect(listBefore.data).toEqual([])
    expect(
      (
        await app.request(`/otto/documents/${pending.id_document}/content`, {
          headers: bearer(token)
        })
      ).status
    ).toBe(404)

    // Final signature promotes to valide and bumps modifie_le
    using db = new Database(datastorePaths().database)
    updateDocumentWithDb(db, pending.id_document, {
      statut: 'valide',
      modifie_le: '2026-06-12T14:00:00Z'
    })

    const listAfter = (await (
      await app.request('/otto/documents?since=2026-06-10T00:00:00Z', {
        headers: bearer(token)
      })
    ).json()) as { data: Array<Record<string, unknown>> }
    expect(listAfter.data).toHaveLength(1)
    expect(listAfter.data[0]!['id_document']).toBe(pending.id_document)
    expect('contenu' in listAfter.data[0]!).toBe(false)

    const contentRes = await app.request(`/otto/documents/${pending.id_document}/content`, {
      headers: bearer(token)
    })
    expect(contentRes.status).toBe(200)
    const etag = contentRes.headers.get('etag')
    expect(etag).toBe(`"${pending.sha256}"`)
    expect(new Uint8Array(await contentRes.arrayBuffer())).toEqual(pdfBytes)

    const notModified = await app.request(`/otto/documents/${pending.id_document}/content`, {
      headers: { ...bearer(token), 'If-None-Match': etag! }
    })
    expect(notModified.status).toBe(304)

    // Desktop /documents/:id/content RBAC
    await createTestUser({
      email: 'rep@example.org',
      isAdministrator: false,
      moduleIds: ['repayment'],
      profileId: null
    })
    await createTestUser({
      email: 'tic@example.org',
      isAdministrator: false,
      moduleIds: ['tickets'],
      profileId: null
    })
    const repCookie = await signInCookie(app, 'rep@example.org')
    const ticCookie = await signInCookie(app, 'tic@example.org')

    expect(
      (
        await app.request(`/documents/${pending.id_document}/content`, {
          headers: { Cookie: ticCookie }
        })
      ).status
    ).toBe(403)
    expect(
      (
        await app.request(`/documents/${pending.id_document}/content`, {
          headers: { Cookie: repCookie }
        })
      ).status
    ).toBe(200)

    // Transverse 'bail' module is readable by LEASE_WRITER_MODULES (e.g. tickets) and denied to intake-only
    const bailDoc = storeDocument({
      module: 'bail',
      type: 'courrier_bail',
      id_dossier: 'BAIL-1',
      id_bail: 'BAIL-1',
      statut: 'valide',
      auteur: '@alice',
      nom_fichier: 'bail.pdf',
      type_mime: 'application/pdf',
      contenu: pdfBytes
    })
    await createTestUser({
      email: 'int@example.org',
      isAdministrator: false,
      moduleIds: ['intake'],
      profileId: null
    })
    const intCookie = await signInCookie(app, 'int@example.org')
    expect(
      (
        await app.request(`/documents/${bailDoc.id_document}/content`, {
          headers: { Cookie: ticCookie }
        })
      ).status
    ).toBe(200)
    expect(
      (
        await app.request(`/documents/${bailDoc.id_document}/content`, {
          headers: { Cookie: intCookie }
        })
      ).status
    ).toBe(403)
  })

  it('creates ERP outbound messages via POST /communications/erp and acknowledges them idempotently via PATCH /otto/activites', async () => {
    const app = createApp()
    const { token } = createOttoToken('aravis')
    await createTestUser({
      email: 'alice@example.org',
      isAdministrator: false,
      moduleIds: ['tickets'],
      profileId: null
    })
    const cookie = await signInCookie(app, 'alice@example.org')
    const key = Bun.randomUUIDv7()

    const createRes = await app.request('/communications/erp', {
      method: 'POST',
      headers: {
        Cookie: cookie,
        'Content-Type': 'application/json',
        'Idempotency-Key': key
      },
      body: JSON.stringify({
        module: 'reclamations',
        targetRef: 'REC-1',
        content: {
          subject: 'Réponse locataire',
          body: 'Le plombier passe jeudi matin.',
          origine: 'ia_validee'
        }
      })
    })
    expect(createRes.status).toBe(201)
    const created = (
      (await createRes.json()) as {
        data: { id: number; status: string; channel: string }
      }
    ).data
    expect(created.channel).toBe('erp')
    expect(created.status).toBe('a_envoyer')

    // Filtered query on /otto/activites
    const pendingRes = await app.request('/otto/activites?canal=erp&statut=a_envoyer', {
      headers: bearer(token)
    })
    const pending = ((await pendingRes.json()) as { data: Array<Record<string, unknown>> }).data
    expect(pending).toHaveLength(1)
    expect(pending[0]!['id_activite']).toBe(created.id)

    // Acknowledge via PATCH /otto/activites
    const ackRes = await app.request('/otto/activites', {
      method: 'PATCH',
      headers: { ...bearer(token), 'Content-Type': 'application/json' },
      body: JSON.stringify({ sentActivityIds: [created.id] })
    })
    expect(ackRes.status).toBe(200)
    expect(((await ackRes.json()) as { data: { updated: number } }).data.updated).toBe(1)

    // Idempotent replay -> updated: 0
    const ackReplay = await app.request('/otto/activites', {
      method: 'PATCH',
      headers: { ...bearer(token), 'Content-Type': 'application/json' },
      body: JSON.stringify({ sentActivityIds: [created.id] })
    })
    expect(((await ackReplay.json()) as { data: { updated: number } }).data.updated).toBe(0)

    const rowRes = await app.request(`/otto/activites/${created.id}`, {
      headers: bearer(token)
    })
    const row = ((await rowRes.json()) as { data: Record<string, unknown> }).data
    expect(row['statut']).toBe('envoye')
  })

  it('syncs end-to-end via otto pull (.sqlite auto-incremental mirror and CSV + documents directory) against the live Hono /otto API', async () => {
    const app = createApp()
    const { token } = createOttoToken('e2e-pull')
    using db = new Database(datastorePaths().database)
    seedBaseTables(db)

    const pdfBytes = new TextEncoder().encode('%PDF-1.4 e2e')
    const doc = storeDocument({
      module: 'impayes',
      type: 'courrier',
      id_dossier: 'BAIL-1',
      id_bail: 'BAIL-1',
      statut: 'valide',
      auteur: '@alice',
      nom_fichier: 'relance.pdf',
      type_mime: 'application/pdf',
      contenu: pdfBytes
    })

    const tmp = await mkdtemp(join(tmpdir(), 'otto-e2e-'))
    try {
      async function appFetch(input: string, init?: RequestInit) {
        const url = new URL(input)
        return app.request(`${url.pathname}${url.search}`, init)
      }

      const sqliteOut = join(tmp, 'mirror.sqlite')
      const pull1 = await pullBundle('https://pierre.local/otto', sqliteOut, {
        env: { OTTO_TOKEN: token },
        deps: { fetch: appFetch, sleep: async () => {} }
      })
      expect(pull1.format).toBe('sqlite')
      expect(pull1.tables.find((t) => t.name === 'baux')?.rows).toBe(2)

      using mirror = new Database(sqliteOut, { readonly: true })
      const bail1 = mirror
        .query<
          {
            etat_des_lieux_sortie_prevu_le: string
            emails_hard_bounce: string
          },
          []
        >(
          "SELECT etat_des_lieux_sortie_prevu_le, emails_hard_bounce FROM baux WHERE id_bail = 'BAIL-1'"
        )
        .get()
      expect(bail1).toEqual({
        etat_des_lieux_sortie_prevu_le: '2026-06-25',
        emails_hard_bounce: 'bounce@example.fr'
      })

      const dirOut = join(tmp, 'export')
      const pull2 = await pullBundle('https://pierre.local/otto', dirOut, {
        tables: ['activites', 'documents'],
        env: { OTTO_TOKEN: token },
        deps: { fetch: appFetch, sleep: async () => {} }
      })
      expect(pull2.documentsDownloaded).toBe(1)
      expect(
        new Uint8Array(
          await Bun.file(join(dirOut, 'documents', `${doc.id_document}_relance.pdf`)).arrayBuffer()
        )
      ).toEqual(pdfBytes)
    } finally {
      await rm(tmp, { recursive: true, force: true })
    }
  })
})
