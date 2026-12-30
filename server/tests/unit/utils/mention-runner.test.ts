import { beforeEach, describe, expect, it } from 'bun:test'

import { createApp } from '../../../app'
import type { User } from '../../../utils/_schema'
import {
  enqueueMentionReply,
  isMentionRunning,
  type MentionRunnerDeps
} from '../../../utils/activities/mention-runner'
import { listActivities } from '../../../utils/activities/query'
import { createActivity, patchActivity } from '../../../utils/activities/write'
import type { CopilotChunk } from '../../../utils/copilot-agent'
import { closeReadonlyDatastore, openDatastore } from '../../../utils/datastore-db'
import { ensureDatastoreIndexes } from '../../../utils/datastore-indexes'
import { getConversation } from '../../../utils/handle-conversation'
import { deleteAllUsers } from '../../../utils/handle-user'
import { listKnowledgeProfiles } from '../../../utils/knowledge/profiles'
import { listLlmRuns, recordLlmRun } from '../../../utils/llm-runs'
import { builtinPrompt, writeSetup } from '../../../utils/setup-store'
import type { VmGrantSpec } from '../../../utils/vm-registry'
import { withTestDatastore } from '../../helpers/with-test-datastore'
import { seedInstanceSetup } from '../../seed-setup'
import { createTestUser } from '../../test-user'

const app = createApp()

withTestDatastore('mention_runner', {
  afterInit: () => seedInstanceSetup(),
  beforeCleanup: async () => {
    await deleteAllUsers()
  }
})

const repUser: User = {
  email: 'alice@example.org',
  isAdministrator: false,
  moduleIds: ['tickets', 'repayment', 'automations'],
  profileId: null
}

const ticketsOnlyUser: User = {
  email: 'bob@example.org',
  isAdministrator: false,
  moduleIds: ['tickets'],
  profileId: null
}

beforeEach(async () => {
  closeReadonlyDatastore()
  await deleteAllUsers()
  using db = openDatastore()
  for (const table of ['patrimoine', 'baux', 'reclamations']) {
    db.run(`DROP TABLE IF EXISTS "${table}"`)
  }
  db.run('DELETE FROM activites')
  db.run('DELETE FROM conversations')
  db.run('DELETE FROM llm_runs')

  db.run('CREATE TABLE baux (id_bail TEXT PRIMARY KEY, id_client TEXT, id_lot_principal TEXT)')
  db.run(
    'CREATE TABLE reclamations (id_reclamation TEXT PRIMARY KEY, id_bail TEXT, id_lot TEXT, date_heure_creation TEXT)'
  )
  ensureDatastoreIndexes(db)
  db.run("INSERT INTO baux VALUES ('BAIL-1', 'CLI-1', 'LOT-1'), ('BAIL-2', 'CLI-1', 'LOT-2')")
  db.run(
    "INSERT INTO reclamations VALUES ('REC-1', 'BAIL-1', 'LOT-1', '2026-01-10T09:00:00Z'), ('REC-COMMUN', NULL, NULL, '2026-01-11T09:00:00Z')"
  )

  await createTestUser({
    email: 'alice@example.org',
    isAdministrator: false,
    moduleIds: ['tickets', 'repayment', 'automations'],
    profileId: null
  })
  await createTestUser({
    email: 'bob@example.org',
    isAdministrator: false,
    moduleIds: ['tickets'],
    profileId: null
  })
})

type StreamCall = {
  convId: string
  configId: string
  prompt: string
  knowledgeProfileId: string | undefined
  moduleInstructions: string | null | undefined
  vmGrant: VmGrantSpec | null | undefined
  usage:
    | {
        operation: string
        userEmail?: string | null
        module?: string | null
      }
    | undefined
}

