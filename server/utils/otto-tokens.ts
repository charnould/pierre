import { randomToken, sha512 } from '../../shared/crypto'
import type { CreateOttoTokenResponse, OttoTokenSummary } from '../../shared/otto-tokens'
import { createVersionedCache, openDatastore, readDatastore } from './datastore-db'
import { onDatastoreRootChange } from './paths'

const TOKEN_PREFIX = 'otto_'
const DISPLAY_PREFIX_LENGTH = 12
const LAST_USED_THROTTLE_MS = 60 * 60 * 1000

type OttoTokenRow = {
  id: string
  name: string
  prefix: string
  created_at: string
  last_used_at: string | null
}

const tokenCache = createVersionedCache<string, string | null>()
const lastUsedTouchById = new Map<string, number>()

onDatastoreRootChange(() => {
  lastUsedTouchById.clear()
})

function toSummary(row: OttoTokenRow): OttoTokenSummary {
  return {
    id: row.id,
    name: row.name,
    prefix: row.prefix,
    createdAt: row.created_at,
    lastUsedAt: row.last_used_at
  }
}

export function createOttoToken(rawName: string): CreateOttoTokenResponse {
  const name = rawName.trim()
  if (!name || name.length > 100) {
    throw new Error('Le nom du jeton OTTO doit contenir entre 1 et 100 caractères.')
  }
  const id = Bun.randomUUIDv7()
  const token = `${TOKEN_PREFIX}${randomToken(32)}`
  const prefix = token.slice(0, DISPLAY_PREFIX_LENGTH)
  const tokenHash = sha512(token)
  const createdAt = new Date().toISOString()

  using db = openDatastore()
  db.run(
    `INSERT INTO otto_tokens (id, name, prefix, token_hash, created_at)
     VALUES (?, ?, ?, ?, ?)`,
    [id, name, prefix, tokenHash, createdAt]
  )

  return {
    token,
    summary: { id, name, prefix, createdAt, lastUsedAt: null }
  }
}

export function listOttoTokens(): OttoTokenSummary[] {
  const { db } = readDatastore()
  return db
    .query<OttoTokenRow, []>(
      `SELECT id, name, prefix, created_at, last_used_at
       FROM otto_tokens
       ORDER BY created_at DESC`
    )
    .all()
    .map(toSummary)
}

export function revokeOttoToken(id: string): boolean {
  using db = openDatastore()
  const changes = db.run('DELETE FROM otto_tokens WHERE id = ?', [id]).changes
  if (changes > 0) lastUsedTouchById.delete(id)
  return changes > 0
}

export function verifyOttoToken(bearer: string, now = Date.now()): boolean {
  if (!bearer || !bearer.startsWith(TOKEN_PREFIX)) return false
  const tokenHash = sha512(bearer)
  const id = tokenCache.getOrLoad(tokenHash.toHex(), (db) => {
    const row = db
      .query<{ id: string }, [Uint8Array]>('SELECT id FROM otto_tokens WHERE token_hash = ?')
      .get(tokenHash)
    return row?.id ?? null
  })
  if (!id) return false

  const lastTouched = lastUsedTouchById.get(id) ?? 0
  if (now - lastTouched >= LAST_USED_THROTTLE_MS) {
    lastUsedTouchById.set(id, now)
    try {
      using db = openDatastore()
      db.run('UPDATE otto_tokens SET last_used_at = ? WHERE id = ?', [
        new Date(now).toISOString(),
        id
      ])
    } catch {
      // Best-effort usage telemetry; never fail an authenticated OTTO push.
    }
  }
  return true
}
