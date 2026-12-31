import { beforeEach, describe, expect, it } from 'bun:test'

import { generateCoreData } from '../../../../../../etl/demo'
import { DESKTOP_AGENT_ACTOR } from '../../../../../../shared/agent-identity'
import {
  DEFAULT_INSURANCE_CONFIG,
  type InsuranceCaseDetail,
  type InsuranceResponse
} from '../../../../../../shared/insurance'
import { createApp } from '../../../../../app'
import { insertActiviteRow, resolveActivityFacets } from '../../../../../utils/activities/rows'
import { closeReadonlyDatastore, openDatastore } from '../../../../../utils/datastore-db'
import { ensureDatastoreIndexes } from '../../../../../utils/datastore-indexes'
import { storeDocumentWithDb } from '../../../../../utils/documents'
import { deleteAllUsers } from '../../../../../utils/handle-user'
import { currentCivilDate } from '../../../../../utils/relocation/change-policy'
import { timezone, writeSetup } from '../../../../../utils/setup-store'
import { withTestDatastore } from '../../../../helpers/with-test-datastore'
import { seedInstanceSetup } from '../../../../seed-setup'
import { createTestUser } from '../../../../test-user'

const app = createApp()

async function signInCookie(email: string): Promise<string> {
  const res = await app.request('/auth/sign-in/email', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email, password: 'test-password-123' })
  })
  expect(res.status).toBe(200)
  return (res.headers.get('set-cookie') ?? '').split(';')[0] ?? ''
}

withTestDatastore('insurance_routes', {
  afterInit: () => seedInstanceSetup(),
  beforeCleanup: async () => {
    await deleteAllUsers()
  }
})

let insuranceCookie = ''
let noAccessCookie = ''

beforeEach(async () => {
  closeReadonlyDatastore()
  await deleteAllUsers()
  using db = openDatastore()
  for (const table of ['patrimoine', 'communes', 'baux']) {
    db.run(`DROP TABLE IF EXISTS "${table}"`)
  }
  db.run('DELETE FROM documents')
  db.run('DELETE FROM activites')
  db.run(
    "DELETE FROM settings WHERE key IN ('insurance', 'insurance/messages', 'insurance/AGENTS.md')"
  )

  db.run(`CREATE TABLE communes (code_commune_insee TEXT PRIMARY KEY, nom_commune TEXT)`)
  db.run(`CREATE TABLE patrimoine (
    id_lot TEXT PRIMARY KEY,
    id_bail_occupant TEXT,
    statut_patrimonial TEXT,
    nature_du_lot TEXT,
    code_commune_insee TEXT,
    adresse_voie TEXT,
    gestion_hierarchie TEXT
  )`)
  db.run(`CREATE TABLE baux (
    id_bail TEXT PRIMARY KEY,
    id_client TEXT,
    id_lot_principal TEXT,
    noms_titulaires TEXT,
    emails_titulaires TEXT,
    telephones_titulaires TEXT,
    debut_bail_le TEXT,
    echeance_assurance_habitation_le TEXT,
    liberation_physique_le TEXT
  )`)

  const today = currentCivilDate(timezone())
  const demo = generateCoreData(today)
  db.transaction(() => {
    const insCommune = db.prepare('INSERT INTO communes VALUES (?, ?)')
    for (const row of demo.communes) {
      insCommune.run(row['code_commune_insee'] ?? '', row['nom_commune'] ?? '')
    }
    const insPat = db.prepare('INSERT INTO patrimoine VALUES (?, ?, ?, ?, ?, ?, ?)')
    for (const row of demo.patrimoine) {
      insPat.run(
        row['id_lot'] ?? '',
        row['id_bail_occupant'] || null,
        row['statut_patrimonial'] || null,
        row['nature_du_lot'] || null,
        row['code_commune_insee'] || null,
        row['adresse_voie'] || null,
        row['gestion_hierarchie'] || null
      )
    }
    const insBail = db.prepare('INSERT INTO baux VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)')
    for (const row of demo.baux) {
      insBail.run(
        row['id_bail'] ?? '',
        row['id_client'] || null,
        row['id_lot_principal'] || null,
        row['noms_titulaires'] || null,
        row['emails_titulaires'] || null,
        row['telephones_titulaires'] || null,
        row['debut_bail_le'] || null,
        row['echeance_assurance_habitation_le'] || null,
        row['liberation_physique_le'] || null
      )
    }
  })()
  ensureDatastoreIndexes(db)

  await createTestUser({
    email: 'assur@example.org',
    isAdministrator: false,
    moduleIds: ['insurance'],
    profileId: null
  })
  await createTestUser({
    email: 'tickets@example.org',
    isAdministrator: false,
    moduleIds: ['tickets'],
    profileId: null
  })
  insuranceCookie = await signInCookie('assur@example.org')
  noAccessCookie = await signInCookie('tickets@example.org')
})

