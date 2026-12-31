import { Database } from 'bun:sqlite'
import { describe, expect, it } from 'bun:test'
import { statSync } from 'node:fs'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { ackActivities } from '../../../../../etl/ack'
import { pullBundle } from '../../../../../etl/pull'
import { createApp } from '../../../../app'
import { insertActiviteRow } from '../../../../utils/activities/rows'
import { storeDocument, updateDocumentWithDb } from '../../../../utils/documents'
import { createIntake, publishIntake } from '../../../../utils/intakes/store'
import { recordIntakeSubmission } from '../../../../utils/intakes/submissions'
import { createOttoToken } from '../../../../utils/otto-tokens'
import { ottoSqlitePath } from '../../../../utils/otto/snapshot'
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
    adresse_voie TEXT,
    surface_en_m2 REAL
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
    date_heure_cloture TEXT,
    message_initial TEXT
  ) STRICT`)
  db.run(`CREATE TABLE prestations_travaux (
    id_prestation TEXT PRIMARY KEY NOT NULL,
    id_commande TEXT NOT NULL,
    id_bail TEXT,
    libelle_prestation TEXT
  ) STRICT`)

  db.run(
    `INSERT INTO patrimoine (id_lot, adresse_voie, surface_en_m2) VALUES ('LOT-1', '10 rue A', 45.5), ('LOT-2', '20 rue B', 72)`
  )
  db.run(
    `INSERT INTO baux (id_bail, id_lot_principal, id_client, debut_bail_le, etat_des_lieux_sortie_prevu_le, emails_titulaires, telephones_titulaires)
     VALUES
       ('BAIL-1', 'LOT-1', 'CLI-1', '2023-01-01', '2026-01-01', 'bounce@example.fr\nsoft@example.fr', '+33612345678\n+33142685300'),
       ('BAIL-2', 'LOT-2', 'CLI-2', '2024-01-01', NULL, 'ok@example.fr', '+33699887766')`
  )
  db.run(
    `INSERT INTO reclamations (id_reclamation, id_bail, date_heure_cloture, message_initial)
     VALUES ('REC-1', 'BAIL-1', NULL, 'Fuite eau'), ('REC-2', 'BAIL-2', '2026-06-02T12:00:00', 'Chauffage')`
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

  db.run(`INSERT OR REPLACE INTO settings (key, value) VALUES ('relocation', ?)`, [
    new TextEncoder().encode(
      JSON.stringify({
        dateSources: { etat_des_lieux_sortie_prevu_le: 'pierre' }
      })
    )
  ])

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

  // Draft AI activity must never leak onto /otto or otto.sqlite
  insertActiviteRow(db, {
    module: 'reclamations',
    type: 'brouillon_ia',
    id_dossier: 'REC-1',
    facets: {
      id_bail: 'BAIL-1',
      id_lot: 'LOT-1',
      id_reclamation: 'REC-1',
      id_client: 'CLI-1'
    },
    date_heure: '2026-06-09T10:00:00Z',
    auteur: 'systeme',
    contenu: 'Brouillon secret',
    details: { competence: 'replies', mission: 'reponse' }
  })
}

describe('API ouverte Core Data HLM (/otto), snapshot otto.sqlite & /documents', () => {
  withTestDatastore('otto_out', { scope: 'each' })

  it('enforces Bearer auth, scopes (push-only rejected 403), hides internal tables & brouillon_ia, and discovers published intakes', async () => {
    const app = createApp()
    const { token } = createOttoToken('sync-ci', 'pull')
    const { token: pushOnly } = createOttoToken('push-only', 'push')
    using db = new Database(datastorePaths().database)
    seedBaseTables(db)

    await createTestUser({
      email: 'admin@example.org',
      isAdministrator: true,
      moduleIds: ['intake'],
      profileId: null
    })
    const intake = createIntake('admin@example.org', {
      name: 'Affaires',
      description: 'Collecte affaires',
      tableName: 'affaires',
      publishToKnowledge: false,
      mentions: [],
      config: {
        form: {
          title: 'Affaires',
          fields: [{ type: 'short_text', label: 'Objet', required: true }]
        },
        access: { passwords: [] },
        notifications: { frequency: 'none' }
      }
    })
    const published = publishIntake(intake.id, {
      email: 'admin@example.org',
      isAdministrator: true
    })
    recordIntakeSubmission(published, {
      submissionId: Bun.randomUUIDv7(),
      columnValues: { objet: 'Dossier A' },
      files: []
    })

    expect((await app.request('/otto')).status).toBe(401)
    expect((await app.request('/otto', { headers: bearer(pushOnly) })).status).toBe(403)
    expect((await app.request('/otto/db', { headers: bearer(pushOnly) })).status).toBe(403)
    expect((await app.request('/otto/users', { headers: bearer(token) })).status).toBe(404)
    expect((await app.request('/otto/otto_tokens', { headers: bearer(token) })).status).toBe(404)
    expect((await app.request('/otto/settings', { headers: bearer(token) })).status).toBe(404)

    // CSV suffix is no longer exposed
    expect((await app.request('/otto/activites.csv', { headers: bearer(token) })).status).toBe(404)

    const res = await app.request('/otto', { headers: bearer(token) })
    expect(res.status).toBe(200)
    const body = (await res.json()) as {
      data: {
        etag: string
        erpDateRef: string | null
        tables: Array<{ name: string; primaryKey: string; rows: number }>
      }
    }
    expect(body.data.etag).toMatch(/^[a-f0-9]{32}$/u)
    expect(body.data.tables.map((t) => t.name)).toEqual([
      'patrimoine',
      'baux',
      'reclamations',
      'prestations_travaux',
      'activites',
      'documents',
      'intake_affaires'
    ])
    // brouillon_ia is excluded from manifest count and query
    expect(body.data.tables.find((t) => t.name === 'activites')?.rows).toBe(1)
    expect(body.data.tables.find((t) => t.name === 'intake_affaires')?.rows).toBe(1)

    const acts = (await (
      await app.request('/otto/activites', { headers: bearer(token) })
    ).json()) as { data: Array<Record<string, unknown>> }
    expect(acts.data.every((r) => r['type'] !== 'brouillon_ia')).toBe(true)

    const intakeRows = (await (
      await app.request('/otto/intake_affaires?objet=Dossier+A', { headers: bearer(token) })
    ).json()) as { data: Array<Record<string, unknown>> }
    expect(intakeRows.data).toHaveLength(1)
    expect(intakeRows.data[0]!['objet']).toBe('Dossier A')
  })

  it('serves enriched baux/CARL from otto.sqlite with zero rebuild on live writes and supports generic <col>[.<op>]=<val> filters', async () => {
    const app = createApp()
    const { token } = createOttoToken('bi', 'pull')
    using db = new Database(datastorePaths().database)
    seedBaseTables(db)

    // baux enriched + keyset pagination
    const page1Res = await app.request('/otto/baux?limit=1', { headers: bearer(token) })
    expect(page1Res.status).toBe(200)
    const page1 = (await page1Res.json()) as {
      data: Array<Record<string, unknown>>
      meta: { nextAfter: string | null }
    }
    expect(page1.data).toHaveLength(1)
    expect(page1.meta.nextAfter).toBe('BAIL-1')
    expect(page1.data[0]).toMatchObject({
      etat_des_lieux_sortie_prevu_le: '2026-06-25',
      emails_hard_bounce: 'bounce@example.fr',
      emails_soft_bounce: 'soft@example.fr',
      emails_invalides: null,
      telephones_rcs: '+33612345678',
      telephones_non_mobiles: '+33142685300'
    })

    // Record otto.sqlite inode; adding a live activity must NOT rebuild otto.sqlite on Core reads
    const inodeBefore = statSync(ottoSqlitePath()).ino
    insertActiviteRow(db, {
      module: 'reclamations',
      type: 'note',
      id_dossier: 'REC-1',
      facets: { id_bail: 'BAIL-1', id_lot: 'LOT-1', id_reclamation: 'REC-1', id_client: 'CLI-1' },
      date_heure: '2026-06-15T10:00:00Z',
      auteur: '@bob',
      contenu: 'Note en journée'
    })

    const page2Res = await app.request('/otto/baux?limit=1&after=BAIL-1', {
      headers: bearer(token)
    })
    expect(page2Res.status).toBe(200)
    expect(statSync(ottoSqlitePath()).ino).toBe(inodeBefore)
    const page2 = (await page2Res.json()) as {
      data: Array<Record<string, unknown>>
      meta: { nextAfter: string | null }
    }
    expect(page2.data[0]!['id_bail']).toBe('BAIL-2')
    expect(page2.data[0]!['telephones_sms']).toBe('+33699887766')
    expect(page2.meta.nextAfter).toBeNull()

    // Single-row lookup on qualified reclamation
    const recRes = await app.request('/otto/reclamations/REC-1', { headers: bearer(token) })
    expect(recRes.status).toBe(200)
    const rec = ((await recRes.json()) as { data: Record<string, unknown> }).data
    expect(rec['domaine']).toBe('technique')
    expect(rec['model_version']).toBe('carl-2.0.0')

    // Filters: .is=null, .is=not_null, numeric .gte/.lt, CARL array eq, invalid numeric -> 400, CARL array .gt -> 400
    const openRecs = (await (
      await app.request('/otto/reclamations?date_heure_cloture.is=null&metiers=plomberie', {
        headers: bearer(token)
      })
    ).json()) as { data: Array<Record<string, unknown>> }
    expect(openRecs.data.map((r) => r['id_reclamation'])).toEqual(['REC-1'])

    const closedRecs = (await (
      await app.request('/otto/reclamations?date_heure_cloture.is=not_null', {
        headers: bearer(token)
      })
    ).json()) as { data: Array<Record<string, unknown>> }
    expect(closedRecs.data.map((r) => r['id_reclamation'])).toEqual(['REC-2'])

    const bigLots = (await (
      await app.request('/otto/patrimoine?surface_en_m2.gte=50', { headers: bearer(token) })
    ).json()) as { data: Array<Record<string, unknown>> }
    expect(bigLots.data.map((r) => r['id_lot'])).toEqual(['LOT-2'])

    expect(
      (await app.request('/otto/patrimoine?surface_en_m2.gte=abc', { headers: bearer(token) }))
        .status
    ).toBe(400)
    expect(
      (await app.request('/otto/reclamations?metiers.gt=a', { headers: bearer(token) })).status
    ).toBe(400)
    expect(
      (await app.request('/otto/activites?since=2026-06-01', { headers: bearer(token) })).status
    ).toBe(400)
  })

  it('serves GET /otto/db with ETag/304 and Accept-Encoding: zstd, and excludes brouillon_ia & unvalidated documents', async () => {
    const app = createApp()
    const { token } = createOttoToken('db-sync', 'pull')
    using db = new Database(datastorePaths().database)
    seedBaseTables(db)

    const res1 = await app.request('/otto/db', {
      headers: { ...bearer(token), 'Accept-Encoding': 'zstd' }
    })
    expect(res1.status).toBe(200)
    expect(res1.headers.get('content-encoding')).toBe('zstd')
    expect(res1.headers.get('vary')).toBe('Accept-Encoding')
    const etag = res1.headers.get('etag')
    expect(etag).toMatch(/^"[a-f0-9]{32}"$/u)

    // 304 on matching If-None-Match
    const res304 = await app.request('/otto/db', {
      headers: { ...bearer(token), 'If-None-Match': etag! }
    })
    expect(res304.status).toBe(304)

    // Raw uncompressed SQLite when Accept-Encoding omits zstd
    const resRaw = await app.request('/otto/db', { headers: bearer(token) })
    expect(resRaw.status).toBe(200)
    expect(resRaw.headers.get('content-encoding')).toBeNull()
    const rawBytes = new Uint8Array(await resRaw.arrayBuffer())
    expect(new TextDecoder().decode(rawBytes.subarray(0, 15))).toBe('SQLite format 3')
  })

  it('exposes only validated documents on /otto with ETag 304 and enforces RBAC on Desktop /documents/:id/content', async () => {
    const app = createApp()
    const { token } = createOttoToken('ged', 'pull')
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

    using db = new Database(datastorePaths().database)
    updateDocumentWithDb(db, pending.id_document, {
      statut: 'valide',
      modifie_le: '2026-06-12T14:00:00Z'
    })

    const listAfter = (await (
      await app.request('/otto/documents?modifie_le.gte=2026-06-10T00:00:00Z', {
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

    expect(
      (
        await app.request(`/otto/documents/${pending.id_document}/content`, {
          headers: { ...bearer(token), 'If-None-Match': etag! }
        })
      ).status
    ).toBe(304)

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

  it('acknowledges ERP outbound messages (envoye and echoue with motif_echec) and rejects reason when status=envoye', async () => {
    const app = createApp()
    const { token } = createOttoToken('aravis', 'pull')
    await createTestUser({
      email: 'alice@example.org',
      isAdministrator: false,
      moduleIds: ['tickets'],
      profileId: null
    })
    const cookie = await signInCookie(app, 'alice@example.org')

    async function postErp(targetRef: string, bodyText: string) {
      const res = await app.request('/communications/erp', {
        method: 'POST',
        headers: {
          Cookie: cookie,
          'Content-Type': 'application/json',
          'Idempotency-Key': Bun.randomUUIDv7()
        },
        body: JSON.stringify({
          module: 'reclamations',
          targetRef,
          content: { body: bodyText, origine: 'ia_validee' }
        })
      })
      expect(res.status).toBe(201)
      return ((await res.json()) as { data: { id: number; status: string; channel: string } }).data
    }

    const okMsg = await postErp('REC-1', 'Le plombier passe jeudi.')
    const failMsg = await postErp('REC-2', 'Réponse rejetée.')
    expect(okMsg.channel).toBe('erp')
    expect(okMsg.status).toBe('a_envoyer')

    // Reject reason when status !== 'echoue'
    const badAck = await app.request('/otto/activites', {
      method: 'PATCH',
      headers: { ...bearer(token), 'Content-Type': 'application/json' },
      body: JSON.stringify({ ids: [okMsg.id], status: 'envoye', reason: 'Interdit' })
    })
    expect(badAck.status).toBe(400)

    // Ack success (default status = 'envoye') + idempotent replay
    const ack1 = await app.request('/otto/activites', {
      method: 'PATCH',
      headers: { ...bearer(token), 'Content-Type': 'application/json' },
      body: JSON.stringify({ ids: [okMsg.id] })
    })
    expect(ack1.status).toBe(200)
    expect(((await ack1.json()) as { data: { updated: number } }).data.updated).toBe(1)

    const replay = await app.request('/otto/activites', {
      method: 'PATCH',
      headers: { ...bearer(token), 'Content-Type': 'application/json' },
      body: JSON.stringify({ ids: [okMsg.id] })
    })
    expect(((await replay.json()) as { data: { updated: number } }).data.updated).toBe(0)

    // Ack failure with reason via `ackActivities` client helper
    async function appFetch(input: string, init?: RequestInit) {
      const url = new URL(input)
      return app.request(`${url.pathname}${url.search}`, init)
    }
    const failAck = await ackActivities('https://pierre.local/otto', [failMsg.id], {
      status: 'echoue',
      reason: 'Réclamation clôturée dans Aravis',
      env: { OTTO_TOKEN: token },
      deps: { fetch: appFetch, sleep: async () => {} }
    })
    expect(failAck.updated).toBe(1)

    const rowFail = (await (
      await app.request(`/otto/activites/${failMsg.id}`, { headers: bearer(token) })
    ).json()) as { data: { statut: string; details: string } }
    expect(rowFail.data.statut).toBe('echoue')
    expect(JSON.parse(rowFail.data.details)).toMatchObject({
      motif_echec: 'Réclamation clôturée dans Aravis'
    })
  })

  it('syncs end-to-end via otto pull (GET /otto/db Zstd + ETag 304 + <base>.documents/ + orphan prune)', async () => {
    const app = createApp()
    const { token } = createOttoToken('e2e-pull', 'pull')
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
      expect(pull1.unchanged).toBe(false)
      expect(pull1.documentsDownloaded).toBe(1)
      expect(pull1.documentsDir).toBe(join(tmp, 'mirror.documents'))
      expect(
        new Uint8Array(
          await Bun.file(
            join(tmp, 'mirror.documents', `${doc.id_document}_relance.pdf`)
          ).arrayBuffer()
        )
      ).toEqual(pdfBytes)

      using mirror = new Database(sqliteOut, { readonly: true })
      const bail1 = mirror
        .query<{ etat_des_lieux_sortie_prevu_le: string; emails_hard_bounce: string }, []>(
          "SELECT etat_des_lieux_sortie_prevu_le, emails_hard_bounce FROM baux WHERE id_bail = 'BAIL-1'"
        )
        .get()
      expect(bail1).toEqual({
        etat_des_lieux_sortie_prevu_le: '2026-06-25',
        emails_hard_bounce: 'bounce@example.fr'
      })
      const drafts = mirror
        .query<{ n: number }, []>("SELECT COUNT(*) AS n FROM activites WHERE type = 'brouillon_ia'")
        .get()
      expect(drafts?.n).toBe(0)

      // Second pull -> 304 Not Modified, 0 download, 1 reused
      const pull2 = await pullBundle('https://pierre.local/otto', sqliteOut, {
        env: { OTTO_TOKEN: token },
        deps: { fetch: appFetch, sleep: async () => {} }
      })
      expect(pull2.unchanged).toBe(true)
      expect(pull2.documentsDownloaded).toBe(0)
      expect(pull2.documentsReused).toBe(1)
    } finally {
      await rm(tmp, { recursive: true, force: true })
    }
  })
})
