import type { Context } from 'hono'
import { deleteCookie, getCookie, setCookie } from 'hono/cookie'

import { randomToken, sha512 } from '../../shared/crypto'
import { BUSINESS_MODULE_IDS } from '../../shared/modules'
import type { User } from './_schema'
import { clientAddress } from './client-address'
import { createVersionedCache, openDatastore } from './datastore-db'
import { createUser, deserializeUser, type UserRow } from './handle-user'
import { createSlidingWindow } from './rate-limit'
import { listInternalChatbots } from './setup-store'

export const BOOTSTRAP_ADMIN_EMAIL = 'admin@pierre-ia.org'

const SESSION_COOKIE = 'pierre.session'
const THIRTY_DAYS_SEC = 60 * 60 * 24 * 30
const ONE_DAY_MS = 60 * 60 * 24 * 1000
const LOGIN_WINDOW_MS = 5 * 60_000
const LOGIN_IP_LIMIT = 20
const LOGIN_ACCOUNT_LIMIT = 10
const PASSWORD_ALPHABET = 'abcdefghijkmnpqrstuvwxyz23456789'

// Precomputed Argon2id(m=65536,t=2,p=1) hash to keep unknown-email logins constant-time.
const DUMMY_HASH =
  '$argon2id$v=19$m=65536,t=2,p=1$4rCInzK16PA7X020/FxuHsYygyrj2zo50xDyQOhiQAI$Wfw4Q4QcDnI66kCvLkqUUuJYaiUJnGZ7B3UyGx82Tkk'

const ipLoginLimiter = createSlidingWindow(LOGIN_IP_LIMIT, LOGIN_WINDOW_MS)
const accountLoginLimiter = createSlidingWindow(LOGIN_ACCOUNT_LIMIT, LOGIN_WINDOW_MS)

export function resetLoginRateLimits(): void {
  ipLoginLimiter.reset()
  accountLoginLimiter.reset()
}

export function serverBaseUrl(): string {
  if (Bun.env['NODE_ENV'] !== 'production') {
    return `http://localhost:${Bun.env['BUN_PORT'] ?? '3000'}`
  }
  const host = Bun.env['HOST']?.trim()
  if (!host) throw new Error('HOST is required in production')
  return host.startsWith('http://') || host.startsWith('https://') ? host : `https://${host}`
}

function verifyPassword(password: string, hash: string): Promise<boolean> {
  return Bun.password.verify(password, hash)
}

function cookieOptions() {
  const isHttps = serverBaseUrl().startsWith('https://')
  return {
    prefix: isHttps ? ('host' as const) : undefined,
    httpOnly: true,
    secure: isHttps,
    sameSite: 'Lax' as const,
    path: '/'
  }
}

function readSessionToken(c: Context): string | undefined {
  return getCookie(c, SESSION_COOKIE, cookieOptions().prefix)
}

function writeSessionCookie(c: Context, token: string): void {
  setCookie(c, SESSION_COOKIE, token, {
    ...cookieOptions(),
    maxAge: THIRTY_DAYS_SEC
  })
}

function clearSessionCookie(c: Context): void {
  deleteCookie(c, SESSION_COOKIE, cookieOptions())
}

export function assertSameOrigin(c: Context, requireHeader = false): Response | null {
  const secFetchSite = c.req.header('sec-fetch-site')
  const origin = c.req.header('origin')
  const expected = new URL(serverBaseUrl()).origin
  function denied() {
    return c.json({ error: { code: 'forbidden', message: 'Origine de requête refusée.' } }, 403)
  }

  if (secFetchSite === 'cross-site' || secFetchSite === 'same-site') return denied()
  if (origin !== undefined && origin !== expected) return denied()
  if (requireHeader && Bun.env['NODE_ENV'] === 'production') {
    if (origin !== expected && secFetchSite !== 'same-origin') return denied()
  }
  return null
}

type CachedSession = {
  user: User
  updatedAtMs: number
  expiresAtMs: number
} | null

type SessionJoinRow = UserRow & {
  session_updated_at: string
  session_expires_at: string
}

const sessionCache = createVersionedCache<string, CachedSession>()

const SESSION_SELECT = `SELECT sessions.updated_at AS session_updated_at,
       sessions.expires_at AS session_expires_at,
       users.id, users.email, users.role, users.profile_id,
       users.module_ids AS user_module_ids,
       users.chatbot_ids AS user_chatbot_ids,
       user_profiles.module_ids AS profile_module_ids,
       user_profiles.chatbot_ids AS profile_chatbot_ids
FROM sessions
JOIN users ON users.id = sessions.user_id
LEFT JOIN user_profiles ON users.profile_id = user_profiles.id
WHERE sessions.token_hash = ?`

export function resolveSessionUser(c: Context): User | null {
  const token = readSessionToken(c)
  if (!token) return null
  const tokenHash = sha512(token)
  const cached = sessionCache.getOrLoad(tokenHash.toHex(), (db) => {
    const row = db.query<SessionJoinRow, [Uint8Array]>(SESSION_SELECT).get(tokenHash)
    if (!row) return null
    const { id: _id, profileId: _profileId, ...user } = deserializeUser(row)
    return {
      user,
      updatedAtMs: Date.parse(row.session_updated_at),
      expiresAtMs: Date.parse(row.session_expires_at)
    }
  })
  const now = Date.now()
  if (!cached || !(cached.expiresAtMs > now)) return null

  if (now - cached.updatedAtMs >= ONE_DAY_MS) {
    const nowIso = new Date(now).toISOString()
    const expiresIso = new Date(now + THIRTY_DAYS_SEC * 1000).toISOString()
    using db = openDatastore()
    db.run('UPDATE sessions SET updated_at = ?, expires_at = ? WHERE token_hash = ?', [
      nowIso,
      expiresIso,
      tokenHash
    ])
    writeSessionCookie(c, token)
  }

  return cached.user
}

