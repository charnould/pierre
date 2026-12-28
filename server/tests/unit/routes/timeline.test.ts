import { beforeEach, describe, expect, it } from 'bun:test'
import { existsSync, readFileSync, statSync } from 'node:fs'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import type { TimelineResponse } from '../../../../shared/timeline'
import { createApp } from '../../../app'
import { parseTimelineQuery } from '../../../routes/timeline'
import { resolveWorkflowTimelineGrant } from '../../../routes/workflows/generate'
import { closeReadonlyDatastore, openDatastore } from '../../../utils/datastore-db'
import { ensureDatastoreIndexes } from '../../../utils/datastore-indexes'
import { deleteAllUsers } from '../../../utils/handle-user'
import {
  acquireVm,
  type AcquireVmDependencies,
  destroyVm,
  MAX_TIMELINE_CALLS_PER_VM,
  releaseVm,
  VM_TOKEN_FILENAME
} from '../../../utils/vm-registry'
import { withTestDatastore } from '../../helpers/with-test-datastore'
import { seedInstanceSetup } from '../../seed-setup'
import { createTestUser } from '../../test-user'

const app = createApp()

async function signInCookie(email: string): Promise<string> {
  const res = await app.request('/auth/sign-in/email', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email, password: 'test-password-123' })
  })
  expect(res.status).toBe(200)
  const cookie = (res.headers.get('set-cookie') ?? '').split(';')[0] ?? ''
  expect(cookie).toContain('=')
  return cookie
}

withTestDatastore('timeline_routes', {
  afterInit: () => seedInstanceSetup(),
  beforeCleanup: async () => {
    await deleteAllUsers()
  }
})

let repaymentCookie = ''
let ticketsOnlyCookie = ''

beforeEach(async () => {
  closeReadonlyDatastore()
  await deleteAllUsers()
  using db = openDatastore()
  for (const table of [
    'patrimoine',
    'communes',
    'baux',
    'candidatures',
    'prestations_travaux',
    'reclamations',
    'ecritures_locataires'
  ]) {
    db.run(`DROP TABLE IF EXISTS "${table}"`)
  }
  db.run('DELETE FROM activites')

  db.run(`CREATE TABLE patrimoine (
    id_lot TEXT PRIMARY KEY,
    id_bail_occupant TEXT,
    nature_du_lot TEXT,
    statut_patrimonial TEXT,
    loyer_mensuel_hors_charges_en_euros REAL,
    charges_mensuelles_en_euros REAL
  )`)
  db.run(`CREATE TABLE baux (
    id_bail TEXT PRIMARY KEY,
    id_client TEXT,
    id_lot_principal TEXT,
    debut_bail_le TEXT
  )`)
  db.run(`CREATE TABLE reclamations (
    id_reclamation TEXT PRIMARY KEY,
    id_bail TEXT,
    id_lot TEXT,
    date_heure_creation TEXT,
    message_initial TEXT
  )`)
  db.run(`CREATE TABLE ecritures_locataires (
    id_ecriture TEXT PRIMARY KEY,
    id_bail TEXT,
    exigible_le TEXT,
    variation_dette_ttc_en_euros REAL,
    categorie_ecriture TEXT
  )`)
  ensureDatastoreIndexes(db)

  db.run(
    `INSERT INTO patrimoine (id_lot, id_bail_occupant, nature_du_lot, statut_patrimonial, loyer_mensuel_hors_charges_en_euros, charges_mensuelles_en_euros)
     VALUES ('LOT-100', 'BAIL-100', 'logement', 'en_exploitation', 450, 100)`
  )
  db.run(
    `INSERT INTO baux (id_bail, id_client, id_lot_principal, debut_bail_le)
     VALUES ('BAIL-100', 'CLI-100', 'LOT-100', '2023-02-01')`
  )
  db.run(
    `INSERT INTO baux (id_bail, id_client, id_lot_principal, debut_bail_le)
     VALUES ('BAIL-101', 'CLI-100', 'LOT-101', '2021-01-01')`
  )
  db.run(
    `INSERT INTO reclamations (id_reclamation, id_bail, id_lot, date_heure_creation, message_initial)
     VALUES ('REC-1', 'BAIL-100', 'LOT-100', '2026-01-12T08:00:00Z', 'Fuite évier'),
            ('REC-COMMUN', NULL, NULL, '2026-01-13T09:00:00Z', 'Lumière cage escalier')`
  )
  db.run(
    `INSERT INTO ecritures_locataires (id_ecriture, id_bail, exigible_le, variation_dette_ttc_en_euros, categorie_ecriture)
     VALUES ('ECR-1', 'BAIL-100', '2026-01-05', 550, 'frais')`
  )
  db.run(
    `INSERT INTO ecritures_locataires (id_ecriture, id_bail, exigible_le, variation_dette_ttc_en_euros, categorie_ecriture)
     VALUES ('ECR-2', 'BAIL-101', '2025-12-01', 120, 'loyer_principal')`
  )
  db.run(
    `INSERT INTO activites (
       module, type, id_dossier, id_bail, id_lot, date_heure, modifie_le, echeance_le, auteur, statut, objet, contenu, details
     ) VALUES
       ('impayes', 'note', 'BAIL-100', 'BAIL-100', 'LOT-100', '2026-01-10T10:00:00Z', '2026-01-10T10:00:00Z', NULL, '@rep', NULL, NULL, 'Note impayés', NULL),
       ('impayes', 'tache', 'BAIL-100', 'BAIL-100', 'LOT-100', '2026-01-11T10:00:00Z', '2026-01-11T10:00:00Z', '2026-01-20', '@rep', 'ouvert', 'Relance impayés', NULL, '{"assignes":["@rep"]}'),
       ('reclamations', 'note', 'REC-1', 'BAIL-100', 'LOT-100', '2026-01-12T10:00:00Z', '2026-01-12T10:00:00Z', NULL, '@tic', NULL, NULL, 'Note ticket', NULL),
       ('reclamations', 'note', 'REC-COMMUN', NULL, NULL, '2026-01-13T10:00:00Z', '2026-01-13T10:00:00Z', NULL, '@tic', NULL, NULL, 'Note parties communes', NULL)`
  )

  await createTestUser({
    email: 'rep@example.org',
    isAdministrator: false,
    moduleIds: ['repayment', 'tickets'],
    chatbotIds: ['default']
  })
  await createTestUser({
    email: 'tic@example.org',
    isAdministrator: false,
    moduleIds: ['tickets'],
    chatbotIds: ['default']
  })
  repaymentCookie = await signInCookie('rep@example.org')
  ticketsOnlyCookie = await signInCookie('tic@example.org')
})

