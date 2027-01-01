import { describe, expect, it } from 'bun:test'
import { existsSync } from 'node:fs'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import type { PreparedAiSession } from '../../../utils/ai-access'
import { type CopilotChunk, streamCopilot } from '../../../utils/copilot-agent'
import type { NewLlmRun } from '../../../utils/llm-runs'
import { VM_TOOLS_RELPATH } from '../../../utils/vm-registry'

type EventListener = (event: Record<string, unknown>) => void

function makeSession(overrides: Partial<PreparedAiSession> = {}): PreparedAiSession {
  return {
    capabilities: ['knowledge:reference', 'knowledge:public'],
    projection: {
      projectionKey: 'public',
      includeRecords: false,
      allowedActivitesModules: [],
      includeReference: true,
      visibilities: ['public'],
      restrictedSourceIds: []
    },
    runtimeTools: { tools: ['read', 'sql', 'ask_user'], skills: [] },
    accessFingerprint: 'fp-public',
    dossierJson: null,
    inlineDossier: false,
    vmGrant: null,
    capabilitiesMarkdown: '<capabilities>\n- public\n</capabilities>',
    ownerKey: null,
    ...overrides
  }
}

function makeFakePiClient(
  onPrompt?: (
    emit: (event: Record<string, unknown>) => void,
    message: string
  ) => Promise<void> | void
) {
  const eventListeners = new Set<EventListener>()
  const closeListeners = new Set<() => void>()
  const sentRaw: Array<Record<string, unknown>> = []
  const sentPrompts: string[] = []

  function emit(event: Record<string, unknown>) {
    for (const listener of eventListeners) listener(event)
  }

  const client = {
    onEvent(cb: EventListener) {
      eventListeners.add(cb)
      return () => {
        eventListeners.delete(cb)
      }
    },
    onClose(cb: () => void) {
      closeListeners.add(cb)
      return () => {
        closeListeners.delete(cb)
      }
    },
    sendRaw(cmd: Record<string, unknown>) {
      sentRaw.push(cmd)
    },
    async sendCommand(cmd: Record<string, unknown>) {
      if (cmd['type'] === 'get_session_stats') {
        return {
          data: {
            tokens: {
              input: 10,
              output: 5,
              cacheRead: 0,
              cacheWrite: 0,
              total: 15
            },
            cost: 0.01
          }
        }
      }
      if (cmd['type'] === 'prompt') {
        const message = typeof cmd['message'] === 'string' ? cmd['message'] : ''
        sentPrompts.push(message)
        await onPrompt?.(emit, message)
        return { ok: true }
      }
      return { ok: true }
    }
  }

  return { client, eventListeners, closeListeners, sentRaw, sentPrompts, emit }
}

function stubProjection() {
  return Promise.resolve({
    dbPath: join(tmpdir(), 'public.sqlite'),
    fingerprint: 'fp-proj',
    readme: '-- schema',
    tableNames: new Set<string>()
  })
}

