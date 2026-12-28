import { Database } from 'bun:sqlite'
import { describe, expect, it } from 'bun:test'
import { readFileSync, statSync } from 'node:fs'
import { join } from 'node:path'

import {
  deriveAesGcmKey,
  formatMasterKeyFile,
  generateMasterKeyEntry,
  openAesGcm,
  parseMasterKeyFile,
  sealAesGcm
} from '../../shared/crypto.ts'
import { rotateKey } from '../src/commands/rotate-key.ts'
import { writeMasterKeyAtomic } from '../src/lib/config.ts'
import { tempRoot, testContext, writeConfigured, writeServerBundle } from './support.ts'

const encoder = new TextEncoder()
const decoder = new TextDecoder()
const AAD_V3 = 'settings:providers:v3'
const AAD_V2 = 'settings:providers:v2'

async function seedDatastoreWithProviders(live: string, keyFile: string, aad: string = AAD_V3) {
  const entries = parseMasterKeyFile(readFileSync(keyFile))
  const active = entries[0]!
  const aes = await deriveAesGcmKey(active.raw, active.kid, 'providers')
  const sealed = await sealAesGcm(
    aes,
    active.kid,
    JSON.stringify({ llmApiKey: 'sk-live-secret' }),
    aad
  )

  const db = new Database(live)
  try {
    db.run('CREATE TABLE settings (key TEXT PRIMARY KEY NOT NULL, value BLOB NOT NULL) STRICT')
    db.run(
      'CREATE TABLE sessions (token_hash BLOB PRIMARY KEY NOT NULL, user_id TEXT NOT NULL) STRICT'
    )
    db.run(
      'CREATE TABLE otto_tokens (id TEXT PRIMARY KEY NOT NULL, name TEXT NOT NULL, prefix TEXT NOT NULL, token_hash BLOB NOT NULL UNIQUE, created_at TEXT NOT NULL, last_used_at TEXT) STRICT'
    )
    db.run('INSERT INTO settings (key, value) VALUES (?, ?)', ['providers', encoder.encode(sealed)])
    db.run('INSERT INTO sessions (token_hash, user_id) VALUES (?, ?)', [
      new Uint8Array(64).fill(1),
      'u1'
    ])
    db.run(
      'INSERT INTO otto_tokens (id, name, prefix, token_hash, created_at) VALUES (?, ?, ?, ?, ?)',
      ['ot-1', 'ERP', 'otto_abcdef1', new Uint8Array(64).fill(2), '2026-12-19T00:00:00Z']
    )
  } finally {
    db.close()
  }
}

describe('pierre rotate-key', () => {
  it('rotates k1 -> k2, re-encrypts providers with AAD, purges sessions, keeps otto_tokens by default', async () => {
    const root = await tempRoot('pierre-rotate-')
    await writeServerBundle(root, 'server-0.40.28')
    await writeConfigured(root)
    const live = join(root, 'home', 'datastore.sqlite')
    const keyFile = join(root, 'pierre.key')
    await seedDatastoreWithProviders(live, keyFile)

    const ctx = testContext(root)
    expect(await rotateKey(ctx.ctx)).toBe(0)
    expect(ctx.out()).toContain('k2')

    const entries = parseMasterKeyFile(readFileSync(keyFile))
    expect(entries.map((entry) => entry.kid)).toEqual(['k2'])
    expect(statSync(keyFile).mode & 0o777).toBe(0o400)

    const db = new Database(live, { readonly: true })
    try {
      const row = db
        .query<{ value: Uint8Array }, [string]>('SELECT value FROM settings WHERE key = ?')
        .get('providers')!
      const payload = decoder.decode(row.value)
      expect(payload.startsWith('v2.k2.')).toBe(true)
      const k2 = await deriveAesGcmKey(entries[0]!.raw, 'k2', 'providers')
      expect(await openAesGcm(new Map([['k2', k2]]), payload, AAD_V3)).toBe(
        JSON.stringify({ llmApiKey: 'sk-live-secret' })
      )
      expect(db.query<{ n: number }, []>('SELECT COUNT(*) AS n FROM sessions').get()?.n).toBe(0)
      expect(db.query<{ n: number }, []>('SELECT COUNT(*) AS n FROM otto_tokens').get()?.n).toBe(1)
    } finally {
      db.close()
    }
  })

  it('revokes otto_tokens when --revoke-otto is passed and recovers cleanly from an interrupted 2-key file', async () => {
    const root = await tempRoot('pierre-rotate-crash-')
    await writeServerBundle(root, 'server-0.40.28')
    await writeConfigured(root)
    const live = join(root, 'home', 'datastore.sqlite')
    const keyFile = join(root, 'pierre.key')
    await seedDatastoreWithProviders(live, keyFile, AAD_V2)

    // Simulate a crash right after step 1 (keyring already contains [k2, k1], DB still sealed with k1)
    const k1 = parseMasterKeyFile(readFileSync(keyFile))[0]!
    const k2 = generateMasterKeyEntry('k2')
    writeMasterKeyAtomic(keyFile, formatMasterKeyFile([k2, k1]), 0o400)

    const ctx = testContext(root)
    expect(await rotateKey(ctx.ctx, ['--revoke-otto'])).toBe(0)

    const entries = parseMasterKeyFile(readFileSync(keyFile))
    expect(entries.map((entry) => entry.kid)).toEqual(['k3'])

    const db = new Database(live, { readonly: true })
    try {
      const row = db
        .query<{ value: Uint8Array }, [string]>('SELECT value FROM settings WHERE key = ?')
        .get('providers')!
      const payload = decoder.decode(row.value)
      expect(payload.startsWith('v2.k3.')).toBe(true)
      const k3 = await deriveAesGcmKey(entries[0]!.raw, 'k3', 'providers')
      expect(await openAesGcm(new Map([['k3', k3]]), payload, AAD_V2)).toBe(
        JSON.stringify({ llmApiKey: 'sk-live-secret' })
      )
      expect(db.query<{ n: number }, []>('SELECT COUNT(*) AS n FROM sessions').get()?.n).toBe(0)
      expect(db.query<{ n: number }, []>('SELECT COUNT(*) AS n FROM otto_tokens').get()?.n).toBe(0)
    } finally {
      db.close()
    }
  })

  it('rejects unknown flags with exit code 2', async () => {
    const root = await tempRoot('pierre-rotate-usage-')
    const ctx = testContext(root)
    expect(await rotateKey(ctx.ctx, ['--unknown'])).toBe(2)
  })
})