describe('parseTimelineQuery', () => {
  it('validates anchors (id_bail, id_reclamation, id_lot), comptes, and depuis strictly', () => {
    expect(parseTimelineQuery(new URLSearchParams('id_bail=%20BAIL-1%20'))).toEqual({
      ok: true,
      anchor: { type: 'bail', id: 'BAIL-1' }
    })
    expect(parseTimelineQuery(new URLSearchParams('id_reclamation=REC-1&comptes=0'))).toEqual({
      ok: true,
      anchor: { type: 'reclamation', id: 'REC-1' },
      comptes: '0'
    })
    expect(
      parseTimelineQuery(new URLSearchParams('id_lot=LOT-1&comptes=1&depuis=2026-01-01'))
    ).toEqual({
      ok: true,
      anchor: { type: 'lot', id: 'LOT-1' },
      comptes: '1',
      depuis: '2026-01-01'
    })

    expect(parseTimelineQuery(new URLSearchParams('')).ok).toBe(false)
    expect(parseTimelineQuery(new URLSearchParams('id_bail=%20%20')).ok).toBe(false)
    expect(parseTimelineQuery(new URLSearchParams(`id_bail=${'A'.repeat(257)}`)).ok).toBe(false)
    expect(parseTimelineQuery(new URLSearchParams('id_bail=A&id_bail=B')).ok).toBe(false)
    expect(parseTimelineQuery(new URLSearchParams('id_bail=A&id_lot=L1')).ok).toBe(false)
    expect(parseTimelineQuery(new URLSearchParams('id_bail=A&ledger=1')).ok).toBe(false)
    expect(parseTimelineQuery(new URLSearchParams('id_bail=A&comptes=true')).ok).toBe(false)
    expect(parseTimelineQuery(new URLSearchParams('id_bail=A&depuis=2026-02-30')).ok).toBe(false)
    expect(parseTimelineQuery(new URLSearchParams('id_bail=A&extra=1')).ok).toBe(false)
  })
})

