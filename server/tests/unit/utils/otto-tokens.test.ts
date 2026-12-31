import { Database } from 'bun:sqlite'
import { describe, expect, it } from 'bun:test'

import { Hono } from 'hono'

import { ottoTokens } from '../../../routes/admin/otto-tokens'
import type { User } from '../../../utils/_schema'
import {
  createOttoToken,
  hasOttoPullToken,
  listOttoTokens,
  revokeOttoToken,
  verifyOttoToken
} from '../../../utils/otto-tokens'
import { datastorePaths } from '../../../utils/paths'
import { setupIdentityTestEnv } from './identity-test-env'

setupIdentityTestEnv('_test_otto_tokens')

const ADMIN: User = {
  email: 'admin@example.org',
  isAdministrator: true,
  moduleIds: [],
  profileId: null
}

const app = new Hono<{ Variables: { user: User } }>()
app.use('*', async (c, next) => {
  c.set('user', ADMIN)
  await next()
})
app.route('/admin/otto-tokens', ottoTokens)

describe('OTTO revocable SQLite tokens', () => {
  it('stores only SHA-512 hash, verifies O(1) with access scope, throttles last_used_at, tracks pull readiness, and revokes instantly', () => {
    expect(hasOttoPullToken()).toBe(false)

    const pushOnly = createOttoToken('Ingestion uniquement', 'push')
    expect(pushOnly.summary.access).toBe('push')
    expect(hasOttoPullToken()).toBe(false)
    expect(verifyOttoToken(pushOnly.token)).toEqual({
      id: pushOnly.summary.id,
      access: 'push'
    })
    expect(revokeOttoToken(pushOnly.summary.id)).toBe(true)

    const created = createOttoToken('Ordonnanceur ERP')
    expect(created.token).toMatch(/^otto_[A-Za-z0-9_-]{43}$/)
    expect(created.summary.prefix).toBe(created.token.slice(0, 12))
    expect(created.summary.access).toBe('all')
    expect(created.summary.lastUsedAt).toBeNull()
    expect(hasOttoPullToken()).toBe(true)

    // Raw token is never stored in SQLite
    using db = new Database(datastorePaths().database)
    const row = db
      .query<{ token_hash: Uint8Array; name: string; access: string }, [string]>(
        'SELECT token_hash, name, access FROM otto_tokens WHERE id = ?'
      )
      .get(created.summary.id)
    expect(row?.token_hash.byteLength).toBe(64)
    expect(row?.access).toBe('all')
    expect(new TextDecoder().decode(row?.token_hash)).not.toContain(created.token)

    const t0 = Date.UTC(2026, 11, 19, 10, 0, 0)
    expect(verifyOttoToken(created.token, t0)).toEqual({
      id: created.summary.id,
      access: 'all'
    })
    expect(verifyOttoToken('otto_invalid', t0)).toBeNull()
    expect(verifyOttoToken('', t0)).toBeNull()

    const afterFirst = listOttoTokens()[0]!
    expect(afterFirst.lastUsedAt).toBe(new Date(t0).toISOString())

    // Within 1 hour: last_used_at is throttled (no extra SQLite write)
    const t1 = t0 + 10 * 60_000
    expect(verifyOttoToken(created.token, t1)).toEqual({
      id: created.summary.id,
      access: 'all'
    })
    expect(listOttoTokens()[0]!.lastUsedAt).toBe(new Date(t0).toISOString())

    // After 1 hour: last_used_at updates
    const t2 = t0 + 61 * 60_000
    expect(verifyOttoToken(created.token, t2)).toEqual({
      id: created.summary.id,
      access: 'all'
    })
    expect(listOttoTokens()[0]!.lastUsedAt).toBe(new Date(t2).toISOString())

    // Revocation invalidates immediately even on cached reads
    expect(revokeOttoToken(created.summary.id)).toBe(true)
    expect(revokeOttoToken(created.summary.id)).toBe(false)
    expect(verifyOttoToken(created.token, t2 + 1000)).toBeNull()
    expect(hasOttoPullToken()).toBe(false)
  })

  it('exposes admin CRUD endpoints GET / POST / DELETE /admin/otto-tokens with scoped access', async () => {
    const empty = await app.request('/admin/otto-tokens')
    expect(empty.status).toBe(200)
    expect(await empty.json()).toEqual({ data: [] })

    const invalid = await app.request('/admin/otto-tokens', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: '   ' })
    })
    expect(invalid.status).toBe(400)

    const invalidAccess = await app.request('/admin/otto-tokens', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: 'Bad scope', access: 'admin' })
    })
    expect(invalidAccess.status).toBe(400)

    const createRes = await app.request('/admin/otto-tokens', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: 'Scripts annexes', access: 'pull' })
    })
    expect(createRes.status).toBe(201)
    const created = (await createRes.json()) as {
      data: {
        token: string
        summary: { id: string; name: string; prefix: string; access: string }
      }
    }
    expect(created.data.token.startsWith('otto_')).toBe(true)
    expect(created.data.summary.name).toBe('Scripts annexes')
    expect(created.data.summary.access).toBe('pull')

    const listed = (await (await app.request('/admin/otto-tokens')).json()) as {
      data: Array<{ id: string; name: string; access: string }>
    }
    expect(listed.data).toHaveLength(1)
    expect(listed.data[0]?.id).toBe(created.data.summary.id)
    expect(listed.data[0]?.access).toBe('pull')

    const del = await app.request(`/admin/otto-tokens/${created.data.summary.id}`, {
      method: 'DELETE'
    })
    expect(del.status).toBe(204)

    const delAgain = await app.request(`/admin/otto-tokens/${created.data.summary.id}`, {
      method: 'DELETE'
    })
    expect(delAgain.status).toBe(404)
  })
})
