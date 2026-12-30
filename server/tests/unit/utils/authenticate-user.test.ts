import { Database } from 'bun:sqlite'
import { describe, expect, test } from 'bun:test'

import { Hono } from 'hono'

import type { User } from '../../../utils/_schema'
import { postSignInEmail, postSignOut } from '../../../utils/auth'
import { authenticate, authenticateOtto } from '../../../utils/authenticate-user'
import { createOttoToken, revokeOttoToken } from '../../../utils/otto-tokens'
import { datastorePaths } from '../../../utils/paths'
import { createTestUser } from '../../test-user'
import { setupIdentityTestEnv } from './identity-test-env'

setupIdentityTestEnv('_test_authenticate_user')

describe('authenticate', () => {
  test('accepts SQLite revocable Bearer OTTO tokens exclusively on /otto', async () => {
    const { token, summary } = createOttoToken('Test OTTO')
    const app = new Hono()
    app.use('*', authenticateOtto)
    app.post('/otto', (c) => c.json({ ok: true }))

    const unauthorized = await app.request('/otto', { method: 'POST' })
    expect(unauthorized.status).toBe(401)
    expect(await unauthorized.json()).toEqual({
      error: { code: 'unauthorized', message: 'Authentication required' }
    })

    const wrong = await app.request('/otto', {
      method: 'POST',
      headers: { Authorization: 'Bearer wrong-token' }
    })
    expect(wrong.status).toBe(401)

    const authorized = await app.request('/otto', {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}` }
    })
    expect(authorized.status).toBe(200)
    expect(await authorized.json()).toEqual({ ok: true })

    expect(revokeOttoToken(summary.id)).toBe(true)
    const revoked = await app.request('/otto', {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}` }
    })
    expect(revoked.status).toBe(401)
  })

  test('returns JSON 401 for anonymous desktop and communication requests', async () => {
    const app = new Hono()
    app.use('*', authenticate)
    app.get('/test', (c) => c.json({ ok: true }))
    app.post('/communications/external', (c) => c.json({ ok: true }))

    for (const [path, method] of [
      ['/test', 'GET'],
      ['/communications/external', 'POST']
    ] as const) {
      const response = await app.request(path, { method, redirect: 'manual' })
      expect(response.status).toBe(401)
      expect(response.headers.get('location')).toBeNull()
      expect(await response.json()).toEqual({
        error: { code: 'unauthorized', message: 'Authentication required' }
      })
    }
  })

  test('resolves a native session cookie, slides after 24h, enforces CSRF and revokes on sign-out', async () => {
    await createTestUser(
      {
        email: 'session-test@example.org',
        isAdministrator: false,
        moduleIds: [],
        profileId: null
      },
      'session-password'
    )

    const app = new Hono<{ Variables: { user: User } }>()
    app.post('/auth/sign-in/email', postSignInEmail)
    app.post('/auth/sign-out', postSignOut)
    app.use('/test', authenticate)
    app.get('/test', (c) => c.json({ email: c.get('user').email }))
    app.post('/test', (c) => c.json({ ok: true }))

    const login = await app.request('/auth/sign-in/email', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-forwarded-for': '198.51.100.202'
      },
      body: JSON.stringify({
        email: 'session-test@example.org',
        password: 'session-password'
      })
    })
    expect(login.status).toBe(200)

    const setCookie = login.headers
      .getSetCookie()
      .find((cookie) => cookie.includes('pierre.session='))
    expect(setCookie).toBeDefined()
    const cookieHeader = setCookie!.split(';', 1)[0]!

    // Push updated_at back > 24h to verify sliding cookie refresh
    using db = new Database(datastorePaths().database)
    db.run('UPDATE sessions SET updated_at = ?', [
      new Date(Date.now() - 25 * 3600_000).toISOString()
    ])

    const response = await app.request('/test', {
      headers: { cookie: cookieHeader }
    })
    expect(response.status).toBe(200)
    expect(await response.json()).toEqual({
      email: 'session-test@example.org'
    })
    expect(
      response.headers.getSetCookie().some((cookie) => cookie.includes('pierre.session='))
    ).toBe(true)

    // Cross-site POST is blocked with 403
    const csrfBlocked = await app.request('/test', {
      method: 'POST',
      headers: { cookie: cookieHeader, Origin: 'https://evil.example' }
    })
    expect(csrfBlocked.status).toBe(403)

    // Sign-out revokes immediately
    const signOut = await app.request('/auth/sign-out', {
      method: 'POST',
      headers: { cookie: cookieHeader }
    })
    expect(signOut.status).toBe(200)

    const afterSignOut = await app.request('/test', {
      headers: { cookie: cookieHeader }
    })
    expect(afterSignOut.status).toBe(401)
  })
})