describe('GET /timeline', () => {
  it('returns 401 when unauthenticated', async () => {
    const res = await app.request('/timeline?id_bail=BAIL-100')
    expect(res.status).toBe(401)
  })

  it('returns 400 invalid_query on missing, empty, duplicate, unknown, or invalid parameters', async () => {
    for (const qs of [
      '',
      '?id_bail=   ',
      `?id_bail=${'X'.repeat(257)}`,
      '?id_bail=A&id_bail=B',
      '?id_bail=BAIL-100&id_lot=LOT-100',
      '?id_bail=BAIL-100&comptes=2',
      '?id_bail=BAIL-100&comptes=1&comptes=0',
      '?id_bail=BAIL-100&depuis=invalid',
      '?id_bail=BAIL-100&ledger=1',
      '?id_bail=BAIL-100&foo=bar'
    ]) {
      const res = await app.request(`/timeline${qs}`, {
        headers: { Cookie: repaymentCookie }
      })
      expect(res.status).toBe(400)
      const body = (await res.json()) as {
        error: { code: string; message: string }
      }
      expect(body.error.code).toBe('invalid_query')
    }
  })

  it('returns strict JSON with Cache-Control: private, no-store, enforces RBAC, supports 3 anchors and returns 404 on unknown target', async () => {
    // 1. Repayment user, default comptes -> finances included + impayes & reclamations activities
    const resRep = await app.request('/timeline?id_bail=BAIL-100', {
      headers: { Cookie: repaymentCookie }
    })
    expect(resRep.status).toBe(200)
    expect(resRep.headers.get('content-type')).toContain('application/json')
    expect(resRep.headers.get('cache-control')).toBe('private, no-store')
    const repBody = (await resRep.json()) as TimelineResponse
    expect(repBody.cible).toEqual({ type: 'bail', id: 'BAIL-100' })
    expect(repBody.lot?.id_lot).toBe('LOT-100')
    expect(repBody.bail?.finances?.solde_exigible_en_euros).toBe(550)
    expect(repBody.bail?.finances?.equivalent_mois_loyer).toBe(1)
    expect(repBody.autres_baux?.[0]?.solde_exigible_en_euros).toBe(120)
    expect(repBody.evenements.some((e) => e.type === 'compte.frais')).toBe(true)
    expect(repBody.evenements.filter((e) => e.type === 'note')).toHaveLength(2)
    expect(repBody.en_cours.taches).toHaveLength(1)

    // 2. Repayment user with comptes=0 -> finances omitted
    const resRepNoLedger = await app.request('/timeline?id_bail=BAIL-100&comptes=0', {
      headers: { Cookie: repaymentCookie }
    })
    expect(resRepNoLedger.status).toBe(200)
    const noLedgerBody = (await resRepNoLedger.json()) as TimelineResponse
    expect(noLedgerBody.bail?.finances).toBeUndefined()
    expect(noLedgerBody.autres_baux?.[0]?.solde_exigible_en_euros).toBeUndefined()
    expect(noLedgerBody.evenements.some((e) => e.type === 'compte.frais')).toBe(false)

    // 3. Tickets-only user requesting comptes=1 -> 200 without finances (never 403), impayes activities & tasks hidden
    const resTic = await app.request('/timeline?id_bail=BAIL-100&comptes=1', {
      headers: { Cookie: ticketsOnlyCookie }
    })
    expect(resTic.status).toBe(200)
    const ticBody = (await resTic.json()) as TimelineResponse
    expect(ticBody.bail?.id_client).toBe('CLI-100')
    expect(ticBody.bail?.finances).toBeUndefined()
    expect(ticBody.autres_baux).toHaveLength(1)
    expect(ticBody.autres_baux?.[0]?.solde_exigible_en_euros).toBeUndefined()
    expect(ticBody.evenements.some((e) => e.type === 'compte.frais')).toBe(false)
    expect(ticBody.evenements.filter((e) => e.type === 'note')).toHaveLength(1)
    expect(ticBody.evenements.find((e) => e.type === 'note')?.['contenu']).toBe('Note ticket')
    expect(ticBody.en_cours.taches).toHaveLength(0)

    // 4. Unknown id_bail -> 404 not_found
    const resUnknown = await app.request('/timeline?id_bail=DOES-NOT-EXIST', {
      headers: { Cookie: repaymentCookie }
    })
    expect(resUnknown.status).toBe(404)

    // 5. Common-area reclamation anchor (`id_bail IS NULL`) -> 200 without bail
    const resCommon = await app.request('/timeline?id_reclamation=REC-COMMUN', {
      headers: { Cookie: ticketsOnlyCookie }
    })
    expect(resCommon.status).toBe(200)
    const commonBody = (await resCommon.json()) as TimelineResponse
    expect(commonBody.cible).toEqual({ type: 'reclamation', id: 'REC-COMMUN' })
    expect(commonBody.bail).toBeUndefined()
    expect(commonBody.en_cours.reclamations[0]?.id_reclamation).toBe('REC-COMMUN')
    expect(commonBody.evenements.some((e) => e['contenu'] === 'Note parties communes')).toBe(true)

    // 6. Lot anchor -> 200 with lot & occupant bail
    const resLot = await app.request('/timeline?id_lot=LOT-100', {
      headers: { Cookie: repaymentCookie }
    })
    expect(resLot.status).toBe(200)
    const lotBody = (await resLot.json()) as TimelineResponse
    expect(lotBody.cible).toEqual({ type: 'lot', id: 'LOT-100' })
    expect(lotBody.lot?.id_lot).toBe('LOT-100')
    expect(lotBody.bail?.id_bail).toBe('BAIL-100')

    // 7. Desktop session attaches id_activite + supports id_client fallback
    const repNotes = repBody.evenements.filter((e) => e.type === 'note')
    expect(repNotes.map((e) => e.module ?? '').toSorted((a, b) => a.localeCompare(b))).toEqual([
      'impayes',
      'reclamations'
    ])
    expect(repNotes.every((e) => typeof e.id_activite === 'number' && e.id_activite > 0)).toBe(true)
    expect(typeof repBody.en_cours.taches[0]?.id_activite).toBe('number')

    const resByClient = await app.request('/timeline?id_client=CLI-100', {
      headers: { Cookie: repaymentCookie }
    })
    expect(resByClient.status).toBe(200)
    const clientBody = (await resByClient.json()) as TimelineResponse
    expect(clientBody.cible).toEqual({ type: 'bail', id: 'BAIL-100' })
    expect(clientBody.autres_baux?.map((l) => l.id_bail)).toEqual(['BAIL-101'])

    const resBothIds = await app.request('/timeline?id_bail=BAIL-100&id_client=CLI-100', {
      headers: { Cookie: repaymentCookie }
    })
    expect(resBothIds.status).toBe(400)
  })

  it('delegates unexpected database errors to app.onError (500 internal_error without SQL leak)', async () => {
    {
      using db = openDatastore()
      db.run('DROP TABLE baux')
      db.run('CREATE VIEW baux AS SELECT id_bail FROM missing_table_secret_name')
    }
    try {
      const res = await app.request('/timeline?id_bail=BAIL-100', {
        headers: { Cookie: repaymentCookie }
      })
      expect(res.status).toBe(500)
      const text = await res.text()
      expect(text).not.toContain('missing_table_secret_name')
      expect(text).not.toContain('SQLITE')
      expect(JSON.parse(text)).toEqual({
        error: { code: 'internal_error', message: 'Internal Server Error' }
      })
    } finally {
      using db = openDatastore()
      db.run('DROP VIEW IF EXISTS baux')
    }
  })
})