describe('streamCopilot execution', () => {
  it('streams assistant text, cleans up listeners, and records usage on completion', async () => {
    const fake = makeFakePiClient((emit) => {
      queueMicrotask(() => {
        emit({
          type: 'message_update',
          assistantMessageEvent: { type: 'text_delta', contentIndex: 0, delta: 'Bonjour ' }
        })
        emit({
          type: 'message_update',
          assistantMessageEvent: { type: 'text_delta', contentIndex: 0, delta: 'PIERRE' }
        })
        emit({
          type: 'message_end',
          message: {
            role: 'assistant',
            content: [{ type: 'text', text: 'Bonjour PIERRE' }],
            stopReason: 'stop',
            model: 'claude-sonnet'
          }
        })
        emit({ type: 'agent_end' })
        emit({ type: 'agent_settled', status: 'completed' })
      })
    })

    const recordedRuns: NewLlmRun[] = []
    let released = 0
    const chunks: CopilotChunk[] = []
    for await (const chunk of streamCopilot(
      'conv-happy',
      'default',
      'Dis bonjour',
      {
        session: makeSession(),
        usage: { operation: 'chat', userEmail: 'ada@example.org' },
        deps: {
          ensureKnowledgeProjection: stubProjection,
          buildAgentsContent: () => '# AGENTS',
          acquireVm: async () =>
            ({
              entry: { piClient: fake.client, thinkingLevel: 'medium' },
              reused: false
            }) as never,
          releaseVm: () => {
            released += 1
          },
          readAi: () =>
            ({
              type: 'anthropic',
              model: 'claude-sonnet',
              effort: 'medium'
            }) as never,
          recordLlmRun: (run) => {
            recordedRuns.push(run)
          }
        }
      },
      'claude-sonnet',
      undefined,
      undefined,
      'medium'
    )) {
      chunks.push(chunk)
    }

    const done = chunks.find((c) => c.type === 'done')
    expect(done?.type === 'done' && done.fullContent).toBe('Bonjour PIERRE')
    expect(fake.eventListeners.size).toBe(0)
    expect(fake.closeListeners.size).toBe(0)
    expect(released).toBe(1)
    expect(recordedRuns).toHaveLength(1)
    expect(recordedRuns[0]?.status).toBe('success')
  })

  it('unsubscribes listeners and releases VM when sendCommand(prompt) throws', async () => {
    const fake = makeFakePiClient(() => {
      throw new Error('RPC prompt timeout')
    })

    let released = 0
    async function run() {
      for await (const _chunk of streamCopilot(
        'conv-fail-prompt',
        'default',
        'Bonjour',
        {
          session: makeSession(),
          deps: {
            ensureKnowledgeProjection: stubProjection,
            buildAgentsContent: () => '# AGENTS',
            acquireVm: async () =>
              ({
                entry: { piClient: fake.client, thinkingLevel: 'medium' },
                reused: true
              }) as never,
            releaseVm: () => {
              released += 1
            },
            readAi: () =>
              ({
                type: 'anthropic',
                model: 'claude-sonnet',
                effort: 'medium'
              }) as never,
            recordLlmRun: () => {}
          }
        },
        'claude-sonnet',
        undefined,
        undefined,
        'medium'
      )) {
        // consume
      }
    }

    await expect(run()).rejects.toThrow('RPC prompt timeout')
    expect(fake.eventListeners.size).toBe(0)
    expect(fake.closeListeners.size).toBe(0)
    expect(released).toBe(1)
  })

  it('propagates stopReason length as an error and cleans up listeners', async () => {
    const fake = makeFakePiClient((emit) => {
      queueMicrotask(() => {
        emit({
          type: 'message_end',
          message: {
            role: 'assistant',
            content: [{ type: 'text', text: 'Partiel' }],
            stopReason: 'length'
          }
        })
        emit({ type: 'agent_end' })
        emit({ type: 'agent_settled', status: 'completed' })
      })
    })

    async function run() {
      for await (const _chunk of streamCopilot(
        'conv-length',
        'default',
        'Longue réponse',
        {
          session: makeSession(),
          deps: {
            ensureKnowledgeProjection: stubProjection,
            buildAgentsContent: () => '# AGENTS',
            acquireVm: async () =>
              ({
                entry: { piClient: fake.client, thinkingLevel: 'medium' },
                reused: false
              }) as never,
            releaseVm: () => {},
            readAi: () =>
              ({
                type: 'anthropic',
                model: 'claude-sonnet',
                effort: 'medium'
              }) as never,
            recordLlmRun: () => {}
          }
        },
        'claude-sonnet',
        undefined,
        undefined,
        'medium'
      )) {
        // consume
      }
    }

    await expect(run()).rejects.toThrow('context window')
    expect(fake.eventListeners.size).toBe(0)
    expect(fake.closeListeners.size).toBe(0)
  })

  it('writes AGENTS.md only on !reused, writes .runtime/tools.json, and handles inline vs file dossier preload', async () => {
    const workDir = await mkdtemp(join(tmpdir(), 'pierre-runtime-tools-'))
    try {
      const fake = makeFakePiClient((emit) => {
        queueMicrotask(() => {
          emit({
            type: 'message_end',
            message: {
              role: 'assistant',
              content: [{ type: 'text', text: 'OK' }],
              stopReason: 'stop',
              model: 'claude-sonnet'
            }
          })
          emit({ type: 'agent_end' })
          emit({ type: 'agent_settled', status: 'completed' })
        })
      })

      let agentsBuildCalls = 0
      // Turn 1 (!reused) with inline dossier (< 24 KiB)
      for await (const _chunk of streamCopilot(
        'conv-inline',
        'repayment',
        'Exécute la mission.',
        {
          session: makeSession({
            dossierJson: '{"cible":{"type":"bail","id":"BAIL-1"}}',
            inlineDossier: true
          }),
          deps: {
            ensureKnowledgeProjection: stubProjection,
            buildAgentsContent: () => {
              agentsBuildCalls += 1
              return '# AGENTS TURN 1'
            },
            acquireVm: async () =>
              ({
                entry: {
                  instance: { workspacePath: workDir, slotWorkPath: workDir },
                  piClient: fake.client,
                  thinkingLevel: 'medium'
                },
                reused: false
              }) as never,
            releaseVm: () => {},
            readAi: () =>
              ({
                type: 'anthropic',
                model: 'claude-sonnet',
                effort: 'medium'
              }) as never,
            recordLlmRun: () => {}
          }
        },
        'claude-sonnet',
        undefined,
        undefined,
        'medium'
      )) {
        // consume
      }

      expect(agentsBuildCalls).toBe(1)
      expect(await Bun.file(join(workDir, 'AGENTS.md')).text()).toBe('# AGENTS TURN 1')
      expect(existsSync(join(workDir, 'dossier.json'))).toBe(false)
      expect(fake.sentPrompts[0]).toBe(
        '<dossier>\n{"cible":{"type":"bail","id":"BAIL-1"}}\n</dossier>\n\nExécute la mission.'
      )
      expect(JSON.parse(await Bun.file(join(workDir, VM_TOOLS_RELPATH)).text())).toEqual({
        tools: ['read', 'sql', 'ask_user'],
        skills: []
      })

      // Turn 2 (reused=true) does NOT rewrite AGENTS.md and does NOT re-inline <dossier>
      for await (const _chunk of streamCopilot(
        'conv-inline',
        'repayment',
        'Question suite',
        {
          session: makeSession({
            dossierJson: '{"cible":{"type":"bail","id":"BAIL-1"}}',
            inlineDossier: true
          }),
          deps: {
            ensureKnowledgeProjection: stubProjection,
            buildAgentsContent: () => {
              agentsBuildCalls += 1
              return '# AGENTS TURN 2'
            },
            acquireVm: async () =>
              ({
                entry: {
                  instance: { workspacePath: workDir, slotWorkPath: workDir },
                  piClient: fake.client,
                  thinkingLevel: 'medium'
                },
                reused: true
              }) as never,
            releaseVm: () => {},
            readAi: () =>
              ({
                type: 'anthropic',
                model: 'claude-sonnet',
                effort: 'medium'
              }) as never,
            recordLlmRun: () => {}
          }
        },
        'claude-sonnet',
        undefined,
        undefined,
        'medium'
      )) {
        // consume
      }

      expect(agentsBuildCalls).toBe(1)
      expect(await Bun.file(join(workDir, 'AGENTS.md')).text()).toBe('# AGENTS TURN 1')
      expect(fake.sentPrompts[1]).toBe('Question suite')

      // Large dossier (>= 24 KiB -> inlineDossier: false) writes /work/dossier.json instead of prefixing prompt
      const largeJson = JSON.stringify({ data: 'x'.repeat(25_000) })
      for await (const _chunk of streamCopilot(
        'conv-large',
        'repayment',
        'Exécute la mission.',
        {
          session: makeSession({
            dossierJson: largeJson,
            inlineDossier: false
          }),
          deps: {
            ensureKnowledgeProjection: stubProjection,
            buildAgentsContent: () => '# AGENTS LARGE',
            acquireVm: async () =>
              ({
                entry: {
                  instance: { workspacePath: workDir, slotWorkPath: workDir },
                  piClient: fake.client,
                  thinkingLevel: 'medium'
                },
                reused: false
              }) as never,
            releaseVm: () => {},
            readAi: () =>
              ({
                type: 'anthropic',
                model: 'claude-sonnet',
                effort: 'medium'
              }) as never,
            recordLlmRun: () => {}
          }
        },
        'claude-sonnet',
        undefined,
        undefined,
        'medium'
      )) {
        // consume
      }

      expect(fake.sentPrompts[2]).toBe('Exécute la mission.')
      expect(await Bun.file(join(workDir, 'dossier.json')).text()).toBe(largeJson)
    } finally {
      await rm(workDir, { recursive: true, force: true })
    }
  })

  it.each([
    [false, true],
    [true, false]
  ])('replays dossier and history only on a fresh VM (reused=%p)', async (reused, replayed) => {
    const fake = makeFakePiClient((emit) => {
      queueMicrotask(() => emit({ type: 'agent_settled', status: 'completed' }))
    })
    for await (const _chunk of streamCopilot(
      'conv-history',
      'about',
      'Et la fuite ?',
      {
        session: makeSession({ inlineDossier: true, dossierJson: '{"bail":1}' }),
        history: [{ role: 'user', text: 'Prépare mon rendez-vous' }],
        deps: {
          acquireVm: async () =>
            ({ reused, entry: { piClient: fake.client, thinkingLevel: 'medium' } }) as never,
          releaseVm: () => {},
          ensureKnowledgeProjection: stubProjection,
          readAi: () => ({ type: 'openrouter' }) as never
        }
      },
      'claude-sonnet',
      undefined,
      undefined,
      'medium'
    )) {
      // consume
    }
    expect(fake.sentPrompts[0]).toBe(
      replayed
        ? '<dossier>\n{"bail":1}\n</dossier>\n\n<echanges_precedents>\n[{"role":"user","text":"Prépare mon rendez-vous"}]\n</echanges_precedents>\n\nEt la fuite ?'
        : 'Et la fuite ?'
    )
  })
})
