import { Database } from 'bun:sqlite'
import { afterEach, describe, expect, it } from 'bun:test'

import { Hono } from 'hono'

import {
  BOOTSTRAP_ADMIN_EMAIL,
  bootstrapAdmin,
  postSignInEmail,
  postSignOut,
  purgeExpiredSessions,
  resetLoginRateLimits,
  resolveSessionUser
} from '../../../utils/auth'
import { getUser, saveUserAsAdministrator } from '../../../utils/handle-user'
import { datastorePaths } from '../../../utils/paths'
import { createTestUser } from '../../test-user'
import { setupIdentityTestEnv } from './identity-test-env'

setupIdentityTestEnv('_test_native_auth')

const ORIGINAL_NODE_ENV = Bun.env['NODE_ENV']
const ORIGINAL_HOST = Bun.env['HOST']

afterEach(() => {
  resetLoginRateLimits()
  if (ORIGINAL_NODE_ENV === undefined) delete Bun.env['NODE_ENV']
  else Bun.env['NODE_ENV'] = ORIGINAL_NODE_ENV
  if (ORIGINAL_HOST === undefined) delete Bun.env['HOST']
  else Bun.env['HOST'] = ORIGINAL_HOST
})

const authApp = new Hono()
authApp.post('/auth/sign-in/email', postSignInEmail)
authApp.post('/auth/sign-out', postSignOut)
authApp.get('/whoami', (c) => {
  const user = resolveSessionUser(c)
  return user ? c.json({ email: user.email }) : c.json({ error: 'unauthorized' }, 401)
})

