import { describe, expect, it } from 'bun:test'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import {
  type CopilotChunk,
  resolveRuntimeToolsManifest,
  streamCopilot
} from '../../../utils/copilot-agent'
import type { NewLlmRun } from '../../../utils/llm-runs'
import { VM_TOOLS_RELPATH } from '../../../utils/vm-registry'

type EventListener = (event: Record<string, unknown>) => void

function makeFakePiClient(
  onPrompt?: (emit: (event: Record<string, unknown>) => void) => Promise<void> | void
) {
  const eventListeners = new Set<EventListener>()
  const closeListeners = new Set<() => void>()
  const sentRaw: Array<Record<string, unknown>> = []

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
        await onPrompt?.(emit)
        return { ok: true }
      }
      return { ok: true }
    }
  }

  return { client, eventListeners, closeListeners, sentRaw, emit }
}

describe('streamCopilot execution', () => {
  it('streams assistant text, cleans up listeners, and records usage on completion', async () => {
    const fake = makeFakePiClient((emit) => {
      queueMicrotask(() => {
        emit({
          type: 'message_update',
          assistantMessageEvent: { type: 'text_delta', delta: 'Bonjour ' }
        })
        emit({
          type: 'message_update',
          assistantMessageEvent: { type: 'text_delta', delta: 'PIERRE' }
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
      'claude-sonnet',
      undefined,
      undefined,
      'medium',
      {
        usage: { operation: 'chat', userEmail: 'ada@example.org' },
        deps: {
          hasVm: () => false,
          buildAgents: async () => {},
          acquireVm: async () => ({ piClient: fake.client, thinkingLevel: 'medium' }) as never,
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
      }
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
        'claude-sonnet',
        undefined,
        undefined,
        'medium',
        {
          deps: {
            hasVm: () => true,
            buildAgents: async () => {},
            acquireVm: async () => ({ piClient: fake.client, thinkingLevel: 'medium' }) as never,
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
        }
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
        'claude-sonnet',
        undefined,
        undefined,
        'medium',
        {
          deps: {
            hasVm: () => false,
            buildAgents: async () => {},
            acquireVm: async () => ({ piClient: fake.client, thinkingLevel: 'medium' }) as never,
            releaseVm: () => {},
            readAi: () =>
              ({
                type: 'anthropic',
                model: 'claude-sonnet',
                effort: 'medium'
              }) as never,
            recordLlmRun: () => {}
          }
        }
      )) {
        // consume
      }
    }

    await expect(run()).rejects.toThrow('context window')
    expect(fake.eventListeners.size).toBe(0)
    expect(fake.closeListeners.size).toBe(0)
  })

  it('resolves runtime tools per surface and writes .runtime/tools.json atomically to workRoot', async () => {
    expect(resolveRuntimeToolsManifest('default')).toEqual({
      tools: ['read', 'sql', 'ask_user'],
      skills: []
    })
    expect(
      resolveRuntimeToolsManifest('about', {
        timeline: {
          allowedLeaseIds: new Set(['BAIL-1']),
          allowLedger: false,
          allowedContexts: new Set(['reclamations'])
        }
      })
    ).toEqual({
      tools: ['read', 'sql', 'bash', 'edit', 'write', 'grep', 'find', 'ls', 'ask_user'],
      skills: ['carl', 'mario', 'timeline']
    })
    expect(
      resolveRuntimeToolsManifest('mention', {
        timeline: {
          allowedLeaseIds: new Set(['BAIL-1']),
          allowLedger: false,
          allowedContexts: new Set(['reclamations'])
        },
        activity: {
          module: 'reclamations',
          targetRef: 'REC-1',
          invoker: '@alice',
          sourceActivityId: 1,
          convId: 'conv-1',
          allowedTaskActions: ['Appeler'],
          maxNotes: 1,
          maxTasks: 5
        }
      })
    ).toEqual({
      tools: ['read', 'sql', 'bash', 'grep', 'find', 'ls'],
      skills: ['carl', 'mario', 'timeline', 'activite']
    })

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

      for await (const _chunk of streamCopilot(
        'conv-tools',
        'default',
        'Bonjour',
        'claude-sonnet',
        undefined,
        undefined,
        'medium',
        {
          deps: {
            hasVm: () => false,
            buildAgents: async () => {},
            acquireVm: async () =>
              ({
                instance: { workspacePath: workDir, slotWorkPath: workDir },
                piClient: fake.client,
                thinkingLevel: 'medium'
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
        }
      )) {
        // consume
      }

      const manifest = JSON.parse(await Bun.file(join(workDir, VM_TOOLS_RELPATH)).text())
      expect(manifest).toEqual({
        tools: ['read', 'sql', 'ask_user'],
        skills: []
      })
    } finally {
      await rm(workDir, { recursive: true, force: true })
    }
  })
})
