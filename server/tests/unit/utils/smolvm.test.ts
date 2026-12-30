import { afterEach, describe, expect, it, spyOn } from 'bun:test'
import {
  chmodSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  rmSync,
  statSync,
  symlinkSync,
  writeFileSync
} from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { setDatastoreRoot } from '../../../utils/paths'
import {
  createPierreInstance,
  ensureReadableSmolvmTemplates,
  startSmolvmMachine,
  withVmCreationSlot
} from '../../../utils/smolvm'

const tempDirs: string[] = []

function makeTempDir(prefix: string): string {
  const dir = mkdtempSync(join(tmpdir(), prefix))
  tempDirs.push(dir)
  return dir
}

afterEach(() => {
  setDatastoreRoot(null)
  while (tempDirs.length > 0) {
    rmSync(tempDirs.pop()!, { recursive: true, force: true })
  }
})

describe('ensureReadableSmolvmTemplates', () => {
  it('follows nested symlinks, upgrades 0600 templates to 0644, and reports idempotency', () => {
    const root = makeTempDir('pierre-smolvm-perms-')
    const releaseDir = join(root, 'releases', '1.36.1')
    const currentLink = join(root, 'current')
    const binDir = join(root, 'bin')
    const binLink = join(binDir, 'smolvm')
    mkdirSync(releaseDir, { recursive: true })
    mkdirSync(binDir, { recursive: true })

    const realBin = join(releaseDir, 'smolvm')
    const storageTemplate = join(releaseDir, 'storage-template.ext4')
    const overlayTemplate = join(releaseDir, 'overlay-template.ext4')
    writeFileSync(realBin, '#!/bin/sh\n')
    chmodSync(realBin, 0o755)
    writeFileSync(storageTemplate, '')
    writeFileSync(overlayTemplate, '')
    chmodSync(storageTemplate, 0o600)
    chmodSync(overlayTemplate, 0o600)

    symlinkSync(releaseDir, currentLink)
    symlinkSync(join(currentLink, 'smolvm'), binLink)

    expect(ensureReadableSmolvmTemplates(binLink)).toBe(true)
    expect(statSync(storageTemplate).mode & 0o777).toBe(0o644)
    expect(statSync(overlayTemplate).mode & 0o777).toBe(0o644)

    expect(ensureReadableSmolvmTemplates(binLink)).toBe(false)
    expect(statSync(storageTemplate).mode & 0o777).toBe(0o644)
  })

  it('repairs templates extracted one after another across calls', () => {
    const root = makeTempDir('pierre-smolvm-partial-')
    const realBin = join(root, 'smolvm')
    const storageTemplate = join(root, 'storage-template.ext4')
    const overlayTemplate = join(root, 'overlay-template.ext4')
    writeFileSync(realBin, '#!/bin/sh\n')
    chmodSync(realBin, 0o755)
    writeFileSync(storageTemplate, '')
    chmodSync(storageTemplate, 0o600)

    expect(ensureReadableSmolvmTemplates(realBin)).toBe(true)
    expect(statSync(storageTemplate).mode & 0o777).toBe(0o644)

    writeFileSync(overlayTemplate, '')
    chmodSync(overlayTemplate, 0o600)
    expect(ensureReadableSmolvmTemplates(realBin)).toBe(true)
    expect(statSync(overlayTemplate).mode & 0o777).toBe(0o644)
    expect(ensureReadableSmolvmTemplates(realBin)).toBe(false)
  })

  it('ignores missing binary paths or unextracted templates without warning', () => {
    const root = makeTempDir('pierre-smolvm-missing-')
    const realBin = join(root, 'smolvm')
    writeFileSync(realBin, '#!/bin/sh\n')
    chmodSync(realBin, 0o755)

    const warnSpy = spyOn(console, 'warn').mockImplementation(() => {})
    try {
      expect(ensureReadableSmolvmTemplates(realBin)).toBe(false)
      expect(ensureReadableSmolvmTemplates(join(root, 'nonexistent'))).toBe(false)
      expect(warnSpy).not.toHaveBeenCalled()
    } finally {
      warnSpy.mockRestore()
    }
  })
})

