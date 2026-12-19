import { existsSync } from 'node:fs'
import { isAbsolute, join, relative, resolve } from 'node:path'

import microvmVersions from '../microvm/versions.json' with { type: 'json' }

// In the compiled executable every module shares the entry directory, and --asset
// lands next to it. In the repo, this file lives in server/utils.
const moduleDir = import.meta.dir
export const SERVER_ROOT = existsSync(join(moduleDir, 'assets/dist/manifest.json'))
  ? moduleDir
  : resolve(moduleDir, '..')

export const COMMUNITY_KNOWLEDGE_DIR = existsSync(join(SERVER_ROOT, 'knowledge'))
  ? join(SERVER_ROOT, 'knowledge')
  : resolve(SERVER_ROOT, '../docs/public/core-intelligence-hlm/knowledge')

// Set by systemd on the VPS. Absent on the Mac, where everything stays in the repo.
const PIERRE_HOME = Bun.env['PIERRE_HOME'] || undefined
const DATASTORES_ROOT = PIERRE_HOME ?? join(SERVER_ROOT, 'datastores')

export const CARL_DIR = PIERRE_HOME
  ? join(PIERRE_HOME, 'models', 'carl')
  : join(SERVER_ROOT, 'models', 'carl')

export const SPEECH_DIR = PIERRE_HOME
  ? join(PIERRE_HOME, 'models', 'speech')
  : join(SERVER_ROOT, 'models', 'speech')

let datastoreRoot = DATASTORES_ROOT
const rootChangeListeners = new Set<() => void>()

export function onDatastoreRootChange(listener: () => void): void {
  rootChangeListeners.add(listener)
}

export function setDatastoreRoot(root: string | null): void {
  datastoreRoot = root ?? DATASTORES_ROOT
  for (const listener of rootChangeListeners) listener()
}

export function testDatastoreRoot(label: string): string {
  return join(DATASTORES_ROOT, `.test-${label}`)
}

export function testDatastorePaths(label: string) {
  const root = testDatastoreRoot(label)
  return {
    root,
    database: join(root, 'datastore.sqlite'),
    knowledge: join(root, 'knowledge')
  } as const
}

export function datastorePaths() {
  const root = datastoreRoot
  return {
    root,
    database: join(root, 'datastore.sqlite'),
    knowledge: join(root, 'knowledge')
  } as const
}

export function resolvePathWithin(root: string, ...segments: string[]): string {
  const resolvedRoot = resolve(root)
  const candidate = resolve(resolvedRoot, ...segments)
  const relativePath = relative(resolvedRoot, candidate)
  if (relativePath === '' || (!relativePath.startsWith('..') && !isAbsolute(relativePath))) {
    return candidate
  }
  throw new Error('Resolved path escapes its root')
}

export const SMOLMACHINE_PATH = PIERRE_HOME
  ? join(PIERRE_HOME, 'server', 'current', 'pierre-linux-amd64.smolmachine')
  : join(
      SERVER_ROOT,
      'microvm',
      'build',
      process.platform === 'darwin'
        ? 'pierre-darwin-arm64.smolmachine'
        : 'pierre-linux-amd64.smolmachine'
    )

export const SMOLVM_BIN = PIERRE_HOME
  ? 'smolvm'
  : join(
      SERVER_ROOT,
      'microvm',
      '.tools',
      process.platform === 'darwin' ? 'darwin-arm64' : 'linux-amd64',
      `smolvm-${microvmVersions.smolvm.version}-${process.platform === 'darwin' ? 'darwin-arm64' : 'linux-x86_64'}`,
      'smolvm'
    )
