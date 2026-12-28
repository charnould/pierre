import { chmodSync, existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { dirname } from 'node:path'

import { parseMasterKeyFile } from '../../../shared/crypto.ts'
import { publishFile } from './fs.ts'
import type { Runtime } from './system.ts'

export const ENV_KEYS = [
  'HOST',
  'PUBLIC_CHAT_PER_MINUTE',
  'SMOLVM_MAX_ACTIVE',
  'SMOLVM_POOL_SIZE',
  'SMOLVM_CPUS',
  'SMOLVM_MEMORY_MIB'
] as const

export type EnvKey = (typeof ENV_KEYS)[number]
export type EnvMap = Partial<Record<EnvKey, string>>

export type ParsedEnv = {
  host: string
  publicChatPerMinute: string
  smolvmMaxActive: string
  smolvmPoolSize: string
  smolvmCpus: string
  smolvmMemoryMib: string
}

export type ConfigureFlags = {
  host?: string
}

export type MergeResult = { ok: true; env: ParsedEnv } | { ok: false; error: string }

export const INSTALL_USAGE = ['Usage :', '  pierre install --host assistant.exemple.org', ''].join(
  '\n'
)

export function cleanHost(host: string): string {
  return host.replace(/^https?:\/\//, '').split('/')[0] ?? ''
}

export function readEnvMap(file: string): EnvMap {
  if (!existsSync(file)) return {}
  const map: EnvMap = {}
  for (const raw of readFileSync(file, 'utf8').split('\n')) {
    const line = raw.replace(/\r$/, '')
    const index = line.indexOf('=')
    if (index <= 0) continue
    const key = line.slice(0, index)
    if (!ENV_KEYS.includes(key as EnvKey)) continue
    map[key as EnvKey] = line.slice(index + 1)
  }
  return map
}

export function readEnvValue(file: string, key: EnvKey): string {
  return readEnvMap(file)[key] ?? ''
}

export function formatEnv(env: ParsedEnv): string {
  return [
    `HOST=${env.host}`,
    `PUBLIC_CHAT_PER_MINUTE=${env.publicChatPerMinute}`,
    `SMOLVM_MAX_ACTIVE=${env.smolvmMaxActive}`,
    `SMOLVM_POOL_SIZE=${env.smolvmPoolSize}`,
    `SMOLVM_CPUS=${env.smolvmCpus}`,
    `SMOLVM_MEMORY_MIB=${env.smolvmMemoryMib}`,
    ''
  ].join('\n')
}

export function writePrivate(file: string, content: string, mode = 0o600): void {
  mkdirSync(dirname(file), { recursive: true })
  const temporary = `${file}.${process.pid}.${randomHex(4)}.tmp`
  writeFileSync(temporary, content, { mode: 0o600 })
  chmodSync(temporary, mode)
  renameSync(temporary, file)
}

export function writeMasterKeyAtomic(file: string, content: string, mode = 0o400): void {
  mkdirSync(dirname(file), { recursive: true })
  const temporary = `${file}.${process.pid}.${randomHex(4)}.tmp`
  writeFileSync(temporary, content, { mode: 0o600 })
  chmodSync(temporary, mode)
  publishFile(temporary, file)
}

export function readMasterKeyInfo(file: string): { activeKid: string; count: number } | null {
  if (!existsSync(file)) return null
  let bytes: Uint8Array | null = null
  let entries: ReturnType<typeof parseMasterKeyFile> = []
  try {
    bytes = readFileSync(file)
    entries = parseMasterKeyFile(bytes)
    return { activeKid: entries[0]!.kid, count: entries.length }
  } catch {
    return null
  } finally {
    bytes?.fill(0)
    for (const entry of entries) entry.raw.fill(0)
  }
}

export function isConfigured(runtime: Runtime): boolean {
  const host = cleanHost(readEnvMap(runtime.paths.envFile).HOST ?? '')
  return Boolean(host) && readMasterKeyInfo(runtime.paths.keyFile) !== null
}

export function parseHostArgs(
  argv: string[]
): { ok: true; flags: ConfigureFlags } | { ok: false; error: string } {
  if (argv.length === 0 || argv[0] === '--help' || argv[0] === '-h') {
    return { ok: false, error: '' }
  }
  let host: string | undefined
  for (let index = 0; index < argv.length; index += 1) {
    const token = argv[index] ?? ''
    if (token.includes('=')) return { ok: false, error: `Écrivez ${token.split('=')[0]} VALEUR.` }
    if (token !== '--host') return { ok: false, error: `Option inconnue : ${token}` }
    if (host !== undefined) return { ok: false, error: 'Option dupliquée : --host' }
    const value = argv[index + 1]
    if (value === undefined || value.startsWith('--') || value.length === 0) {
      return { ok: false, error: '--host attend une valeur.' }
    }
    host = value
    index += 1
  }
  return { ok: true, flags: { host } }
}

const HOST_RE =
  /^(?:localhost|(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?|\d{1,3}(?:\.\d{1,3}){3})(?::\d{1,5})?$/i

export function mergeConfiguration(current: EnvMap, flags: ConfigureFlags): MergeResult {
  const host = cleanHost(flags.host ?? current.HOST ?? '')
  if (!host) return { ok: false, error: 'Le premier paramétrage exige --host.' }
  if (!HOST_RE.test(host)) return { ok: false, error: 'Le domaine est invalide.' }
  const publicChatPerMinute = current.PUBLIC_CHAT_PER_MINUTE || '600'
  const smolvmMaxActive = current.SMOLVM_MAX_ACTIVE || '96'
  const smolvmPoolSize = current.SMOLVM_POOL_SIZE || '4'
  const smolvmCpus = current.SMOLVM_CPUS || '2'
  const smolvmMemoryMib = current.SMOLVM_MEMORY_MIB || '512'
  const positive = [publicChatPerMinute, smolvmMaxActive, smolvmCpus, smolvmMemoryMib]
  if (!positive.every((value) => /^\d+$/.test(value) && Number(value) > 0)) {
    return {
      ok: false,
      error: 'Les capacités du serveur doivent être des entiers positifs.'
    }
  }
  if (!/^\d+$/.test(smolvmPoolSize)) {
    return {
      ok: false,
      error: 'SMOLVM_POOL_SIZE doit être un entier positif ou nul.'
    }
  }
  return {
    ok: true,
    env: {
      host,
      publicChatPerMinute,
      smolvmMaxActive,
      smolvmPoolSize,
      smolvmCpus,
      smolvmMemoryMib
    }
  }
}

function randomHex(size: number): string {
  const bytes = new Uint8Array(size)
  crypto.getRandomValues(bytes)
  return bytes.toHex()
}
