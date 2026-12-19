import { existsSync, mkdirSync } from 'node:fs'
import { dirname, join } from 'node:path'

import { formatMasterKeyFile, generateMasterKeyEntry } from '../../../shared/crypto.ts'
import {
  ENV_KEYS,
  formatEnv,
  mergeConfiguration,
  readEnvValue,
  readMasterKeyInfo,
  writeMasterKeyAtomic,
  writePrivate
} from '../lib/config.ts'
import type { Context } from '../lib/system.ts'

const SERVER_ENV = '/etc/pierre.env'
const SERVER_KEY = '/etc/pierre.key'

function resolveDevKeyFile(ctx: Context): string {
  const explicit = ctx.runtime.env['PIERRE_KEY_FILE']?.trim()
  if (explicit) return explicit
  return join(dirname(ctx.runtime.paths.envFile), 'pierre.key')
}

export function printEnv(ctx: Context, keyFileOverride?: string): number {
  if (!existsSync(ctx.runtime.paths.envFile)) {
    ctx.runtime.writeErr('PIERRE n’est pas configuré.\n')
    return 1
  }
  for (const key of ENV_KEYS) {
    ctx.runtime.writeOut(`${key}=${readEnvValue(ctx.runtime.paths.envFile, key)}\n`)
  }
  const keyFile = keyFileOverride ?? ctx.runtime.paths.keyFile
  const keyInfo = readMasterKeyInfo(keyFile)
  if (keyInfo) {
    ctx.runtime.writeOut(`MASTER_KEY_KID=${keyInfo.activeKid}\n`)
  }
  return 0
}

export function initEnv(ctx: Context): number {
  const file = ctx.runtime.paths.envFile
  if (file === SERVER_ENV) {
    ctx.runtime.writeErr('bun server:env n’écrit pas /etc/pierre.env.\n')
    return 1
  }
  const keyFile = resolveDevKeyFile(ctx)
  if (keyFile === SERVER_KEY) {
    ctx.runtime.writeErr('bun server:env n’écrit pas /etc/pierre.key.\n')
    return 1
  }
  if (!existsSync(file)) {
    const merged = mergeConfiguration({}, { host: 'localhost' })
    if (!merged.ok) {
      ctx.runtime.writeErr(`${merged.error}\n`)
      return 1
    }
    mkdirSync(dirname(file), { recursive: true })
    writePrivate(file, formatEnv(merged.env))
  }
  if (!existsSync(keyFile)) {
    const entry = generateMasterKeyEntry('k1')
    try {
      writeMasterKeyAtomic(keyFile, formatMasterKeyFile([entry]), 0o600)
    } finally {
      entry.raw.fill(0)
    }
  }
  return printEnv(ctx, keyFile)
}