function mockVmDeps(slotWorkPath: string): AcquireVmDependencies {
  const client = {
    waitForReady: async () => {},
    dispose: () => {},
    sendCommand: async () => ({}),
    sendRaw: () => {},
    onEvent: () => () => {},
    onClose: () => () => {}
  } as never
  return {
    takePoolVm: () => undefined,
    activateHotPoolVm: async () => {
      throw new Error('unexpected hot pool call')
    },
    recyclePoolVm: async () => {},
    destroyColdMachine: async () => {},
    createClient: () => client,
    createInstance: async (convId, configId) =>
      ({
        name: `test-${convId}`,
        knowledgePath: join(tmpdir(), 'knowledge'),
        workspacePath: slotWorkPath,
        slotWorkPath,
        fromPool: false,
        piProcess: { kill() {} } as never,
        piClient: client,
        thinkingLevel: 'low',
        configId
      }) as never
  }
}

describe('GET /timeline VM Bearer capability', () => {
  it('rejects unknown or empty Bearer tokens with 401 before query validation, and rejects proxy headers with 403', async () => {
    for (const auth of ['Bearer', 'Bearer ', 'Bearer unknown-token']) {
      const res = await app.request('/timeline', {
        headers: { Authorization: auth }
      })
      expect(res.status).toBe(401)
    }

    for (const header of ['x-forwarded-for', 'forwarded', 'x-real-ip', 'via']) {
      const res = await app.request('/timeline?id_bail=BAIL-100', {
        headers: {
          Authorization: 'Bearer any-token',
          [header]: '203.0.113.10'
        }
      })
      expect(res.status).toBe(403)
    }
  })

  it('provisions a 0600 token file per VM, enforces anchor scope + RBAC + call cap, rotates on reuse, and revokes on destroy', async () => {
    const workDir = await mkdtemp(join(tmpdir(), 'pierre-timeline-vm-'))
    const convId = '0198f1a0-7b6c-7000-8000-000000000101'
    const tokenPath = join(workDir, VM_TOKEN_FILENAME)
    try {
      await acquireVm(convId, 'about', mockVmDeps(workDir), 'rep@example.com', {
        timeline: {
          allowedLeaseIds: new Set(['BAIL-100']),
          allowedReclamationIds: new Set(['REC-COMMUN']),
          allowLedger: true,
          allowedContexts: new Set(['impayes', 'reclamations'])
        }
      })
      releaseVm(convId)

      expect(existsSync(tokenPath)).toBe(true)
      expect(statSync(tokenPath).mode & 0o777).toBe(0o600)
      const token1 = readFileSync(tokenPath, 'utf8').trim()
      expect(token1.length).toBeGreaterThan(20)

      // Authorized lease with comptes=1 -> 200 with finances & activities, id_activite omitted on Bearer
      const okWithLedger = await app.request('/timeline?id_bail=BAIL-100&comptes=1', {
        headers: { Authorization: `Bearer ${token1}` }
      })
      expect(okWithLedger.status).toBe(200)
      expect(okWithLedger.headers.get('cache-control')).toBe('private, no-store')
      const bodyWithLedger = (await okWithLedger.json()) as TimelineResponse
      expect(bodyWithLedger.bail?.finances?.solde_exigible_en_euros).toBe(550)
      expect(bodyWithLedger.evenements.filter((e) => e.type === 'note')).toHaveLength(2)
      expect(bodyWithLedger.evenements.every((e) => e.id_activite === undefined)).toBe(true)
      expect(bodyWithLedger.en_cours.taches[0]?.id_activite).toBeUndefined()

      // Authorized reclamation anchor -> 200
      const okRec = await app.request('/timeline?id_reclamation=REC-COMMUN', {
        headers: { Authorization: `Bearer ${token1}` }
      })
      expect(okRec.status).toBe(200)

      // Authorized lease without comptes=1 -> finances omitted (fail-closed default on Bearer)
      const okNoLedger = await app.request('/timeline?id_bail=BAIL-100', {
        headers: { Authorization: `Bearer ${token1}` }
      })
      expect(okNoLedger.status).toBe(200)
      const bodyNoLedger = (await okNoLedger.json()) as TimelineResponse
      expect(bodyNoLedger.bail?.finances).toBeUndefined()

      // Unauthorized lease / lot -> 403
      const forbiddenLease = await app.request('/timeline?id_bail=BAIL-101&comptes=1', {
        headers: { Authorization: `Bearer ${token1}` }
      })
      expect(forbiddenLease.status).toBe(403)
      const forbiddenLot = await app.request('/timeline?id_lot=LOT-100', {
        headers: { Authorization: `Bearer ${token1}` }
      })
      expect(forbiddenLot.status).toBe(403)

      // Proxy header even with valid token -> 403
      const proxied = await app.request('/timeline?id_bail=BAIL-100&comptes=1', {
        headers: {
          Authorization: `Bearer ${token1}`,
          'x-forwarded-for': '198.51.100.1'
        }
      })
      expect(proxied.status).toBe(403)

      // Reusing same convId with updated target rotates token and narrows RBAC
      await acquireVm(convId, 'about', mockVmDeps(workDir), 'tickets@example.com', {
        timeline: {
          allowedLeaseIds: new Set(['BAIL-101']),
          allowLedger: false,
          allowedContexts: new Set(['reclamations'])
        }
      })
      releaseVm(convId)

      const token2 = readFileSync(tokenPath, 'utf8').trim()
      expect(token2).not.toBe(token1)

      // Old token revoked -> 401
      const oldTokenRes = await app.request('/timeline?id_bail=BAIL-100', {
        headers: { Authorization: `Bearer ${token1}` }
      })
      expect(oldTokenRes.status).toBe(401)

      // Old lease forbidden under new grant -> 403
      const oldLeaseRes = await app.request('/timeline?id_bail=BAIL-100', {
        headers: { Authorization: `Bearer ${token2}` }
      })
      expect(oldLeaseRes.status).toBe(403)

      // New lease allowed; comptes=1 ignored because allowLedger=false
      const newLeaseRes = await app.request('/timeline?id_bail=BAIL-101&comptes=1', {
        headers: { Authorization: `Bearer ${token2}` }
      })
      expect(newLeaseRes.status).toBe(200)
      const newLeaseBody = (await newLeaseRes.json()) as TimelineResponse
      expect(newLeaseBody.cible).toEqual({ type: 'bail', id: 'BAIL-101' })
      expect(newLeaseBody.bail?.finances).toBeUndefined()

      // Call cap: 29 more authorized calls succeed, 31st returns 429
      for (let i = 1; i < MAX_TIMELINE_CALLS_PER_VM; i++) {
        const res = await app.request('/timeline?id_bail=BAIL-101', {
          headers: { Authorization: `Bearer ${token2}` }
        })
        expect(res.status).toBe(200)
      }
      const capped = await app.request('/timeline?id_bail=BAIL-101', {
        headers: { Authorization: `Bearer ${token2}` }
      })
      expect(capped.status).toBe(429)

      // Teardown revokes token in memory and deletes token file from disk
      await destroyVm(convId)
      expect(existsSync(tokenPath)).toBe(false)
      const afterDestroy = await app.request('/timeline?id_bail=BAIL-101', {
        headers: { Authorization: `Bearer ${token2}` }
      })
      expect(afterDestroy.status).toBe(401)
    } finally {
      await destroyVm(convId).catch(() => {})
      await rm(workDir, { recursive: true, force: true })
    }
  })

  it('writes no token file when vmGrant is null (e.g. batiment)', async () => {
    const workDir = await mkdtemp(join(tmpdir(), 'pierre-timeline-none-'))
    const convId = '0198f1a0-7b6c-7000-8000-000000000102'
    try {
      await acquireVm(convId, 'about', mockVmDeps(workDir), 'rep@example.com', null)
      releaseVm(convId)
      expect(existsSync(join(workDir, VM_TOKEN_FILENAME))).toBe(false)
    } finally {
      await destroyVm(convId).catch(() => {})
      await rm(workDir, { recursive: true, force: true })
    }
  })

  it('resolves workflow timeline grants for id_bail, id_client, id_reclamation, id_lot, and returns null for batiment', () => {
    const repUser = {
      email: 'rep@example.com',
      isAdministrator: false,
      moduleIds: ['about', 'repayment', 'tickets'] as const,
      chatbotIds: [] as const
    }
    const ticketsUser = {
      email: 'tic@example.com',
      isAdministrator: false,
      moduleIds: ['about', 'tickets'] as const,
      chatbotIds: [] as const
    }

    const leaseGrant = resolveWorkflowTimelineGrant(repUser as never, {
      id_bail: 'BAIL-100',
      year_from: 2020,
      year_to: 2026
    })
    expect(leaseGrant?.allowedLeaseIds).toEqual(new Set(['BAIL-100']))
    expect(leaseGrant?.allowLedger).toBe(true)
    expect(leaseGrant?.allowedContexts.has('impayes')).toBe(true)

    const clientGrant = resolveWorkflowTimelineGrant(ticketsUser as never, {
      id_client: 'CLI-100',
      year_from: 2020,
      year_to: 2026
    })
    expect(clientGrant?.allowedLeaseIds).toEqual(new Set(['BAIL-100', 'BAIL-101']))
    expect(clientGrant?.allowLedger).toBe(false)
    expect(clientGrant?.allowedContexts.has('impayes')).toBe(false)
    expect(clientGrant?.allowedContexts.has('reclamations')).toBe(true)

    const recGrant = resolveWorkflowTimelineGrant(ticketsUser as never, {
      id_reclamation: 'REC-1',
      context: 'Répondre'
    })
    expect(recGrant?.allowedReclamationIds).toEqual(new Set(['REC-1']))
    expect(recGrant?.allowedLeaseIds).toEqual(new Set(['BAIL-100']))

    const lotGrant = resolveWorkflowTimelineGrant(repUser as never, {
      id_lot: 'LOT-100',
      year_from: 2020,
      year_to: 2026
    })
    expect(lotGrant?.allowedLotIds).toEqual(new Set(['LOT-100']))
    expect(lotGrant?.allowedLeaseIds).toEqual(new Set(['BAIL-100']))

    expect(
      resolveWorkflowTimelineGrant(repUser as never, {
        batiment: 'BAT-1',
        year_from: 2020,
        year_to: 2026
      })
    ).toBeNull()

    {
      using db = openDatastore()
      db.run('DROP TABLE baux')
    }
    expect(
      resolveWorkflowTimelineGrant(repUser as never, {
        id_client: 'CLI-100',
        year_from: 2020,
        year_to: 2026
      })
    ).toBeNull()
  })

  it('GET /timeline?id_lot= projects all lot leases, scopes deadlines, and masks manual dateSources only on current couple', async () => {
    {
      using db = openDatastore()
      db.run('DROP TABLE baux')
      db.run(`CREATE TABLE baux (
        id_bail TEXT PRIMARY KEY,
        id_client TEXT,
        id_lot_principal TEXT,
        debut_bail_le TEXT,
        conge_recu_le TEXT,
        fin_juridique_bail_le TEXT,
        liberation_physique_le TEXT,
        pre_etat_des_lieux_sortie_prevu_le TEXT,
        pre_etat_des_lieux_sortie_realise_le TEXT,
        etat_des_lieux_sortie_prevu_le TEXT
      )`)
      db.run("UPDATE patrimoine SET id_bail_occupant = NULL WHERE id_lot = 'LOT-100'")
      // Historical lease with an old scheduled date + realized VC
      db.run(`INSERT INTO baux VALUES (
        'BAIL-HIST', 'CLI-0', 'LOT-100', '2018-01-01', '2020-01-01', '2020-03-01', '2020-03-01',
        '2020-02-01', '2020-02-02', '2020-02-28'
      )`)
      // Current outgoing lease (termine) with realized VC & scheduled EDLS
      db.run(`INSERT INTO baux VALUES (
        'BAIL-OUT', 'CLI-1', 'LOT-100', '2021-01-01', '2026-04-01', '2026-05-01', '2026-05-01',
        '2026-04-10', '2026-04-11', '2026-04-29'
      )`)
      db.run(
        `INSERT INTO settings (key, value) VALUES ('relocation', ?)
         ON CONFLICT(key) DO UPDATE SET value = excluded.value`,
        [
          new TextEncoder().encode(
            JSON.stringify({
              dateSources: { pre_etat_des_lieux_sortie_realise_le: 'pierre' }
            })
          )
        ]
      )
    }

    const res = await app.request('/timeline?id_lot=LOT-100', {
      headers: { Cookie: repaymentCookie }
    })
    expect(res.status).toBe(200)
    const body = (await res.json()) as TimelineResponse

    // Both leases appear in evenements[]
    expect(body.evenements.some((e) => e.ref === 'BAIL-HIST' && e.type === 'bail.debut')).toBe(true)
    expect(body.evenements.some((e) => e.ref === 'BAIL-OUT' && e.type === 'bail.debut')).toBe(true)
    // Historical lease keeps its ERP pre_etat_des_lieux_sortie_realise_le event
    expect(
      body.evenements.some(
        (e) => e.ref === 'BAIL-HIST' && e.type === 'bail.pre_etat_des_lieux_sortie'
      )
    ).toBe(true)
    // Current outgoing lease masks its ERP pre_etat_des_lieux_sortie_realise_le event
    expect(
      body.evenements.some(
        (e) => e.ref === 'BAIL-OUT' && e.type === 'bail.pre_etat_des_lieux_sortie'
      )
    ).toBe(false)
    // Deadlines exclude historical terminated lease, keep current outgoing couple
    expect(body.en_cours.echeances.some((d) => d.ref === 'BAIL-HIST')).toBe(false)
    expect(
      body.en_cours.echeances.some(
        (d) => d.ref === 'BAIL-OUT' && d.type === 'etat_des_lieux_sortie_prevu_le'
      )
    ).toBe(true)
  })
})