describe('startSmolvmMachine', () => {
  it('retries across sequential lazy extraction of both templates until start succeeds', async () => {
    const root = makeTempDir('pierre-smolvm-start-retry-')
    const realBin = join(root, 'smolvm')
    const storageTemplate = join(root, 'storage-template.ext4')
    const overlayTemplate = join(root, 'overlay-template.ext4')
    writeFileSync(realBin, '#!/bin/sh\n')
    chmodSync(realBin, 0o755)

    let attempts = 0
    await startSmolvmMachine(
      'pierre-pool-0',
      { quiet: true },
      {
        exec: async (_name, quiet) => {
          expect(quiet).toBe(true)
          attempts += 1
          if (attempts === 1) {
            writeFileSync(storageTemplate, '')
            chmodSync(storageTemplate, 0o600)
            return { exitCode: 1, stderr: 'krun_start_enter returned: -22' }
          }
          if (attempts === 2) {
            writeFileSync(overlayTemplate, '')
            chmodSync(overlayTemplate, 0o600)
            return { exitCode: 1, stderr: 'krun_start_enter returned: -22' }
          }
          return { exitCode: 0, stderr: '' }
        },
        repairTemplates: () => ensureReadableSmolvmTemplates(realBin)
      }
    )

    expect(attempts).toBe(3)
    expect(statSync(storageTemplate).mode & 0o777).toBe(0o644)
    expect(statSync(overlayTemplate).mode & 0o777).toBe(0o644)
  })

  it('does not retry unrelated start failures and surfaces stderr or exit code', async () => {
    let attempts = 0
    await expect(
      startSmolvmMachine(
        'pierre-pool-1',
        { quiet: true },
        {
          exec: async () => {
            attempts += 1
            return { exitCode: 1, stderr: 'machine not found' }
          },
          repairTemplates: () => false
        }
      )
    ).rejects.toThrow('machine not found')
    expect(attempts).toBe(1)

    await expect(
      startSmolvmMachine(
        'pierre-pool-1',
        { quiet: true },
        {
          exec: async () => ({ exitCode: 42, stderr: '' }),
          repairTemplates: () => false
        }
      )
    ).rejects.toThrow('Failed to start VM pierre-pool-1 (exit 42)')
  })

  it('bounds retries even when template repair keeps reporting changes', async () => {
    let attempts = 0
    await expect(
      startSmolvmMachine('pierre-pool-2', undefined, {
        exec: async () => {
          attempts += 1
          return { exitCode: 1, stderr: 'persistent failure' }
        },
        repairTemplates: () => true
      })
    ).rejects.toThrow('persistent failure')
    expect(attempts).toBe(3)
  })
})

