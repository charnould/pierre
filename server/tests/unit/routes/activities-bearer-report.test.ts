import { Database } from 'bun:sqlite'
import { beforeEach, describe, expect, it } from 'bun:test'
import { readFileSync } from 'node:fs'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { createApp } from '../../../app'
import { createActivity } from '../../../utils/activities/write'
import { closeReadonlyDatastore, openDatastore } from '../../../utils/datastore-db'
import { ensureDatastoreIndexes } from '../../../utils/datastore-indexes'
import { getConversation, initMentionConversation } from '../../../utils/handle-conversation'
import { deleteAllUsers } from '../../../utils/handle-user'
import { buildKnowledgeDatabase } from '../../../utils/knowledge/projection'
import { getTimeline } from '../../../utils/timeline'
import {
  acquireVm,
  type AcquireVmDependencies,
  destroyVm,
  releaseVm,
  VM_TOKEN_RELPATH
} from '../../../utils/vm-registry'
import { withTestDatastore } from '../../helpers/with-test-datastore'
import { seedInstanceSetup } from '../../seed-setup'
import { createTestUser } from '../../test-user'

const app = createApp()

const paths = withTestDatastore('activities_bearer_report', {
  afterInit: () => seedInstanceSetup(),
  beforeCleanup: async () => {
    await deleteAllUsers()
  }
})

async function signInCookie(email: string): Promise<string> {
  const res = await app.request('/auth/sign-in/email', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email, password: 'test-password-123' })
  })
  expect(res.status).toBe(200)
  return (res.headers.get('set-cookie') ?? '').split(';')[0] ?? ''
}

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

let aliceCookie = ''
let adminCookie = ''

beforeEach(async () => {
  closeReadonlyDatastore()
  await deleteAllUsers()
  using db = openDatastore()
  for (const table of ['patrimoine', 'baux', 'reclamations']) {
    db.run(`DROP TABLE IF EXISTS "${table}"`)
  }
  db.run('DELETE FROM activites')
  db.run('DELETE FROM conversations')

  db.run('CREATE TABLE baux (id_bail TEXT PRIMARY KEY, id_client TEXT, id_lot_principal TEXT)')
  db.run(
    'CREATE TABLE reclamations (id_reclamation TEXT PRIMARY KEY, id_bail TEXT, id_lot TEXT, date_heure_creation TEXT)'
  )
  ensureDatastoreIndexes(db)
  db.run("INSERT INTO baux VALUES ('BAIL-10', 'CLI-10', 'LOT-10')")
  db.run("INSERT INTO reclamations VALUES ('REC-10', 'BAIL-10', 'LOT-10', '2026-01-10T09:00:00Z')")

  await createTestUser({
    email: 'alice@example.org',
    isAdministrator: false,
    moduleIds: ['tickets', 'repayment'],
    profileId: null
  })
  await createTestUser({
    email: 'bob@example.org',
    isAdministrator: false,
    moduleIds: ['tickets'],
    profileId: null
  })
  await createTestUser({
    email: 'admin@example.org',
    isAdministrator: true,
    moduleIds: ['tickets', 'repayment'],
    profileId: null
  })
  aliceCookie = await signInCookie('alice@example.org')
  adminCookie = await signInCookie('admin@example.org')
})

