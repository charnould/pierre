import { randomToken, sha512 } from '../../shared/crypto'
import type {
  CreateOttoTokenResponse,
  OttoTokenAccess,
  OttoTokenSummary
} from '../../shared/otto-tokens'
import { createVersionedCache, openDatastore, readDatastore } from './datastore-db'
import { onDatastoreRootChange } from './paths'

const TOKEN_PREFIX = 'otto_'
const DISPLAY_PREFIX_LENGTH = 12
const LAST_USED_THROTTLE_MS = 60 * 60 * 1000

export type VerifiedOttoToken = {
  id: string
  access: OttoTokenAccess
}

type OttoTokenRow = {
  id: string
  name: string
  prefix: string
  access: OttoTokenAccess
  created_at: string
  last_used_at: string | null
}

const tokenCache = createVersionedCache<string, VerifiedOttoToken | null>()
const pullTokenCache = createVersionedCache<string, boolean>()
const lastUsedTouchById = new Map<string, number>()

onDatastoreRootChange(() => {
  lastUsedTouchById.clear()
})

function toSummary(row: OttoTokenRow): OttoTokenSummary {
  return {
    id: row.id,
    name: row.name,
    prefix: row.prefix,
    access: row.access,
    createdAt: row.created_at,
    lastUsedAt: row.last_used_at
  }
}

export function createOttoToken(
  rawName: string,
  access: OttoTokenAccess = 'all'
): CreateOttoTokenResponse {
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
    `INSERT INTO otto_tokens (id, name, prefix, token_hash, access, created_at)
     VALUES (?, ?, ?, ?, ?, ?)`,
    [id, name, prefix, tokenHash, access, createdAt]
  )

  return {
    token,
    summary: { id, name, prefix, access, createdAt, lastUsedAt: null }
  }
}

export function listOttoTokens(): OttoTokenSummary[] {
  const { db } = readDatastore()
  return db
    .query<OttoTokenRow, []>(
      `SELECT id, name, prefix, access, created_at, last_used_at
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

export function hasOttoPullToken(): boolean {
  return pullTokenCache.getOrLoad(
    'pull',
    (db) =>
      db
        .query<{ ok: number }, []>(
          "SELECT 1 AS ok FROM otto_tokens WHERE access IN ('pull', 'all') LIMIT 1"
        )
        .get() !== null
  )
}

export function verifyOttoToken(bearer: string, now = Date.now()): VerifiedOttoToken | null {
  if (!bearer || !bearer.startsWith(TOKEN_PREFIX)) return null
  const tokenHash = sha512(bearer)
  const verified = tokenCache.getOrLoad(tokenHash.toHex(), (db) => {
    const row = db
      .query<VerifiedOttoToken, [Uint8Array]>(
        'SELECT id, access FROM otto_tokens WHERE token_hash = ?'
      )
      .get(tokenHash)
    return row ? { id: row.id, access: row.access } : null
  })
  if (!verified) return null

  const lastTouched = lastUsedTouchById.get(verified.id) ?? 0
  if (now - lastTouched >= LAST_USED_THROTTLE_MS) {
    lastUsedTouchById.set(verified.id, now)
    try {
      using db = openDatastore()
      db.run('UPDATE otto_tokens SET last_used_at = ? WHERE id = ?', [
        new Date(now).toISOString(),
        verified.id
      ])
    } catch {
      // Best-effort usage telemetry; never fail an authenticated OTTO request.
    }
  }
  return verified
}