function seedInsuranceTestCases(today: string): {
  pendingId: string
  pendingDocId: string
  inProgressId: string
} {
  using db = openDatastore()
  const rows = db
    .query<{ id_bail: string; echeance: string | null }, []>(
      `SELECT b.id_bail, b.echeance_assurance_habitation_le AS echeance
       FROM baux b
       JOIN patrimoine p ON p.id_lot = b.id_lot_principal
       WHERE p.id_bail_occupant = b.id_bail
         AND p.nature_du_lot = 'logement'
         AND b.liberation_physique_le IS NULL
         AND (
           trim(coalesce(b.emails_titulaires, '')) != ''
           OR b.telephones_titulaires LIKE '%+336%'
           OR b.telephones_titulaires LIKE '%+337%'
         )
       ORDER BY b.id_bail ASC`
    )
    .all()

  const pending = rows.find((r) => r.echeance !== null && r.echeance >= today)!
  const inProgress = rows.find(
    (r) => r.id_bail !== pending.id_bail && r.echeance !== null && r.echeance >= today
  )!
  const renewedAuto = rows.find(
    (r) => r.id_bail !== pending.id_bail && r.id_bail !== inProgress.id_bail && r.echeance !== null
  )!
  const renewedHuman = rows.find(
    (r) =>
      r.id_bail !== pending.id_bail &&
      r.id_bail !== inProgress.id_bail &&
      r.id_bail !== renewedAuto.id_bail &&
      r.echeance !== null
  )!

  const seededAt = new Date(Date.now() - 60_000).toISOString().replace(/\.\d{3}Z$/, 'Z')
  const pendingDocId = Bun.randomUUIDv7()
  db.transaction(() => {
    const facets = resolveActivityFacets(db, 'assurances', pending.id_bail)
    const pendingAct = insertActiviteRow(db, {
      module: 'assurances',
      type: 'attestation_assurance',
      id_dossier: pending.id_bail,
      facets,
      date_heure: seededAt,
      auteur: DESKTOP_AGENT_ACTOR,
      statut: 'a_valider',
      objet: 'Analyse PÉPIN — MAIF',
      contenu: 'Arbitrage gestionnaire demandé.',
      details: {
        id_document: pendingDocId,
        source: 'pepin',
        assureur: 'MAIF',
        couverture_debut_le: today,
        couverture_fin_le: '2027-12-01',
        confiance: 0.88,
        controles: [{ cle: 'titulaire', libelle: 'Nom abrégé', statut: 'warn' }]
      },
      technique: {
        attestation: {
          attendu: {
            titulaire: 'Locataire Test',
            adresse: '1 rue Test',
            echeance: today
          },
          lu: { titulaire: 'Locataire T.', assureur: 'MAIF' },
          motif: null
        }
      }
    })
    storeDocumentWithDb(db, {
      id_document: pendingDocId,
      module: 'assurances',
      type: 'attestation_assurance',
      id_dossier: pending.id_bail,
      id_bail: facets.id_bail,
      id_lot: facets.id_lot,
      id_client: facets.id_client,
      id_activite: pendingAct.id_activite,
      statut: 'a_verifier',
      auteur: DESKTOP_AGENT_ACTOR,
      nom_fichier: 'attestation-test.pdf',
      type_mime: 'application/pdf',
      date_heure: seededAt,
      contenu: new TextEncoder().encode('%PDF-1.4\n%test\n')
    })

    insertActiviteRow(db, {
      module: 'assurances',
      type: 'message_sortant',
      id_dossier: inProgress.id_bail,
      facets: resolveActivityFacets(db, 'assurances', inProgress.id_bail),
      date_heure: `${today}T08:00:00Z`,
      auteur: DESKTOP_AGENT_ACTOR,
      canal: 'email',
      statut: 'distribue',
      objet: 'Renouvellement assurance',
      contenu: 'Demande initiale.',
      details: { destinataire: 'locataire', action: 'email_1' }
    })

    for (const [lease, source, author] of [
      [renewedAuto, 'pepin', DESKTOP_AGENT_ACTOR],
      [renewedHuman, 'humain', '@assur']
    ] as const) {
      insertActiviteRow(db, {
        module: 'assurances',
        type: 'attestation_assurance',
        id_dossier: lease.id_bail,
        facets: resolveActivityFacets(db, 'assurances', lease.id_bail),
        date_heure: `${today}T10:00:00Z`,
        auteur: author,
        statut: 'valide',
        objet: 'Attestation validée',
        contenu: 'Conforme.',
        details: {
          source,
          assureur: 'Allianz',
          couverture_debut_le: today,
          couverture_fin_le: '2027-12-01',
          controles: [{ cle: 'nature_document', libelle: 'Conforme', statut: 'pass' }]
        }
      })
    }
  })()

  return { pendingId: pending.id_bail, pendingDocId, inProgressId: inProgress.id_bail }
}