export async function postSignInEmail(c: Context): Promise<Response> {
  const originError = assertSameOrigin(c, true)
  if (originError) return originError

  let body: { email?: unknown; password?: unknown }
  try {
    body = await c.req.json<{ email?: unknown; password?: unknown }>()
  } catch {
    return c.json({ error: { code: 'invalid_body', message: 'JSON invalide.' } }, 400)
  }

  const email = typeof body?.email === 'string' ? body.email.trim().toLowerCase() : ''
  const password = typeof body?.password === 'string' ? body.password : ''
  if (!email || !password || password.length > 128) {
    return c.json(
      {
        error: {
          code: 'invalid_credentials',
          message: 'Identifiants invalides.'
        }
      },
      401
    )
  }

  const ip = clientAddress(c.req.raw)
  const accountKey = `${ip}:${email}`
  const enforceRateLimit = Bun.env['NODE_ENV'] === 'production'
  const now = Date.now()

  if (enforceRateLimit) {
    const ipStatus = ipLoginLimiter.check(ip, now)
    if (!ipStatus.ok) {
      c.header('Retry-After', String(ipStatus.retryAfter))
      return c.json(
        {
          error: {
            code: 'rate_limited',
            message: 'Trop de tentatives. Veuillez patienter.'
          }
        },
        429
      )
    }
    const accountStatus = accountLoginLimiter.check(accountKey, now)
    if (!accountStatus.ok) {
      c.header('Retry-After', String(accountStatus.retryAfter))
      return c.json(
        {
          error: {
            code: 'rate_limited',
            message: 'Trop de tentatives. Veuillez patienter.'
          }
        },
        429
      )
    }
  }

  let row: {
    id: string
    email: string
    password_hash: string
    role: string
  } | null
  {
    using db = openDatastore({ readonly: true })
    row = db
      .query<{ id: string; email: string; password_hash: string; role: string }, [string]>(
        'SELECT id, email, password_hash, role FROM users WHERE email = ?'
      )
      .get(email)
  }

  const valid = await verifyPassword(password, row?.password_hash ?? DUMMY_HASH)
  if (!row || !valid) {
    if (enforceRateLimit) {
      ipLoginLimiter.record(ip, now)
      accountLoginLimiter.record(accountKey, now)
    }
    return c.json(
      {
        error: {
          code: 'invalid_credentials',
          message: 'Identifiants invalides.'
        }
      },
      401
    )
  }

  accountLoginLimiter.clear(accountKey)

  const previousToken = readSessionToken(c)
  const token = randomToken(32)
  const tokenHash = sha512(token)
  const nowIso = new Date(now).toISOString()
  const expiresIso = new Date(now + THIRTY_DAYS_SEC * 1000).toISOString()
  const userAgent = c.req.header('user-agent')?.slice(0, 512) ?? null

  {
    using db = openDatastore()
    const write = db.transaction(() => {
      if (previousToken) {
        db.run('DELETE FROM sessions WHERE token_hash = ?', [sha512(previousToken)])
      }
      db.run('DELETE FROM sessions WHERE expires_at <= ?', [nowIso])
      db.run(
        `INSERT INTO sessions
           (token_hash, user_id, created_at, updated_at, expires_at, ip_address, user_agent)
         VALUES (?, ?, ?, ?, ?, ?, ?)`,
        [tokenHash, row.id, nowIso, nowIso, expiresIso, ip, userAgent]
      )
    })
    write.immediate()
  }

  writeSessionCookie(c, token)
  return c.json({ user: { id: row.id, email: row.email, role: row.role } })
}

export function postSignOut(c: Context): Response {
  const originError = assertSameOrigin(c, true)
  if (originError) return originError

  const token = readSessionToken(c)
  if (token) {
    using db = openDatastore()
    db.run('DELETE FROM sessions WHERE token_hash = ?', [sha512(token)])
  }
  clearSessionCookie(c)
  return c.json({ success: true })
}

export function purgeExpiredSessions(now = new Date()): number {
  using db = openDatastore()
  return db.run('DELETE FROM sessions WHERE expires_at <= ?', [now.toISOString()]).changes
}

function generateReadablePassword(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(16))
  const chars = Array.from(bytes, (byte) => PASSWORD_ALPHABET[byte & 31]!)
  return [0, 4, 8, 12].map((start) => chars.slice(start, start + 4).join('')).join('-')
}

export async function bootstrapAdmin(explicitPassword?: string): Promise<string | null> {
  {
    using db = openDatastore({ readonly: true })
    const existing = db
      .query<{ found: number }, [string]>(
        `SELECT 1 AS found FROM users WHERE role = 'admin' OR email = ? LIMIT 1`
      )
      .get(BOOTSTRAP_ADMIN_EMAIL)
    if (existing) return null
  }

  const password = explicitPassword ?? generateReadablePassword()
  if (password.length < 8 || password.length > 128) {
    throw new Error('Le mot de passe administrateur doit contenir entre 8 et 128 caractères.')
  }

  const created = await createUser({
    email: BOOTSTRAP_ADMIN_EMAIL,
    password,
    isAdministrator: true,
    moduleIds: BUSINESS_MODULE_IDS,
    chatbotIds: listInternalChatbots()
      .map((chatbot) => chatbot.id)
      .toSorted(),
    profileId: null
  })
  return created.ok ? password : null
}
