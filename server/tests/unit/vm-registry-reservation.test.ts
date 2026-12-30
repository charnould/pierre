import { describe, expect, spyOn, test } from 'bun:test'
import { mkdirSync, statSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

import { type ProcessedPiAttachments, processUploadedAttachments } from '../../utils/ai-attachments'
import { setDatastoreRoot, testDatastoreRoot } from '../../utils/paths'
import type { HotPoolVm } from '../../utils/smolvm'
import {
  getConversationKnowledgePath,
  getConversationUploadsPath,
  getConversationWorkspacePath,
  getWorkspacesPath
} from '../../utils/smolvm'
import {
  acquireVm,
  type AcquireVmDependencies,
  conversationReservationCount,
  destroyVm,
  destroyVmsForOwner,
  hasVm,
  invalidateAllVms,
  registerPendingUiRequest,
  releaseVm,
  reserveConversation,
  resolveVmBearerGrant,
  tryReserveConversation,
  VM_RUNTIME_DIR,
  VM_TOKEN_RELPATH,
  VM_TOOLS_RELPATH,
  vmOwnerKey,
  writeVmRuntimeTools
} from '../../utils/vm-registry'

const CONV_ID = '0198f1a0-7b6c-7000-8000-000000000001'

function fakeProcess() {
  return { kill() {} } as never
}

function fakeClient(overrides: Partial<Record<string, unknown>> = {}) {
  return {
    waitForReady: async () => {},
    dispose: () => {},
    sendCommand: async () => ({}),
    sendRaw: () => {},
    onEvent: () => () => {},
    onClose: () => () => {},
    ...overrides
  } as never
}

describe('VM registry conversation reservations', () => {
  test('reserves resident VM capacity before staging attachments', () => {
    const previous = Bun.env['SMOLVM_MAX_ACTIVE']
    Bun.env['SMOLVM_MAX_ACTIVE'] = '1'
    const release = tryReserveConversation('capacity-1')
    try {
      expect(release).toBeFunction()
      expect(tryReserveConversation('capacity-2')).toBeNull()
    } finally {
      release?.()
      if (previous === undefined) delete Bun.env['SMOLVM_MAX_ACTIVE']
      else Bun.env['SMOLVM_MAX_ACTIVE'] = previous
    }
    const next = tryReserveConversation('capacity-2')
    expect(next).toBeFunction()
    next?.()
  })

  test('replaces a mismatched VM immediately without deleting reserved staging', async () => {
    const root = testDatastoreRoot(`vm-reservation-${Bun.randomUUIDv7()}`)
    setDatastoreRoot(root)
    const events: string[] = []
    const disposed: string[] = []
    const logSpy = spyOn(console, 'log').mockImplementation(() => {})
    const warnSpy = spyOn(console, 'warn').mockImplementation(() => {})
    let staged: ProcessedPiAttachments | undefined

    const dependencies: AcquireVmDependencies = {
      takePoolVm: () => undefined,
      createInstance: async (convId, configId) => {
        events.push(`create:${configId}`)
        return {
          name: `${convId}:${configId}`,
          knowledgePath: getConversationKnowledgePath(configId, convId),
          workspacePath: getConversationWorkspacePath(configId, convId),
          fromPool: false,
          piProcess: fakeProcess(),
          thinkingLevel: 'medium'
        }
      },
      activateHotPoolVm: async () => {
        throw new Error('pool should not be used')
      },
      recyclePoolVm: async () => {},
      destroyColdMachine: async (name) => {
        events.push(`destroy:${name.split(':').at(-1)}`)
      },
      createClient: (instance) =>
        fakeClient({
          dispose: () => disposed.push(instance.name.split(':').at(-1) ?? '')
        })
    }

    let releaseFirst: () => void = () => {}
    let releaseSecond: () => void = () => {}
    try {
      await acquireVm(CONV_ID, 'old-config', {
        projectionDbPath: join(root, 'p.sqlite'),
        ownerKey: null,
        accessFingerprint: 'fp-old',
        vmGrant: null,
        dependencies
      })
      releaseVm(CONV_ID)
      releaseFirst = reserveConversation(CONV_ID)
      releaseSecond = reserveConversation(CONV_ID)

      staged = await processUploadedAttachments(
        [new File(['keep'], 'request.txt', { type: 'text/plain' })],
        getWorkspacesPath('new-config'),
        'request',
        CONV_ID
      )
      const stagingPath = getConversationUploadsPath('new-config', CONV_ID)
      const inodeBefore = (await Bun.file(stagingPath).stat()).ino

      await destroyVm(CONV_ID)
      await acquireVm(CONV_ID, 'new-config', {
        projectionDbPath: join(root, 'p.sqlite'),
        ownerKey: null,
        accessFingerprint: 'fp-new',
        vmGrant: null,
        dependencies
      })

      expect(events).toEqual(['create:old-config', 'destroy:old-config', 'create:new-config'])
      expect(disposed).toEqual(['old-config'])
      expect(await Bun.file(`${stagingPath}/request.txt`).text()).toBe('keep')
      expect((await Bun.file(stagingPath).stat()).ino).toBe(inodeBefore)

      releaseFirst()
      expect(conversationReservationCount(CONV_ID)).toBe(1)
      expect(events).not.toContain('destroy:new-config')
      releaseSecond()
      expect(conversationReservationCount(CONV_ID)).toBe(0)
      expect(events).not.toContain('destroy:new-config')
      expect((await Bun.file(stagingPath).stat()).ino).toBe(inodeBefore)

      staged.claim()
      releaseVm(CONV_ID)
      await destroyVm(CONV_ID)
      expect(events).toContain('destroy:new-config')
      expect(await Bun.file(stagingPath).exists()).toBe(false)
    } finally {
      releaseSecond()
      releaseFirst()
      await staged?.rollback()
      await destroyVm(CONV_ID)
      await Bun.spawn(['rm', '-rf', root]).exited
      logSpy.mockRestore()
      warnSpy.mockRestore()
      setDatastoreRoot(null)
    }
  })

  test('invalidates idle VMs, defers active work, and refreshes pool providers', async () => {
    const root = testDatastoreRoot(`vm-invalidation-${Bun.randomUUIDv7()}`)
    setDatastoreRoot(root)
    const destroyed: string[] = []
    let refreshed = 0
    const dependencies: AcquireVmDependencies = {
      takePoolVm: () => undefined,
      createInstance: async (convId, configId) => ({
        name: convId,
        knowledgePath: getConversationKnowledgePath(configId, convId),
        workspacePath: getConversationWorkspacePath(configId, convId),
        fromPool: false,
        piProcess: fakeProcess(),
        thinkingLevel: 'medium'
      }),
      activateHotPoolVm: async () => {
        throw new Error('pool should not be used')
      },
      recyclePoolVm: async () => {},
      destroyColdMachine: async (name) => {
        destroyed.push(name)
      },
      createClient: () => fakeClient()
    }
    const idle = '0198f1a0-7b6c-7000-8000-000000000002'
    const active = '0198f1a0-7b6c-7000-8000-000000000003'

    try {
      await acquireVm(idle, 'default', {
        projectionDbPath: join(root, 'p.sqlite'),
        ownerKey: null,
        accessFingerprint: 'fp-1',
        vmGrant: null,
        dependencies
      })
      releaseVm(idle)
      await acquireVm(active, 'default', {
        projectionDbPath: join(root, 'p.sqlite'),
        ownerKey: null,
        accessFingerprint: 'fp-1',
        vmGrant: null,
        dependencies
      })

      await invalidateAllVms(async () => {
        refreshed += 1
      })
      expect(destroyed).toEqual([idle])
      expect(refreshed).toBe(1)

      releaseVm(active)
      await Bun.sleep(0)
      expect(destroyed).toEqual([idle, active])
    } finally {
      await destroyVm(idle)
      await destroyVm(active)
      await Bun.spawn(['rm', '-rf', root]).exited
      setDatastoreRoot(null)
    }
  })

  test('acquires hot pool VM with zero RPC and incrementally syncs turn-2 uploads into slotWorkPath', async () => {
    const root = testDatastoreRoot(`vm-hot-pool-${Bun.randomUUIDv7()}`)
    setDatastoreRoot(root)
    const slotKnowledgePath = join(root, 'workspaces', '_pool', 'pierre-pool-0', 'knowledge')
    const slotWorkPath = join(root, 'workspaces', '_pool', 'pierre-pool-0', 'work')
    mkdirSync(slotKnowledgePath, { recursive: true })
    mkdirSync(slotWorkPath, { recursive: true })

    let waitForReadyCalls = 0
    const commandsSent: string[] = []
    const recycled: string[] = []
    const hotClient = fakeClient({
      waitForReady: async () => {
        waitForReadyCalls += 1
      },
      sendCommand: async (cmd: { type: string }) => {
        commandsSent.push(cmd.type)
        return {}
      }
    })
    let nextSlot: HotPoolVm | undefined = {
      name: 'pierre-pool-0',
      slotKnowledgePath,
      slotWorkPath,
      piProcess: fakeProcess(),
      piClient: hotClient,
      providerFingerprint: 'fp-hot',
      thinkingLevel: 'high',
      detachWatcher: () => {}
    }

    const dependencies: AcquireVmDependencies = {
      takePoolVm: () => {
        const current = nextSlot
        nextSlot = undefined
        return current
      },
      activateHotPoolVm: async (slot, knowledgePath, workspacePath) => ({
        name: slot.name,
        knowledgePath,
        workspacePath,
        slotWorkPath: slot.slotWorkPath,
        fromPool: true,
        piProcess: slot.piProcess!,
        piClient: slot.piClient!,
        thinkingLevel: slot.thinkingLevel ?? 'medium'
      }),
      createInstance: async () => {
        throw new Error('cold creation should not run on hot hit')
      },
      recyclePoolVm: async (name) => {
        recycled.push(name)
      },
      destroyColdMachine: async () => {
        throw new Error('cold destroy should not run for pool VM')
      },
      createClient: () => {
        throw new Error('createClient should not run when hot piClient is ready')
      }
    }

    const convId = '0198f1a0-7b6c-7000-8000-000000000020'
    try {
      const turn1 = await acquireVm(convId, 'default', {
        projectionDbPath: join(root, 'public.sqlite'),
        ownerKey: null,
        accessFingerprint: 'fp-hot',
        vmGrant: null,
        dependencies
      })
      expect(turn1.reused).toBe(false)
      expect(turn1.entry.piClient).toBe(hotClient)
      expect(turn1.entry.thinkingLevel).toBe('high')
      expect(waitForReadyCalls).toBe(0)
      expect(commandsSent).toEqual([])
      releaseVm(convId)

      // Stage a turn-2 upload in canonical conversation uploads dir
      const uploadsDir = getConversationUploadsPath('default', convId)
      mkdirSync(uploadsDir, { recursive: true })
      const turn2File = join(uploadsDir, 'facture.pdf')
      writeFileSync(turn2File, '%PDF-turn-2')
      const canonicalInode = statSync(turn2File).ino

      const turn2 = await acquireVm(convId, 'default', {
        projectionDbPath: join(root, 'public.sqlite'),
        ownerKey: null,
        accessFingerprint: 'fp-hot',
        vmGrant: null,
        dependencies
      })
      expect(turn2.reused).toBe(true)
      expect(turn2.entry).toBe(turn1.entry)
      const slotUploadedFile = join(slotWorkPath, '_uploads', 'facture.pdf')
      expect(statSync(slotUploadedFile).ino).toBe(canonicalInode)

      releaseVm(convId)
      await destroyVm(convId)
      expect(recycled).toEqual(['pierre-pool-0'])
    } finally {
      await destroyVm(convId)
      await Bun.spawn(['rm', '-rf', root]).exited
      setDatastoreRoot(null)
    }
  })

  test('reuses hot pool VMs for report runs without respawning Pi and writes .runtime/tools.json atomically', async () => {
    const root = testDatastoreRoot(`vm-hot-report-${Bun.randomUUIDv7()}`)
    setDatastoreRoot(root)
    const calls: Array<{ kind: 'pool' | 'create'; configId: string }> = []
    let poolNext: HotPoolVm | undefined = {
      name: 'pierre-pool-1',
      slotKnowledgePath: join(root, 'k'),
      slotWorkPath: join(root, 'w'),
      piProcess: fakeProcess(),
      piClient: fakeClient(),
      providerFingerprint: 'fp',
      thinkingLevel: 'medium',
      detachWatcher: () => {}
    }
    const dependencies: AcquireVmDependencies = {
      takePoolVm: () => {
        const current = poolNext
        poolNext = undefined
        return current
      },
      activateHotPoolVm: async (slot, knowledgePath, workspacePath) => {
        calls.push({ kind: 'pool', configId: knowledgePath.split('/').at(-1) ?? '' })
        return {
          name: slot.name,
          knowledgePath,
          workspacePath,
          slotWorkPath: slot.slotWorkPath,
          fromPool: true,
          piProcess: slot.piProcess!,
          piClient: slot.piClient!,
          thinkingLevel: 'medium'
        }
      },
      createInstance: async (convId, configId) => {
        calls.push({ kind: 'create', configId })
        return {
          name: convId,
          knowledgePath: getConversationKnowledgePath(configId, convId),
          workspacePath: getConversationWorkspacePath(configId, convId),
          fromPool: false,
          piProcess: fakeProcess(),
          thinkingLevel: 'medium'
        }
      },
      recyclePoolVm: async () => {},
      destroyColdMachine: async () => {},
      createClient: () => fakeClient()
    }
    const reportConv = '0198f1a0-7b6c-7000-8000-000000000010'
    const chatConv = '0198f1a0-7b6c-7000-8000-000000000011'

    try {
      const reportAcquired = await acquireVm(reportConv, 'report', {
        projectionDbPath: join(root, 'report.sqlite'),
        ownerKey: 'automation:a1',
        accessFingerprint: 'fp-rep',
        vmGrant: null,
        dependencies
      })
      writeVmRuntimeTools(reportAcquired.entry.instance.slotWorkPath!, {
        tools: ['read', 'sql', 'bash', 'grep', 'find', 'ls'],
        skills: ['carl', 'mario']
      })
      const toolsFile = join(reportAcquired.entry.instance.slotWorkPath!, VM_TOOLS_RELPATH)
      expect(VM_RUNTIME_DIR).toBe('.runtime')
      expect(JSON.parse(await Bun.file(toolsFile).text())).toEqual({
        tools: ['read', 'sql', 'bash', 'grep', 'find', 'ls'],
        skills: ['carl', 'mario']
      })
      releaseVm(reportConv)
      await acquireVm(chatConv, 'default', {
        projectionDbPath: join(root, 'public.sqlite'),
        ownerKey: null,
        accessFingerprint: 'fp-pub',
        vmGrant: null,
        dependencies
      })
      releaseVm(chatConv)
      expect(calls).toEqual([
        { kind: 'pool', configId: 'report.sqlite' },
        { kind: 'create', configId: 'default' }
      ])
    } finally {
      await destroyVm(reportConv)
      await destroyVm(chatConv)
      await Bun.spawn(['rm', '-rf', root]).exited
      setDatastoreRoot(null)
    }
  })

  test('destroyVmsForOwner immediately revokes Bearer grants, cancels UI requests, destroys idle VMs, and aborts active VMs', async () => {
    const root = testDatastoreRoot(`vm-owner-revoke-${Bun.randomUUIDv7()}`)
    setDatastoreRoot(root)
    const destroyed: string[] = []
    const rawSent: Array<{ convId: string; payload: Record<string, unknown> }> = []
    let uiSettled = 0

    const dependencies: AcquireVmDependencies = {
      takePoolVm: () => undefined,
      createInstance: async (convId, configId) => ({
        name: convId,
        knowledgePath: getConversationKnowledgePath(configId, convId),
        workspacePath: getConversationWorkspacePath(configId, convId),
        fromPool: false,
        piProcess: fakeProcess(),
        thinkingLevel: 'medium'
      }),
      activateHotPoolVm: async () => {
        throw new Error('pool should not be used')
      },
      recyclePoolVm: async () => {},
      destroyColdMachine: async (name) => {
        destroyed.push(name)
      },
      createClient: (instance) =>
        fakeClient({
          sendRaw: (payload: Record<string, unknown>) => {
            rawSent.push({ convId: instance.name, payload })
          }
        })
    }

    const aliceIdle = '0198f1a0-7b6c-7000-8000-000000000031'
    const aliceActive = '0198f1a0-7b6c-7000-8000-000000000032'
    const bobIdle = '0198f1a0-7b6c-7000-8000-000000000033'
    const grant = {
      timeline: {
        maxCalls: 30,
        allowedModules: new Set(['reclamations' as const])
      }
    }

    function fakeContext(token: string) {
      return {
        req: {
          header: (name: string) => (name === 'authorization' ? `Bearer ${token}` : undefined)
        }
      } as never
    }

    try {
      await acquireVm(aliceIdle, 'default', {
        projectionDbPath: join(root, 'p.sqlite'),
        ownerKey: 'staff:alice@example.org',
        accessFingerprint: 'fp-a',
        vmGrant: grant,
        dependencies
      })
      releaseVm(aliceIdle)
      await acquireVm(aliceActive, 'default', {
        projectionDbPath: join(root, 'p.sqlite'),
        ownerKey: 'staff:alice@example.org',
        accessFingerprint: 'fp-a',
        vmGrant: grant,
        dependencies
      })
      await acquireVm(bobIdle, 'default', {
        projectionDbPath: join(root, 'p.sqlite'),
        ownerKey: 'staff:bob@example.org',
        accessFingerprint: 'fp-b',
        vmGrant: grant,
        dependencies
      })
      releaseVm(bobIdle)

      expect(vmOwnerKey(aliceIdle)).toBe('staff:alice@example.org')
      expect(vmOwnerKey(bobIdle)).toBe('staff:bob@example.org')

      const activeTokenPath = join(
        getConversationWorkspacePath('default', aliceActive),
        VM_TOKEN_RELPATH
      )
      const bobTokenPath = join(getConversationWorkspacePath('default', bobIdle), VM_TOKEN_RELPATH)
      const activeToken = (await Bun.file(activeTokenPath).text()).trim()
      const bobToken = (await Bun.file(bobTokenPath).text()).trim()
      expect(resolveVmBearerGrant(fakeContext(activeToken)).ok).toBe(true)
      expect(resolveVmBearerGrant(fakeContext(bobToken)).ok).toBe(true)

      expect(
        registerPendingUiRequest(
          aliceActive,
          { requestId: 'req-1', toolCallId: 'tc-1', responseSecret: 'sec-1' },
          () => {
            uiSettled += 1
          }
        )
      ).toBe(true)

      await destroyVmsForOwner('staff:alice@example.org')

      // Idle VM destroyed immediately, active VM aborted & Bearer revoked immediately, Bob untouched
      expect(destroyed).toEqual([aliceIdle])
      expect(hasVm(aliceIdle)).toBe(false)
      expect(hasVm(aliceActive)).toBe(true)
      expect(hasVm(bobIdle)).toBe(true)
      expect(resolveVmBearerGrant(fakeContext(activeToken)).ok).toBe(false)
      expect(resolveVmBearerGrant(fakeContext(bobToken)).ok).toBe(true)
      expect(uiSettled).toBe(1)
      expect(rawSent).toContainEqual({
        convId: aliceActive,
        payload: { type: 'extension_ui_response', id: 'req-1', cancelled: true }
      })
      expect(rawSent).toContainEqual({
        convId: aliceActive,
        payload: { type: 'abort' }
      })

      // Once active request finishes, deferred destruction tears down aliceActive
      releaseVm(aliceActive)
      await Bun.sleep(0)
      expect(destroyed).toEqual([aliceIdle, aliceActive])
      expect(hasVm(aliceActive)).toBe(false)
    } finally {
      await destroyVm(aliceIdle)
      await destroyVm(aliceActive)
      await destroyVm(bobIdle)
      await Bun.spawn(['rm', '-rf', root]).exited
      setDatastoreRoot(null)
    }
  })
})