describe('POST /activities VM Bearer mode', () => {
  it('enforces auth, proxy rejection, grant isolation, closed task list, and quotas', async () => {
    // Unknown/empty bearer -> 401; proxy headers -> 403
    expect(
      (
        await app.request('/activities', {
          method: 'POST',
          headers: {
            Authorization: 'Bearer nope',
            'Content-Type': 'application/json'
          },
          body: JSON.stringify({ type: 'note', content: 'Hi' })
        })
      ).status
    ).toBe(401)
    expect(
      (
        await app.request('/activities', {
          method: 'POST',
          headers: {
            Authorization: 'Bearer any',
            'x-forwarded-for': '203.0.113.1',
            'Content-Type': 'application/json'
          },
          body: JSON.stringify({ type: 'note', content: 'Hi' })
        })
      ).status
    ).toBe(403)

    const workDir = await mkdtemp(join(tmpdir(), 'pierre-act-vm-'))
    const convId = '0198f1a0-7b6c-7000-8000-000000000201'
    const timelineOnlyConvId = '0198f1a0-7b6c-7000-8000-000000000202'
    const emptyActionsConvId = '0198f1a0-7b6c-7000-8000-000000000203'
    try {
      // Token with timeline-only grant cannot POST /activities -> 403
      await acquireVm(timelineOnlyConvId, 'about', {
        projectionDbPath: join(workDir, 'db.sqlite'),
        ownerKey: 'staff:alice@example.org',
        accessFingerprint: 'fp-tl',
        vmGrant: {
          timeline: {
            maxCalls: 30,
            allowedModules: new Set(['reclamations'])
          }
        },
        dependencies: mockVmDeps(workDir)
      })
      releaseVm(timelineOnlyConvId)
      const timelineOnlyToken = readFileSync(join(workDir, VM_TOKEN_RELPATH), 'utf8').trim()
      expect(
        (
          await app.request('/activities', {
            method: 'POST',
            headers: {
              Authorization: `Bearer ${timelineOnlyToken}`,
              'Content-Type': 'application/json'
            },
            body: JSON.stringify({ type: 'note', content: 'Forbidden' })
          })
        ).status
      ).toBe(403)
      await destroyVm(timelineOnlyConvId)

      // Token with anchored activity grant
      await acquireVm(convId, 'mention', {
        projectionDbPath: join(workDir, 'db.sqlite'),
        ownerKey: 'staff:alice@example.org',
        accessFingerprint: 'fp-mention',
        vmGrant: {
          activity: {
            anchor: {
              module: 'reclamations',
              targetRef: 'REC-10',
              noteIdempotencyKey: 'mention:777:note'
            },
            allowedModules: new Set(['reclamations']),
            invoker: '@alice',
            provenance: { convId },
            maxNotes: 1,
            maxTasks: 5
          }
        },
        dependencies: mockVmDeps(workDir)
      })
      releaseVm(convId)
      const token = readFileSync(join(workDir, VM_TOKEN_RELPATH), 'utf8').trim()

      // Rejects cross-target module/targetRef in anchored mode (-> 403) and unsupported types (-> 400)
      expect(
        (
          await app.request('/activities', {
            method: 'POST',
            headers: {
              Authorization: `Bearer ${token}`,
              'Content-Type': 'application/json'
            },
            body: JSON.stringify({
              type: 'note',
              module: 'impayes',
              targetRef: 'BAIL-10',
              content: 'Injection'
            })
          })
        ).status
      ).toBe(403)
      expect(
        (
          await app.request('/activities', {
            method: 'POST',
            headers: {
              Authorization: `Bearer ${token}`,
              'Content-Type': 'application/json'
            },
            body: JSON.stringify({
              type: 'changement',
              field: 'etape',
              after: 'x'
            })
          })
        ).status
      ).toBe(400)

      // Creates note with forced @agent, module, targetRef, id_conversation, idempotencyKey
      const noteRes = await app.request('/activities', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${token}`,
          'Content-Type': 'application/json'
        },
        body: JSON.stringify({
          type: 'note',
          content: '@alice Voici la synthèse du dossier.'
        })
      })
      expect(noteRes.status).toBe(201)
      const noteJson = (await noteRes.json()) as {
        data: { id: number; type: string }
      }
      expect(Object.keys(noteJson.data).toSorted()).toEqual(['id', 'type'])
      expect(noteJson.data.type).toBe('note')

      {
        using db = openDatastore({ readonly: true })
        const row = db
          .query<
            {
              auteur: string
              module: string
              id_dossier: string
              cle_idempotence: string | null
              technique: string | null
            },
            [number]
          >(
            'SELECT auteur, module, id_dossier, cle_idempotence, technique FROM activites WHERE id_activite = ?'
          )
          .get(noteJson.data.id)
        expect(row?.auteur).toBe('@agent')
        expect(row?.module).toBe('reclamations')
        expect(row?.id_dossier).toBe('REC-10')
        expect(row?.cle_idempotence).toBe('mention:777:note')
        const tech = JSON.parse(row?.technique ?? '{}')
        expect(tech.id_conversation).toBe(convId)
        expect(tech.invoque_par).toBe('@alice')
      }

      // Second note hits quota -> 429
      const secondNoteRes = await app.request('/activities', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${token}`,
          'Content-Type': 'application/json'
        },
        body: JSON.stringify({ type: 'note', content: 'Deuxième note' })
      })
      expect(secondNoteRes.status).toBe(429)

      // Task outside closed list -> 400 with exact allowed list
      const badTaskRes = await app.request('/activities', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${token}`,
          'Content-Type': 'application/json'
        },
        body: JSON.stringify({
          type: 'tache',
          subject: 'Action inventée',
          dueOn: '2026-07-01'
        })
      })
      expect(badTaskRes.status).toBe(400)
      const badTaskBody = (await badTaskRes.json()) as {
        error: { message: string }
      }
      expect(badTaskBody.error.message).toContain('Analyser le dossier')

      // Invalid assignee (@agent) -> 400 without burning task quota
      const agentAssigneeRes = await app.request('/activities', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${token}`,
          'Content-Type': 'application/json'
        },
        body: JSON.stringify({
          type: 'tache',
          subject: 'Analyser le dossier',
          dueOn: '2026-07-01',
          assignees: ['@agent']
        })
      })
      expect(agentAssigneeRes.status).toBe(400)

      // 5 valid tasks succeed (default assignee = @alice, explicit @bob also works), 6th hits 429
      for (let i = 0; i < 5; i += 1) {
        const taskRes = await app.request('/activities', {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${token}`,
            'Content-Type': 'application/json'
          },
          body: JSON.stringify({
            type: 'tache',
            subject: 'Analyser le dossier',
            dueOn: '2026-07-01',
            ...(i === 1 ? { assignees: ['@bob'], content: 'Rappeler le matin' } : {})
          })
        })
        expect(taskRes.status).toBe(201)
      }
      const sixthTaskRes = await app.request('/activities', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${token}`,
          'Content-Type': 'application/json'
        },
        body: JSON.stringify({
          type: 'tache',
          subject: 'Analyser le dossier',
          dueOn: '2026-07-01'
        })
      })
      expect(sixthTaskRes.status).toBe(429)
      await destroyVm(convId)

      // Module without configured task actions -> 403
      await acquireVm(emptyActionsConvId, 'mention', {
        projectionDbPath: join(workDir, 'db.sqlite'),
        ownerKey: 'staff:alice@example.org',
        accessFingerprint: 'fp-empty',
        vmGrant: {
          activity: {
            anchor: {
              module: 'automatisations',
              targetRef: 'AUTO-1',
              noteIdempotencyKey: 'mention:778:note'
            },
            allowedModules: new Set(['automatisations']),
            invoker: '@alice',
            provenance: { convId: emptyActionsConvId },
            maxNotes: 1,
            maxTasks: 5
          }
        },
        dependencies: mockVmDeps(workDir)
      })
      releaseVm(emptyActionsConvId)
      const emptyToken = readFileSync(join(workDir, VM_TOKEN_RELPATH), 'utf8').trim()
      const noActionsTaskRes = await app.request('/activities', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${emptyToken}`,
          'Content-Type': 'application/json'
        },
        body: JSON.stringify({
          type: 'tache',
          subject: 'Analyser le dossier',
          dueOn: '2026-07-01'
        })
      })
      expect(noActionsTaskRes.status).toBe(403)

      // Open-mode Bearer grant (chatbot/workflow/automation): requires module+targetRef, validates allowedModules & assertTargetRefExists, stores automation provenance
      const openConvId = '0198f1a0-7b6c-7000-8000-000000000204'
      {
        using db = openDatastore()
        db.run('CREATE TABLE patrimoine (id_lot TEXT PRIMARY KEY)')
        db.run("INSERT INTO patrimoine VALUES ('LOT-10')")
      }
      await acquireVm(openConvId, 'report', {
        projectionDbPath: join(workDir, 'db.sqlite'),
        ownerKey: 'automation:auto-42',
        accessFingerprint: 'fp-open',
        vmGrant: {
          activity: {
            allowedModules: new Set(['reclamations', 'impayes', 'relocation']),
            invoker: '@alice',
            provenance: { convId: openConvId, automationId: 'auto-42' },
            maxNotes: 5,
            maxTasks: 10
          }
        },
        dependencies: mockVmDeps(workDir)
      })
      releaseVm(openConvId)
      const openToken = readFileSync(join(workDir, VM_TOKEN_RELPATH), 'utf8').trim()

      // Missing module/targetRef -> 400
      expect(
        (
          await app.request('/activities', {
            method: 'POST',
            headers: {
              Authorization: `Bearer ${openToken}`,
              'Content-Type': 'application/json'
            },
            body: JSON.stringify({ type: 'note', content: 'Sans ancre' })
          })
        ).status
      ).toBe(400)

      // Disallowed module -> 403
      expect(
        (
          await app.request('/activities', {
            method: 'POST',
            headers: {
              Authorization: `Bearer ${openToken}`,
              'Content-Type': 'application/json'
            },
            body: JSON.stringify({
              type: 'note',
              module: 'assurances',
              targetRef: 'BAIL-10',
              content: 'Hors périmètre'
            })
          })
        ).status
      ).toBe(403)

      // Unknown targetRef -> 404 (assertTargetRefExists)
      expect(
        (
          await app.request('/activities', {
            method: 'POST',
            headers: {
              Authorization: `Bearer ${openToken}`,
              'Content-Type': 'application/json'
            },
            body: JSON.stringify({
              type: 'note',
              module: 'impayes',
              targetRef: 'BAIL-INCONNU',
              content: 'Fantôme'
            })
          })
        ).status
      ).toBe(404)

      // Valid open-mode note on existing bail + relocation lot -> 201 with full provenance
      const openNoteRes = await app.request('/activities', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${openToken}`,
          'Content-Type': 'application/json'
        },
        body: JSON.stringify({
          type: 'note',
          module: 'impayes',
          targetRef: 'BAIL-10',
          content: '@alice Alerte automate'
        })
      })
      expect(openNoteRes.status).toBe(201)
      const openNoteId = ((await openNoteRes.json()) as { data: { id: number } }).data.id
      {
        using db = openDatastore({ readonly: true })
        const row = db
          .query<{ technique: string | null }, [number]>(
            'SELECT technique FROM activites WHERE id_activite = ?'
          )
          .get(openNoteId)
        expect(JSON.parse(row?.technique ?? '{}')).toMatchObject({
          id_conversation: openConvId,
          invoque_par: '@alice',
          id_automatisation: 'auto-42'
        })
      }

      const relocNoteRes = await app.request('/activities', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${openToken}`,
          'Content-Type': 'application/json'
        },
        body: JSON.stringify({
          type: 'note',
          module: 'relocation',
          targetRef: 'LOT-10::BAIL-10',
          content: 'Relocation vérifiée'
        })
      })
      expect(relocNoteRes.status).toBe(201)
      await destroyVm(openConvId)
    } finally {
      await destroyVm(convId).catch(() => {})
      await destroyVm(timelineOnlyConvId).catch(() => {})
      await destroyVm(emptyActionsConvId).catch(() => {})
      await rm(workDir, { recursive: true, force: true })
    }
  })
})

describe('AI note reporting, admin unreport/delete, and LLM quarantine', () => {
  it('atomically reports an @agent note, flags conversation review, quarantines from timeline & knowledge DB, and restricts unreport/delete to admins', async () => {
    const convId = '0198f1a0-7b6c-7000-8000-000000000301'
    initMentionConversation({
      convId,
      userEmail: 'alice@example.org',
      userMessage: 'Question sur REC-10'
    })

    const aiNote = createActivity(
      '@agent',
      {
        module: 'reclamations',
        targetRef: 'REC-10',
        type: 'note',
        content: '@alice Réponse IA erronée.'
      },
      { conversationId: convId }
    )
    const humanNote = createActivity('alice@example.org', {
      module: 'reclamations',
      targetRef: 'REC-10',
      type: 'note',
      content: 'Note humaine normale.'
    })

    // Cannot report human note -> 403
    const reportHuman = await app.request(`/activities/${humanNote.id}`, {
      method: 'PATCH',
      headers: { Cookie: aliceCookie, 'Content-Type': 'application/json' },
      body: JSON.stringify({ operation: 'reportAiNote', reason: 'Test' })
    })
    expect(reportHuman.status).toBe(403)

    // Non-admin cannot delete @agent note -> 403
    const deleteByMember = await app.request(`/activities/${aiNote.id}`, {
      method: 'DELETE',
      headers: { Cookie: aliceCookie }
    })
    expect(deleteByMember.status).toBe(403)

    // Collaborator reports @agent note -> 200, status='signale', conversation review='action_required'
    const reportRes = await app.request(`/activities/${aiNote.id}`, {
      method: 'PATCH',
      headers: { Cookie: aliceCookie, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        operation: 'reportAiNote',
        reason: 'Montant inexact'
      })
    })
    expect(reportRes.status).toBe(200)
    const reported = (await reportRes.json()) as {
      data: {
        status: string | null
        report: { by: string; at: string; reason: string | null }
      }
    }
    expect(reported.data.status).toBe('signale')
    expect(reported.data.report.by).toBe('@alice')
    expect(reported.data.report.reason).toBe('Montant inexact')

    // Duplicate report -> 409
    const reportAgain = await app.request(`/activities/${aiNote.id}`, {
      method: 'PATCH',
      headers: { Cookie: aliceCookie, 'Content-Type': 'application/json' },
      body: JSON.stringify({ operation: 'reportAiNote' })
    })
    expect(reportAgain.status).toBe(409)

    // Linked conversation flagged action_required with comment
    const conv = getConversation(convId)
    expect(conv?.configId).toBe('mention')
    expect(conv?.review?.status).toBe('action_required')
    expect(conv?.review?.comments).toHaveLength(1)
    expect(conv?.review?.comments[0]?.author).toBe('@alice')
    expect(conv?.review?.comments[0]?.body).toBe('Montant inexact')

    // Quarantine 1: getTimeline excludes reported note, keeps human note
    {
      using db = openDatastore({ readonly: true })
      const tl = getTimeline(db, {
        anchor: { type: 'reclamation', id: 'REC-10' },
        allowedModules: new Set(['reclamations'])
      })
      const noteContents = tl?.evenements.filter((e) => e.type === 'note').map((e) => e['contenu'])
      expect(noteContents).toEqual(['Note humaine normale.'])
    }

    // Quarantine 2: projected knowledge DB excludes reported note, keeps human note
    const tempDir = await mkdtemp(join(tmpdir(), 'pierre-quarantine-'))
    try {
      const profilePath = join(tempDir, 'db.sqlite')
      buildKnowledgeDatabase({
        path: profilePath,
        datastorePath: paths.database,
        sqlTables: [],
        documents: [],
        fingerprint: 'test-fp',
        activites: {
          allowedModules: ['reclamations'],
          timeZone: 'Europe/Paris'
        }
      })
      using profileDb = new Database(profilePath, { readonly: true })
      const rows = profileDb
        .query<{ contenu: string }, []>('SELECT contenu FROM activites ORDER BY id_activite')
        .all()
      expect(rows.map((r) => r.contenu)).toEqual(['Note humaine normale.'])
    } finally {
      await rm(tempDir, { recursive: true, force: true })
    }

    // Non-admin cannot unreport -> 403
    const unreportMember = await app.request(`/activities/${aiNote.id}`, {
      method: 'PATCH',
      headers: { Cookie: aliceCookie, 'Content-Type': 'application/json' },
      body: JSON.stringify({ operation: 'unreportAiNote' })
    })
    expect(unreportMember.status).toBe(403)

    // Admin can unreport -> 200, status=null, report=null
    const unreportAdmin = await app.request(`/activities/${aiNote.id}`, {
      method: 'PATCH',
      headers: { Cookie: adminCookie, 'Content-Type': 'application/json' },
      body: JSON.stringify({ operation: 'unreportAiNote' })
    })
    expect(unreportAdmin.status).toBe(200)
    const unreported = (await unreportAdmin.json()) as {
      data: { status: string | null; report: unknown }
    }
    expect(unreported.data.status).toBeNull()
    expect(unreported.data.report).toBeNull()

    // Admin can delete @agent note -> 200
    const deleteByAdmin = await app.request(`/activities/${aiNote.id}`, {
      method: 'DELETE',
      headers: { Cookie: adminCookie }
    })
    expect(deleteByAdmin.status).toBe(200)
  })
})
