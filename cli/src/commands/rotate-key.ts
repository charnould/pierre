import { Database } from 'bun:sqlite'
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'

import {
  deriveAesGcmKey,
  formatMasterKeyFile,
  generateMasterKeyEntry,
  type MasterKeyEntry,
  nextKeyId,
  openAesGcm,
  parseMasterKeyFile,
  sealAesGcm
} from '../../../shared/crypto.ts'
import { isConfigured, writeMasterKeyAtomic } from '../lib/config.ts'
import { printServiceFailure, waitForBody } from '../lib/server-service.ts'
import { type Context, must } from '../lib/system.ts'
import { done, failed, spin } from '../lib/text.ts'

const PROVIDERS_KEY = 'providers'
const PROVIDERS_AADS = ['settings:providers:v3', 'settings:providers:v2'] as const
const encoder = new TextEncoder()
const decoder = new TextDecoder()

async function openStoredProviders(
  providersKeys: ReadonlyMap<string, CryptoKey>,
  payload: string
): Promise<{ plaintext: string; aad: string }> {
  let lastError: unknown
  for (const aad of PROVIDERS_AADS) {
    try {
      const plaintext = await openAesGcm(providersKeys, payload, aad)
      return { plaintext, aad }
    } catch (error) {
      if (error instanceof Error && error.message.includes('absente de pierre.key')) throw error
      lastError = error
    }
  }
  throw lastError
}

export async function rotateKey(ctx: Context, argv: string[] = []): Promise<number> {
  let revokeOtto = false
  for (const arg of argv) {
    if (arg === '--revoke-otto') {
      revokeOtto = true
      continue
    }
    failed(ctx, 'Usage : pierre rotate-key [--revoke-otto]')
    return 2
  }

  const { bin, home, keyFile } = ctx.runtime.paths
  if (!existsSync(bin) || !isConfigured(ctx.runtime)) {
    failed(ctx, 'Les services ne sont pas installés.')
    return 1
  }
  const live = join(home, 'datastore.sqlite')
  if (!existsSync(live)) {
    failed(ctx, 'Base introuvable.')
    return 1
  }

  let newKid = ''
  try {
    await spin(ctx, 'Rotation de la clé maître', async () => {
      let rawBytes: Uint8Array | null = null
      let existing: MasterKeyEntry[] = []
      let nextEntry: MasterKeyEntry | null = null
      let serviceStopped = false
      try {
        // Stop service before rotating so no live writer races on settings['providers'].
        await must(ctx.runtime, 'systemctl', ['stop', 'pierre'])
        serviceStopped = true

        // Step 1: persist [new, ...existing] atomically (0400 + fsync + rename)
        rawBytes = readFileSync(keyFile)
        existing = parseMasterKeyFile(rawBytes)
        nextEntry = generateMasterKeyEntry(nextKeyId(existing))
        newKid = nextEntry.kid
        const combined = [nextEntry, ...existing]
        writeMasterKeyAtomic(keyFile, formatMasterKeyFile(combined), 0o400)

        const providersKeys = new Map<string, CryptoKey>()
        for (const entry of combined) {
          providersKeys.set(entry.kid, await deriveAesGcmKey(entry.raw, entry.kid, 'providers'))
        }
        const nextProviderKey = providersKeys.get(nextEntry.kid)!

        // Step 2: re-encrypt settings['providers'] and purge sessions (+ optional otto_tokens)
        const db = new Database(live)
        try {
          db.run('PRAGMA busy_timeout = 5000')
          db.run('PRAGMA foreign_keys = ON')
          db.run('BEGIN IMMEDIATE')
          try {
            const row = db
              .query<{ value: Uint8Array }, [string]>('SELECT value FROM settings WHERE key = ?')
              .get(PROVIDERS_KEY)
            if (row) {
              const { plaintext, aad } = await openStoredProviders(
                providersKeys,
                decoder.decode(row.value)
              )
              const resealed = await sealAesGcm(nextProviderKey, nextEntry.kid, plaintext, aad)
              db.run(
                'INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value',
                [PROVIDERS_KEY, encoder.encode(resealed)]
              )
            }
            db.run('DELETE FROM sessions')
            if (revokeOtto) db.run('DELETE FROM otto_tokens')
            db.run('COMMIT')
          } catch (error) {
            db.run('ROLLBACK')
            if (existing.length > 0) {
              writeMasterKeyAtomic(keyFile, formatMasterKeyFile(existing), 0o400)
            }
            throw error
          }
        } finally {
          db.close()
        }

        // Step 3: restart and verify health before pruning previous keys
        await must(ctx.runtime, 'systemctl', ['start', 'pierre'])
        serviceStopped = false
        if (!(await waitForBody(ctx.runtime, 'http://127.0.0.1:3000/up', 120))) {
          throw new Error('Le serveur n’a pas répondu sur /up.')
        }

        // Step 4: prune previous keys atomically, leaving only [new], and reload credentials
        writeMasterKeyAtomic(keyFile, formatMasterKeyFile([nextEntry]), 0o400)
        await must(ctx.runtime, 'systemctl', ['restart', 'pierre'])
        if (!(await waitForBody(ctx.runtime, 'http://127.0.0.1:3000/up', 120))) {
          throw new Error('Le serveur n’a pas répondu sur /up.')
        }
      } catch (error) {
        if (serviceStopped) {
          await must(ctx.runtime, 'systemctl', ['start', 'pierre']).catch(() => {})
        }
        throw error
      } finally {
        rawBytes?.fill(0)
        nextEntry?.raw.fill(0)
        for (const entry of existing) entry.raw.fill(0)
      }
    })
  } catch (error) {
    await printServiceFailure(ctx, error)
    failed(ctx, 'La rotation de la clé maître a échoué.')
    return 1
  }

  done(
    ctx,
    revokeOtto
      ? `Clé maître tournée vers ${newKid} (sessions et jetons OTTO révoqués).`
      : `Clé maître tournée vers ${newKid} (sessions révoquées).`
  )
  return 0
}
