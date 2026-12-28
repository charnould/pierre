import { chmodSync, mkdirSync, renameSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'

import {
  deriveAesGcmKey,
  deriveHmacKey,
  formatMasterKeyFile,
  generateMasterKeyEntry,
  parseMasterKeyFile
} from '../../shared/crypto'
import { datastorePaths, onDatastoreRootChange } from './paths'

export type MasterKeyState = {
  activeKid: string
  providersKeys: ReadonlyMap<string, CryptoKey>
  intakeHmacKey: Uint8Array
  intakeHmacKeys: ReadonlyArray<Uint8Array>
}

let state: MasterKeyState | null = null
let pending: Promise<MasterKeyState> | null = null

export function resetMasterKey(): void {
  if (state) {
    for (const key of state.intakeHmacKeys) key.fill(0)
  }
  state = null
  pending = null
}

onDatastoreRootChange(() => resetMasterKey())

function resolveMasterKeyPath(): { path: string; autoCreate: boolean } {
  const credentialsDir = Bun.env['CREDENTIALS_DIRECTORY']?.trim()
  if (credentialsDir) {
    return { path: join(credentialsDir, 'master_key'), autoCreate: false }
  }
  const explicit = Bun.env['PIERRE_KEY_FILE']?.trim()
  if (explicit) {
    return { path: explicit, autoCreate: false }
  }
  if (Bun.env['NODE_ENV'] === 'production') {
    throw new Error(
      'Clé maître introuvable (CREDENTIALS_DIRECTORY/master_key ou PIERRE_KEY_FILE requis).'
    )
  }
  return { path: join(datastorePaths().root, 'pierre.key'), autoCreate: true }
}

function ensureDevKeyFile(path: string): void {
  mkdirSync(dirname(path), { recursive: true })
  const entry = generateMasterKeyEntry('k1')
  const tmp = `${path}.${process.pid}.${Bun.randomUUIDv7()}.tmp`
  try {
    writeFileSync(tmp, formatMasterKeyFile([entry]), { mode: 0o600 })
    chmodSync(tmp, 0o600)
    renameSync(tmp, path)
  } finally {
    entry.raw.fill(0)
  }
}

export async function initMasterKey(): Promise<MasterKeyState> {
  const { path, autoCreate } = resolveMasterKeyPath()
  const file = Bun.file(path)
  if (!(await file.exists())) {
    if (!autoCreate) throw new Error(`Fichier de clé maître introuvable : ${path}`)
    ensureDevKeyFile(path)
  }

  const rawBytes = await Bun.file(path).bytes()
  let entries: ReturnType<typeof parseMasterKeyFile> = []
  try {
    entries = parseMasterKeyFile(rawBytes)
    const active = entries[0]!
    const providersKeys = new Map<string, CryptoKey>()
    const intakeHmacKeys: Uint8Array[] = []
    for (const entry of entries) {
      providersKeys.set(entry.kid, await deriveAesGcmKey(entry.raw, entry.kid, 'providers'))
      intakeHmacKeys.push(await deriveHmacKey(entry.raw, entry.kid, 'intake-session'))
    }
    const intakeHmacKey = intakeHmacKeys[0]!
    if (state) {
      for (const key of state.intakeHmacKeys) key.fill(0)
    }
    state = {
      activeKid: active.kid,
      providersKeys,
      intakeHmacKey,
      intakeHmacKeys
    }
    return state
  } finally {
    rawBytes.fill(0)
    for (const entry of entries) entry.raw.fill(0)
  }
}

export async function ensureMasterKey(): Promise<MasterKeyState> {
  if (state) return state
  pending ??= initMasterKey().finally(() => {
    pending = null
  })
  return pending
}

export function masterKey(): MasterKeyState {
  if (!state) throw new Error('La clé maître n’est pas initialisée.')
  return state
}