describe('native auth', () => {
  it('bootstraps admin@pierre-ia.org once with a readable CSPRNG password', async () => {
    const first = await bootstrapAdmin()
    expect(first).toMatch(/^[a-z2-9]{4}-[a-z2-9]{4}-[a-z2-9]{4}-[a-z2-9]{4}$/)
    const admin = await getUser(BOOTSTRAP_ADMIN_EMAIL)
    expect(admin?.isAdministrator).toBe(true)

    // Idempotent: second call returns null and leaves password unchanged
    expect(await bootstrapAdmin()).toBeNull()

    const login = await authApp.request('/auth/sign-in/email', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: BOOTSTRAP_ADMIN_EMAIL, password: first })
    })
    expect(login.status).toBe(200)
  })

  it('does not recreate a demoted bootstrap admin if another admin exists', async () => {
    await bootstrapAdmin('initial-admin-pass')
    await createTestUser(
      {
        email: 'second@pierre-ia.org',
        isAdministrator: true,
        moduleIds: [],
        profileId: null
      },
      'second-admin-pass'
    )
    await saveUserAsAdministrator('second@pierre-ia.org', BOOTSTRAP_ADMIN_EMAIL, {
      isAdministrator: false
    })
    expect(await bootstrapAdmin()).toBeNull()
    expect((await getUser(BOOTSTRAP_ADMIN_EMAIL))?.isAdministrator).toBe(false)
  })

  it('rotates session token on re-login (anti-fixation) and revokes sessions on password change', async () => {
    await createTestUser(
      {
        email: 'alice@example.org',
        isAdministrator: true,
        moduleIds: [],
        profileId: null
      },
      'first-secret-pw'
    )
    const login1 = await authApp.request('/auth/sign-in/email', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        email: 'alice@example.org',
        password: 'first-secret-pw'
      })
    })
    const cookie1 = login1.headers
      .getSetCookie()
      .find((c) => c.startsWith('pierre.session='))!
      .split(';', 1)[0]!

    const login2 = await authApp.request('/auth/sign-in/email', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: cookie1 },
      body: JSON.stringify({
        email: 'alice@example.org',
        password: 'first-secret-pw'
      })
    })
    const cookie2 = login2.headers
      .getSetCookie()
      .find((c) => c.startsWith('pierre.session='))!
      .split(';', 1)[0]!
    expect(cookie2).not.toBe(cookie1)

    // Previous session was invalidated
    expect((await authApp.request('/whoami', { headers: { Cookie: cookie1 } })).status).toBe(401)
    expect((await authApp.request('/whoami', { headers: { Cookie: cookie2 } })).status).toBe(200)

    // Password change revokes all active sessions immediately
    await saveUserAsAdministrator('alice@example.org', 'alice@example.org', {
      password: 'second-secret-pw'
    })
    expect((await authApp.request('/whoami', { headers: { Cookie: cookie2 } })).status).toBe(401)
  })

  it('enforces __Host- cookie prefix, Origin CSRF and rate limiting in production', async () => {
    await createTestUser(
      {
        email: 'prod@example.org',
        isAdministrator: false,
        moduleIds: [],
        profileId: null
      },
      'prod-secret-pw'
    )
    Bun.env['NODE_ENV'] = 'production'
    Bun.env['HOST'] = 'ia.example.org'

    // Missing Origin/Sec-Fetch-Site in production -> 403
    const noOrigin = await authApp.request('/auth/sign-in/email', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        email: 'prod@example.org',
        password: 'prod-secret-pw'
      })
    })
    expect(noOrigin.status).toBe(403)

    // Wrong Origin -> 403
    const badOrigin = await authApp.request('/auth/sign-in/email', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Origin: 'https://evil.example'
      },
      body: JSON.stringify({
        email: 'prod@example.org',
        password: 'prod-secret-pw'
      })
    })
    expect(badOrigin.status).toBe(403)

    // Valid Origin -> __Host-pierre.session with Secure + HttpOnly + SameSite=Lax
    const ok = await authApp.request('/auth/sign-in/email', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Origin: 'https://ia.example.org',
        'x-forwarded-for': '203.0.113.10'
      },
      body: JSON.stringify({
        email: 'prod@example.org',
        password: 'prod-secret-pw'
      })
    })
    expect(ok.status).toBe(200)
    const setCookie = ok.headers.getSetCookie().find((c) => c.startsWith('__Host-pierre.session='))
    expect(setCookie).toBeDefined()
    expect(setCookie).toContain('HttpOnly')
    expect(setCookie).toContain('Secure')
    expect(setCookie).toContain('SameSite=Lax')

    // 10 failed attempts for same (IP, email) -> 11th returns 429 with Retry-After
    for (let i = 0; i < 10; i++) {
      const fail = await authApp.request('/auth/sign-in/email', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Origin: 'https://ia.example.org',
          'x-forwarded-for': '203.0.113.11'
        },
        body: JSON.stringify({
          email: 'prod@example.org',
          password: 'wrong-password'
        })
      })
      expect(fail.status).toBe(401)
    }
    const throttled = await authApp.request('/auth/sign-in/email', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Origin: 'https://ia.example.org',
        'x-forwarded-for': '203.0.113.11'
      },
      body: JSON.stringify({
        email: 'prod@example.org',
        password: 'prod-secret-pw'
      })
    })
    expect(throttled.status).toBe(429)
    expect(Number(throttled.headers.get('retry-after'))).toBeGreaterThan(0)
  })

  it('purges expired sessions from SQLite', async () => {
    await createTestUser(
      {
        email: 'expire@example.org',
        isAdministrator: false,
        moduleIds: [],
        profileId: null
      },
      'expire-secret-pw'
    )
    const login = await authApp.request('/auth/sign-in/email', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        email: 'expire@example.org',
        password: 'expire-secret-pw'
      })
    })
    expect(login.status).toBe(200)

    using db = new Database(datastorePaths().database)
    db.run('UPDATE sessions SET expires_at = ?', ['2020-01-01T00:00:00.000Z'])
    expect(purgeExpiredSessions()).toBe(1)
    expect(db.query<{ n: number }, []>('SELECT COUNT(*) AS n FROM sessions').get()?.n).toBe(0)
  })
})