describe('createPierreInstance', () => {
  const convId = '0198f1a0-7b6c-7000-8000-000000000099'
  type ColdDeps = NonNullable<Parameters<typeof createPierreInstance>[3]>

  function makeProjectionFile(root: string): string {
    const file = join(root, 'projection.sqlite')
    writeFileSync(file, 'sqlite-dummy')
    return file
  }

  function makeDeps(overrides: Partial<ColdDeps> = {}) {
    const events: string[] = []
    const existing = new Set<string>()
    const fakePiProcess = { kill() {} } as never
    const deps: ColdDeps = {
      create: async (input) => {
        events.push(`create:${input.name}`)
        if (existing.has(input.name)) {
          throw new Error('machine already exists or is being created')
        }
        existing.add(input.name)
      },
      start: async (name) => {
        events.push(`start:${name}`)
      },
      spawn: (name) => {
        events.push(`spawn:${name}`)
        return { piProcess: fakePiProcess, thinkingLevel: 'medium' }
      },
      remove: async (name) => {
        events.push(`remove:${name}`)
        existing.delete(name)
      },
      ...overrides
    }
    return { deps, events, existing, fakePiProcess }
  }

  it('removes the created VM when start fails so a retry for the same conversation succeeds', async () => {
    const root = makeTempDir('pierre-cold-retry-')
    setDatastoreRoot(root)
    const projFile = makeProjectionFile(root)
    let failOnce = true
    const { deps, events, existing, fakePiProcess } = makeDeps({
      start: async (name) => {
        events.push(`start:${name}`)
        if (failOnce) {
          failOnce = false
          throw new Error('krun_start_enter returned: -22')
        }
      }
    })

    const logSpy = spyOn(console, 'log').mockImplementation(() => {})
    try {
      await expect(createPierreInstance(convId, 'default', projFile, deps)).rejects.toThrow(
        'krun_start_enter returned: -22'
      )
      expect(events).toEqual([`create:${convId}`, `start:${convId}`, `remove:${convId}`])
      expect(existing.size).toBe(0)

      const instance = await createPierreInstance(convId, 'default', projFile, deps)
      expect(instance.name).toBe(convId)
      expect(instance.fromPool).toBe(false)
      expect(instance.piProcess).toBe(fakePiProcess)
      expect(instance.thinkingLevel).toBe('medium')
      expect(existsSync(instance.workspacePath)).toBe(true)
      expect(existsSync(join(instance.knowledgePath, 'db.sqlite'))).toBe(true)
      expect(instance.knowledgePath.startsWith(`${instance.workspacePath}/`)).toBe(false)
      expect(existing.has(convId)).toBe(true)
      expect(events.at(-1)).toBe(`spawn:${convId}`)
    } finally {
      logSpy.mockRestore()
    }
  })

  it('removes the started VM inside the same high-priority slot if spawn throws', async () => {
    const root = makeTempDir('pierre-cold-spawn-')
    setDatastoreRoot(root)
    const projFile = makeProjectionFile(root)
    const { deps, events, existing } = makeDeps({
      spawn: () => {
        events.push('spawn:fail')
        throw new Error('spawn boom')
      }
    })

    let lowPromise!: Promise<void>
    deps.start = async (name) => {
      events.push(`start:${name}`)
      lowPromise = withVmCreationSlot(async () => {
        events.push('low-task')
      }, 'low')
    }

    await expect(createPierreInstance(convId, 'default', projFile, deps)).rejects.toThrow(
      'spawn boom'
    )
    await lowPromise

    expect(events).toEqual([
      `create:${convId}`,
      `start:${convId}`,
      'spawn:fail',
      `remove:${convId}`,
      'low-task'
    ])
    expect(existing.size).toBe(0)
  })

  it('does not remove a VM when create fails', async () => {
    const root = makeTempDir('pierre-cold-create-fail-')
    setDatastoreRoot(root)
    const projFile = makeProjectionFile(root)
    const { deps, events } = makeDeps({
      create: async (input) => {
        events.push(`create:${input.name}`)
        throw new Error('create failed')
      }
    })

    await expect(createPierreInstance(convId, 'default', projFile, deps)).rejects.toThrow(
      'create failed'
    )
    expect(events).toEqual([`create:${convId}`])
  })

  it('logs cleanup failure and preserves the original error if remove throws', async () => {
    const root = makeTempDir('pierre-cold-cleanup-fail-')
    setDatastoreRoot(root)
    const projFile = makeProjectionFile(root)
    const errorSpy = spyOn(console, 'error').mockImplementation(() => {})
    const { deps, events } = makeDeps({
      start: async (name) => {
        events.push(`start:${name}`)
        throw new Error('start boom')
      },
      remove: async (name) => {
        events.push(`remove:${name}`)
        throw new Error('cleanup boom')
      }
    })

    try {
      await expect(createPierreInstance(convId, 'default', projFile, deps)).rejects.toThrow(
        'start boom'
      )
      expect(events).toEqual([`create:${convId}`, `start:${convId}`, `remove:${convId}`])
      expect(errorSpy).toHaveBeenCalledTimes(1)
    } finally {
      errorSpy.mockRestore()
    }
  })
})