describe('insurance routes, PDF streaming & timeline projection', () => {
  it('enforces RBAC, never auto-seeds on read, and classifies/sorts cases accurately', async () => {
    expect((await app.request('/insurance')).status).toBe(401)
    expect((await app.request('/insurance', { headers: { Cookie: noAccessCookie } })).status).toBe(
      403
    )

    // Without activities, read stays purely read-only (zero auto-seeded attestations)
    const emptyRes = await app.request('/insurance', {
      headers: { Cookie: insuranceCookie }
    })
    expect(emptyRes.status).toBe(200)
    const emptyBody = (await emptyRes.json()) as { data: InsuranceResponse }
    expect(emptyBody.data.enabled).toBe(true)
    expect(emptyBody.data.windowDays).toBe(40)
    expect(emptyBody.data.cases.some((row) => row.statut === 'a_valider')).toBe(false)
    expect(emptyBody.data.cases.some((row) => row.statut === 'renouvele_auto')).toBe(false)

    // With explicit activities, all statuses and signed jours_expiration are projected and sorted
    seedInsuranceTestCases(currentCivilDate(timezone()))
    const res = await app.request('/insurance', {
      headers: { Cookie: insuranceCookie }
    })
    expect(res.status).toBe(200)
    const body = (await res.json()) as { data: InsuranceResponse }
    const statuses = new Set(body.data.cases.map((row) => row.statut))
    expect(statuses.has('a_valider')).toBe(true)
    expect(statuses.has('coordonnees_a_corriger')).toBe(true)
    expect(statuses.has('en_cours')).toBe(true)
    expect(statuses.has('renouvele_humain')).toBe(true)
    expect(statuses.has('renouvele_auto')).toBe(true)

    const enCours = body.data.cases.filter((row) => row.statut === 'en_cours')
    expect(enCours.some((row) => row.jours_expiration !== null && row.jours_expiration > 0)).toBe(
      true
    )
    expect(enCours.some((row) => row.jours_expiration !== null && row.jours_expiration < 0)).toBe(
      true
    )
    expect(enCours.some((row) => row.jours_expiration === null)).toBe(true)

    expect(body.data.cases[0]?.statut).toBe('a_valider')
    expect(body.data.cases[body.data.cases.length - 1]?.statut).toBe('renouvele_auto')
  })

  it('streams stored PDFs inline from unified documents store with RBAC and rejects unknown ids', async () => {
    const { pendingDocId } = seedInsuranceTestCases(currentCivilDate(timezone()))

    const res = await app.request(`/documents/${pendingDocId}/content`, {
      headers: { Cookie: insuranceCookie }
    })
    expect(res.status).toBe(200)
    expect(res.headers.get('content-type')).toBe('application/pdf')
    expect(res.headers.get('content-disposition')).toContain('inline;')
    expect(res.headers.get('x-content-type-options')).toBe('nosniff')
    const bytes = new Uint8Array(await res.arrayBuffer())
    expect(new TextDecoder().decode(bytes.slice(0, 5))).toBe('%PDF-')

    const forbidden = await app.request(`/documents/${pendingDocId}/content`, {
      headers: { Cookie: noAccessCookie }
    })
    expect(forbidden.status).toBe(403)

    const missing = await app.request('/documents/unknown-file/content', {
      headers: { Cookie: insuranceCookie }
    })
    expect(missing.status).toBe(404)
  })

  it('runs configured decisions (on_validate / on_reject: notify, resume_workflow, create_task), updates documents in place, projects attestation on /activities and 0-PII on /timeline', async () => {
    const { pendingId, pendingDocId, inProgressId } = seedInsuranceTestCases(
      currentCivilDate(timezone())
    )
    await writeSetup(
      'insurance',
      new TextEncoder().encode(
        JSON.stringify({
          ...DEFAULT_INSURANCE_CONFIG,
          decisions: {
            on_validate: {
              message_action: 'validation',
              create_task: 'Mettre à jour l’ERP'
            },
            on_reject: {
              message_action: 'refus',
              resume_workflow: true,
              create_task: 'Appeler le locataire'
            }
          }
        })
      )
    )

    const listRes = await app.request('/insurance', {
      headers: { Cookie: insuranceCookie }
    })
    const listBody = (await listRes.json()) as { data: InsuranceResponse }
    const pending = listBody.data.cases.find((row) => row.id_bail === pendingId)!
    const inProgress = listBody.data.cases.find((row) => row.id_bail === inProgressId)!

    // GET /activities exposes attestation analysis for TimelineAttestationEnvelope
    const actRes = await app.request(
      `/activities?module=assurances&targetRef=${encodeURIComponent(pending.id_bail)}`,
      { headers: { Cookie: insuranceCookie } }
    )
    expect(actRes.status).toBe(200)
    const actBody = (await actRes.json()) as {
      data: Array<{
        type: string
        attestation?: { attendu?: { titulaire: string } } | null
      }>
    }
    const pepinActivity = actBody.data.find((a) => a.type === 'attestation_assurance')
    expect(pepinActivity?.attestation?.attendu?.titulaire).toBeTruthy()

    // Validate -> renouvele_humain + simulated message + configured task
    const validateRes = await app.request(`/insurance/${pending.id_bail}/decision`, {
      method: 'POST',
      headers: {
        Cookie: insuranceCookie,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({
        decision: 'valide',
        assureur: 'MAIF',
        couverture_debut_le: '2026-12-01',
        couverture_fin_le: '2027-12-01'
      })
    })
    expect(validateRes.status).toBe(200)
    const validated = ((await validateRes.json()) as { data: InsuranceCaseDetail }).data
    expect(validated.statut).toBe('renouvele_humain')
    expect(validated.assureur).toBe('MAIF')
    expect(validated.id_document).toBe(pendingDocId)

    // Document row updated in place (zero byte copy, statut promoted to valide)
    {
      using db = openDatastore({ readonly: true })
      const docs = db
        .query<{ id_document: string; statut: string; id_activite: number | null }, [string]>(
          "SELECT id_document, statut, id_activite FROM documents WHERE module = 'assurances' AND id_dossier = ?"
        )
        .all(pending.id_bail)
      expect(docs).toHaveLength(1)
      expect(docs[0]?.id_document).toBe(pendingDocId)
      expect(docs[0]?.statut).toBe('valide')
      expect(docs[0]?.id_activite).toBe(validated.attestation?.id_activite ?? null)
    }

    // Reopen -> a_valider (document back to a_verifier), pause it, then reject -> resumes workflow + creates reject task
    await app.request(`/insurance/${pending.id_bail}/decision`, {
      method: 'POST',
      headers: { Cookie: insuranceCookie, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        decision: 'rouvert',
        motif: 'Vérification complémentaire'
      })
    })
    {
      using db = openDatastore({ readonly: true })
      const reopenedDoc = db
        .query<{ statut: string }, [string]>('SELECT statut FROM documents WHERE id_document = ?')
        .get(pendingDocId)
      expect(reopenedDoc?.statut).toBe('a_verifier')
    }
    await app.request('/activities', {
      method: 'POST',
      headers: { Cookie: insuranceCookie, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        module: 'assurances',
        targetRef: pending.id_bail,
        type: 'changement',
        field: 'pause',
        after: 'oui'
      })
    })
    const rejectRes = await app.request(`/insurance/${pending.id_bail}/decision`, {
      method: 'POST',
      headers: {
        Cookie: insuranceCookie,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({
        decision: 'rejete',
        motif: 'Document expiré'
      })
    })
    expect(rejectRes.status).toBe(200)
    const rejected = ((await rejectRes.json()) as { data: InsuranceCaseDetail }).data
    expect(rejected.statut).toBe('en_cours')
    expect(rejected.en_pause).toBe(false)
    {
      using db = openDatastore({ readonly: true })
      const rejectedDoc = db
        .query<{ statut: string }, [string]>('SELECT statut FROM documents WHERE id_document = ?')
        .get(pendingDocId)
      expect(rejectedDoc?.statut).toBe('rejete')
    }

    // Verify configured tasks & simulated notifications were recorded in activites
    const postActs = (
      (await (
        await app.request(
          `/activities?module=assurances&targetRef=${encodeURIComponent(pending.id_bail)}`,
          { headers: { Cookie: insuranceCookie } }
        )
      ).json()) as { data: Array<{ type: string; subject?: string | null }> }
    ).data
    expect(postActs.some((a) => a.type === 'tache' && a.subject === 'Mettre à jour l’ERP')).toBe(
      true
    )
    expect(postActs.some((a) => a.type === 'tache' && a.subject === 'Appeler le locataire')).toBe(
      true
    )

    // Simulated contact updates workflow stage
    const contactRes = await app.request(`/insurance/${inProgress.id_bail}/contact`, {
      method: 'POST',
      headers: {
        Cookie: insuranceCookie,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({
        channel: 'rcs',
        action: 'rcs_2',
        body: 'Bonjour, merci de nous transmettre votre attestation MRH.'
      })
    })
    expect(contactRes.status).toBe(200)
    const contactData = ((await contactRes.json()) as { data: { caseDetail: InsuranceCaseDetail } })
      .data
    expect(contactData.caseDetail.workflow.derniere?.code).toBe('RCS 2')
    expect(contactData.caseDetail.workflow.prochaine?.code).toBe('COURRIER')

    // GET /timeline projects attestation_assurance (0 PII)
    const tlRes = await app.request(`/timeline?id_bail=${encodeURIComponent(pending.id_bail)}`, {
      headers: { Cookie: insuranceCookie }
    })
    expect(tlRes.status).toBe(200)
    const tlBody = (await tlRes.json()) as {
      evenements: Array<{ type: string; statut?: string; attendu?: unknown }>
    }
    const attestations = tlBody.evenements.filter((ev) => ev.type === 'attestation_assurance')
    expect(attestations.length).toBeGreaterThanOrEqual(3)
    expect(attestations.every((ev) => ev.attendu === undefined)).toBe(true)
  })
})