describe('mention runner', () => {
  it('exposes built-in mention prompt, omits mention from knowledge profiles, and rejects skillId=mention on POST /workflows', async () => {
    const prompt = builtinPrompt('mention')
    expect(prompt).toContain('activite note')
    expect(prompt).toContain('{{knowledge-schema}}')
    const profiles = await listKnowledgeProfiles()
    expect(profiles.some((p) => p.id === 'mention')).toBe(false)

    const signIn = await app.request('/auth/sign-in/email', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        email: 'alice@example.org',
        password: 'test-password-123'
      })
    })
    const cookie = (signIn.headers.get('set-cookie') ?? '').split(';')[0] ?? ''
    const form = new FormData()
    form.set('skillId', 'mention')
    form.set('payload', JSON.stringify({}))
    const res = await app.request('/workflows', {
      method: 'POST',
      headers: { Cookie: cookie },
      body: form
    })
    expect(res.status).toBe(404)
  })

  it('builds generic VmGrant, routes each module to its own brain + instructions, and falls back to _base', async () => {
    await writeSetup(
      'tickets/AGENTS.md',
      new TextEncoder().encode('Réponds avec un ton médiéval !')
    )
    const calls: StreamCall[] = []
    const destroyed: string[] = []

    const deps: Partial<MentionRunnerDeps> = {
      providerFingerprint: () => 'fp-ok',
      destroyVm: async (convId) => {
        destroyed.push(convId)
      },
      getActivityCounts: () => ({ notes: 1, tasks: 0 }),
      stream: async function* (convId, configId, prompt, _m, _s, _i, _r, options) {
        calls.push({
          convId,
          configId,
          prompt,
          knowledgeProfileId: options?.knowledgeProfileId,
          moduleInstructions: options?.moduleInstructions,
          vmGrant: options?.vmGrant,
          usage: options?.usage
        })
        yield { type: 'done', fullContent: 'Fait.' } satisfies CopilotChunk
      }
    }

    // 1. Private reclamation with repayment+tickets user -> includes client leases + allowLedger=true
    const recAct = createActivity('alice@example.org', {
      module: 'reclamations',
      targetRef: 'REC-1',
      type: 'note',
      content: '@pierre Peux-tu résumer ?'
    })
    await enqueueMentionReply(repUser, recAct, deps)

    // 2. Common-area reclamation with tickets-only user -> no lease, allowLedger=false
    const commonAct = createActivity('bob@example.org', {
      module: 'reclamations',
      targetRef: 'REC-COMMUN',
      type: 'note',
      content: '@pierre Que sait-on sur les parties communes ?'
    })
    await enqueueMentionReply(ticketsOnlyUser, commonAct, deps)

    // 3. Non-HLM module (automatisations) -> no timeline grant, recent notes included in prompt, empty task actions
    createActivity('alice@example.org', {
      module: 'automatisations',
      targetRef: 'AUTO-9',
      type: 'note',
      content: 'Note précédente sur l’automatisation.'
    })
    const autoAct = createActivity('alice@example.org', {
      module: 'automatisations',
      targetRef: 'AUTO-9',
      type: 'note',
      content: '@pierre Vérifie la fréquence.'
    })
    await enqueueMentionReply(repUser, autoAct, deps)

    expect(calls).toHaveLength(3)
    expect(destroyed).toHaveLength(3)

    // Check call 1
    expect(calls[0]?.configId).toBe('mention')
    expect(calls[0]?.knowledgeProfileId).toBe('replies')
    expect(calls[0]?.moduleInstructions).toBe('Réponds avec un ton médiéval !')
    expect(calls[0]?.usage).toEqual({
      operation: 'mention',
      userEmail: 'alice@example.org',
      module: 'reclamations'
    })
    expect(calls[0]?.vmGrant?.timeline?.allowedReclamationIds).toEqual(new Set(['REC-1']))
    expect(calls[0]?.vmGrant?.timeline?.allowedLotIds).toEqual(new Set(['LOT-1']))
    expect(calls[0]?.vmGrant?.timeline?.allowedLeaseIds).toEqual(new Set(['BAIL-1', 'BAIL-2']))
    expect(calls[0]?.vmGrant?.timeline?.allowLedger).toBe(true)
    expect(calls[0]?.vmGrant?.activity?.allowedTaskActions).toEqual(['Analyser le dossier'])

    // Check call 2
    expect(calls[1]?.knowledgeProfileId).toBe('replies')
    expect(calls[1]?.moduleInstructions).toBe('Réponds avec un ton médiéval !')
    expect(calls[1]?.vmGrant?.timeline?.allowedReclamationIds).toEqual(new Set(['REC-COMMUN']))
    expect(calls[1]?.vmGrant?.timeline?.allowedLeaseIds).toBeUndefined()
    expect(calls[1]?.vmGrant?.timeline?.allowLedger).toBe(false)
    expect(calls[1]?.vmGrant?.timeline?.allowedContexts.has('impayes')).toBe(false)

    // Check call 3
    expect(calls[2]?.knowledgeProfileId).toBe('report')
    expect(calls[2]?.vmGrant?.timeline).toBeUndefined()
    expect(calls[2]?.vmGrant?.activity?.allowedTaskActions).toEqual([])
    expect(calls[2]?.prompt).toContain('Note précédente sur l’automatisation.')

    // Conversations persisted with config_id='mention', user + assistant messages
    for (const call of calls) {
      const conv = getConversation(call.convId)
      expect(conv?.configId).toBe('mention')
      expect(conv?.messages).toHaveLength(2)
      expect(conv?.messages[0]?.role).toBe('user')
      expect(conv?.messages[1]?.role).toBe('assistant')
    }
  })

  it('publishes fallback note on plain text reply and neutral note on error, while skipping @agent and missing provider', async () => {
    const destroyed: string[] = []
    let streamCount = 0

    // Skips when providerFingerprint is null
    const skipped = createActivity('alice@example.org', {
      module: 'impayes',
      targetRef: 'BAIL-1',
      type: 'note',
      content: '@pierre Sans fournisseur'
    })
    await enqueueMentionReply(repUser, skipped, {
      providerFingerprint: () => null,
      stream: async function* () {
        streamCount += 1
        yield { type: 'done', fullContent: '' }
      }
    })
    expect(streamCount).toBe(0)

    // Skips @agent author (anti-loop)
    const agentAct = createActivity('@agent', {
      module: 'impayes',
      targetRef: 'BAIL-1',
      type: 'note',
      content: '@pierre Auto-mention'
    })
    await enqueueMentionReply(repUser, agentAct, {
      providerFingerprint: () => 'fp-ok',
      stream: async function* () {
        streamCount += 1
        yield { type: 'done', fullContent: '' }
      }
    })
    expect(streamCount).toBe(0)

    // Fallback when VM produces 0 notes/tasks but returns finalText
    const fallbackTrigger = createActivity('alice@example.org', {
      module: 'impayes',
      targetRef: 'BAIL-1',
      type: 'note',
      content: '@pierre Quel est le statut ?'
    })
    await enqueueMentionReply(repUser, fallbackTrigger, {
      providerFingerprint: () => 'fp-ok',
      getActivityCounts: () => null,
      destroyVm: async (convId) => {
        destroyed.push(convId)
      },
      stream: async function* () {
        yield { type: 'done', fullContent: 'Le dossier est en phase amiable.' }
      }
    })

    // Error -> publishes neutral note mentioning @alice and still destroys VM
    const errorTrigger = createActivity('alice@example.org', {
      module: 'impayes',
      targetRef: 'BAIL-2',
      type: 'note',
      content: '@pierre Analyse ?'
    })
    await enqueueMentionReply(repUser, errorTrigger, {
      providerFingerprint: () => 'fp-ok',
      getActivityCounts: () => null,
      destroyVm: async (convId) => {
        destroyed.push(convId)
      },
      stream: () => {
        throw new Error('Knowledge directory not found')
      }
    })

    expect(destroyed).toHaveLength(2)

    const bail1Notes = listActivities('alice@example.org', {
      module: 'impayes',
      targetRef: 'BAIL-1',
      type: 'note'
    })
    const fallbackNote = bail1Notes.find(
      (n) => n.author === '@agent' && n.idempotencyKey === `mention:${fallbackTrigger.id}:note`
    )
    expect(fallbackNote?.content).toBe('@alice Le dossier est en phase amiable.')

    const bail2Notes = listActivities('alice@example.org', {
      module: 'impayes',
      targetRef: 'BAIL-2',
      type: 'note'
    })
    const errorNote = bail2Notes.find(
      (n) => n.author === '@agent' && n.idempotencyKey === `mention:${errorTrigger.id}:note`
    )
    expect(errorNote?.content).toContain('@alice')
    expect(errorNote?.content).toContain('pas pu traiter')
  })

  it('serializes runs FIFO per dossier and exposes isMentionRunning accurately', async () => {
    const order: string[] = []
    let releaseFirst!: () => void
    const firstGate = new Promise<void>((resolve) => {
      releaseFirst = resolve
    })

    const a1 = createActivity('alice@example.org', {
      module: 'impayes',
      targetRef: 'BAIL-1',
      type: 'note',
      content: '@pierre Premier'
    })
    const a2 = createActivity('alice@example.org', {
      module: 'impayes',
      targetRef: 'BAIL-1',
      type: 'note',
      content: '@pierre Second'
    })

    const p1 = enqueueMentionReply(repUser, a1, {
      providerFingerprint: () => 'fp-ok',
      getActivityCounts: () => ({ notes: 1, tasks: 0 }),
      destroyVm: async () => {},
      stream: async function* () {
        order.push('start-1')
        await firstGate
        order.push('end-1')
        yield { type: 'done', fullContent: '1' }
      }
    })
    const p2 = enqueueMentionReply(repUser, a2, {
      providerFingerprint: () => 'fp-ok',
      getActivityCounts: () => ({ notes: 1, tasks: 0 }),
      destroyVm: async () => {},
      stream: async function* () {
        order.push('start-2')
        order.push('end-2')
        yield { type: 'done', fullContent: '2' }
      }
    })

    expect(isMentionRunning('impayes', 'BAIL-1')).toBe(true)
    expect(isMentionRunning('impayes', 'BAIL-2')).toBe(false)

    releaseFirst()
    await Promise.all([p1, p2])

    expect(order).toEqual(['start-1', 'end-1', 'start-2', 'end-2'])
    expect(isMentionRunning('impayes', 'BAIL-1')).toBe(false)
  })

  it('records llm_runs with operation=mention and module', () => {
    recordLlmRun({
      operation: 'mention',
      status: 'success',
      startedAt: new Date().toISOString(),
      durationMs: 1200,
      convId: '0198f1a0-7b6c-7000-8000-000000000999',
      configId: 'mention',
      userEmail: 'alice@example.org',
      automationId: null,
      module: 'reclamations',
      provider: 'anthropic',
      model: 'claude-sonnet-5-6',
      responseModels: ['claude-sonnet-5-6'],
      reasoningEffort: 'medium',
      before: {
        input: 0,
        output: 0,
        cacheRead: 0,
        cacheWrite: 0,
        total: 0,
        cost: 0,
        contextUsage: null
      },
      after: {
        input: 100,
        output: 50,
        cacheRead: 0,
        cacheWrite: 0,
        total: 150,
        cost: 0.01,
        contextUsage: null
      },
      reasoning: '',
      error: null,
      tools: [],
      providerCost: null,
      retryCount: 0,
      compactions: []
    })
    const { runs } = listLlmRuns('7d', 0)
    expect(runs).toHaveLength(1)
    expect(runs[0]?.operation).toBe('mention')
  })

  it('triggers on editNote only when @pierre is newly added (not when already present)', () => {
    const note = createActivity('alice@example.org', {
      module: 'reclamations',
      targetRef: 'REC-1',
      type: 'note',
      content: 'Note initiale sans mention'
    })
    expect(note.mentions.some((m) => m.actor === '@agent')).toBe(false)

    const editedWithMention = patchActivity('alice@example.org', note.id, {
      operation: 'editNote',
      content: 'Note éditée @pierre merci'
    })
    expect(editedWithMention.mentions.some((m) => m.actor === '@agent')).toBe(true)
  })

  it('emits timeline lot <id_lot> in priority and resolves relocation instructions for relocation mentions', async () => {
    await writeSetup(
      'relocation/AGENTS.md',
      new TextEncoder().encode('Priorise les travaux de relocation.')
    )
    const relocUser: User = {
      email: 'alice@example.org',
      isAdministrator: false,
      moduleIds: ['relocation'],
      profileId: null
    }
    const activity = createActivity('alice@example.org', {
      module: 'relocation',
      targetRef: 'LOT-1::BAIL-1',
      type: 'note',
      content: '@pierre fais un point sur la relocation'
    })
    const calls: StreamCall[] = []
    const deps: Partial<MentionRunnerDeps> = {
      providerFingerprint: () => 'test-fp',
      destroyVm: async () => {},
      getActivityCounts: () => ({ notes: 1, tasks: 0 }),
      stream: async function* (
        convId,
        configId,
        prompt,
        _h,
        _s,
        _i,
        _a,
        options
      ): AsyncGenerator<CopilotChunk> {
        calls.push({
          convId,
          configId,
          prompt,
          knowledgeProfileId: options?.knowledgeProfileId,
          moduleInstructions: options?.moduleInstructions,
          vmGrant: options?.vmGrant,
          usage: options?.usage
        })
        yield { type: 'done', fullContent: 'ok' }
      }
    }

    await enqueueMentionReply(relocUser, activity, deps)
    expect(calls).toHaveLength(1)
    expect(calls[0]?.prompt).toContain('`timeline lot LOT-1`')
    expect(calls[0]?.moduleInstructions).toBe('Priorise les travaux de relocation.')
    expect(calls[0]?.vmGrant?.timeline?.allowedLotIds).toEqual(new Set(['LOT-1']))
  })
})
