import { Database } from 'bun:sqlite'
import { afterAll, beforeAll, describe, expect, test } from 'bun:test'

import { Hono } from 'hono'

import type { User } from '../../../utils/_schema'
import { getAuth } from '../../../utils/auth'
import { authenticate, authenticateOtto } from '../../../utils/authenticate-user'
import { datastorePaths } from '../../../utils/paths'
import { createTestUser } from '../../test-user'
import { use_identity_test_env } from './identity-test-env'

const SECRET = '0123456789abcdef0123456789abcdef'
const ORIGINAL_AUTH_SECRET = Bun.env['AUTH_SECRET']
const ORIGINAL_OTTO_TOKEN = Bun.env['OTTO_TOKEN']

use_identity_test_env('_test_authenticate_user')

beforeAll(() => {
  Bun.env['AUTH_SECRET'] = SECRET
  Bun.env['OTTO_TOKEN'] = 'otto-test-token'
})

afterAll(() => {
  if (ORIGINAL_AUTH_SECRET === undefined) delete Bun.env['AUTH_SECRET']
  else Bun.env['AUTH_SECRET'] = ORIGINAL_AUTH_SECRET
  if (ORIGINAL_OTTO_TOKEN === undefined) delete Bun.env['OTTO_TOKEN']
  else Bun.env['OTTO_TOKEN'] = ORIGINAL_OTTO_TOKEN
})

describe('authenticate', () => {
  test('accepts Bearer OTTO_TOKEN exclusively on the /otto ingestion middleware', async () => {
    const app = new Hono()
    app.use('*', authenticateOtto)
    app.post('/otto', (c) => c.json({ ok: true }))

    const unauthorized = await app.request('/otto', { method: 'POST' })
    expect(unauthorized.status).toBe(401)

    const wrong = await app.request('/otto', {
      method: 'POST',
      headers: { Authorization: 'Bearer wrong-token' }
    })
    expect(wrong.status).toBe(401)

    const authorized = await app.request('/otto', {
      method: 'POST',
      headers: { Authorization: 'Bearer otto-test-token' }
    })
    expect(authorized.status).toBe(200)
    expect(await authorized.json()).toEqual({ ok: true })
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

  test('resolves a Better Auth session for protected routes', async () => {
    await createTestUser(
      {
        email: 'session-test@example.org',
        isAdministrator: false,
        moduleIds: [],
        chatbotIds: []
      },
      'session-password'
    )

    const app = new Hono<{ Variables: { user: User } }>()
    app.all('/auth/*', (c) => getAuth().handler(c.req.raw))
    app.use('/test', authenticate)
    app.get('/test', (c) => c.json({ email: c.get('user').email }))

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
      .find((cookie) => cookie.includes('pierre.session_token='))
    expect(setCookie).toBeDefined()

    using db = new Database(datastorePaths().database)
    db.run('UPDATE session SET expiresAt = ?', [new Date(Date.now() + 86_400_000).toISOString()])

    const response = await app.request('/test', {
      headers: { cookie: setCookie!.split(';', 1)[0]! }
    })
    expect(response.status).toBe(200)
    expect(await response.json()).toEqual({ email: 'session-test@example.org' })
    expect(
      response.headers.getSetCookie().some((cookie) => cookie.includes('pierre.session_token='))
    ).toBe(true)
  })
})
