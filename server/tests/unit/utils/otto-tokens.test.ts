import { Database } from 'bun:sqlite'
import { describe, expect, it } from 'bun:test'

import { Hono } from 'hono'

import { ottoTokens } from '../../../routes/admin/otto-tokens'
import type { User } from '../../../utils/_schema'
import {
  createOttoToken,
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
  it('stores only SHA-512 hash, verifies O(1), throttles last_used_at, and revokes instantly', () => {
    const created = createOttoToken('Ordonnanceur ERP')
    expect(created.token).toMatch(/^otto_[A-Za-z0-9_-]{43}$/)
    expect(created.summary.prefix).toBe(created.token.slice(0, 12))
    expect(created.summary.lastUsedAt).toBeNull()

    // Raw token is never stored in SQLite
    using db = new Database(datastorePaths().database)
    const row = db
      .query<{ token_hash: Uint8Array; name: string }, [string]>(
        'SELECT token_hash, name FROM otto_tokens WHERE id = ?'
      )
      .get(created.summary.id)
    expect(row?.token_hash.byteLength).toBe(64)
    expect(new TextDecoder().decode(row?.token_hash)).not.toContain(created.token)

    const t0 = Date.UTC(2026, 11, 19, 10, 0, 0)
    expect(verifyOttoToken(created.token, t0)).toBe(true)
    expect(verifyOttoToken('otto_invalid', t0)).toBe(false)
    expect(verifyOttoToken('', t0)).toBe(false)

    const afterFirst = listOttoTokens()[0]!
    expect(afterFirst.lastUsedAt).toBe(new Date(t0).toISOString())

    // Within 1 hour: last_used_at is throttled (no extra SQLite write)
    const t1 = t0 + 10 * 60_000
    expect(verifyOttoToken(created.token, t1)).toBe(true)
    expect(listOttoTokens()[0]!.lastUsedAt).toBe(new Date(t0).toISOString())

    // After 1 hour: last_used_at updates
    const t2 = t0 + 61 * 60_000
    expect(verifyOttoToken(created.token, t2)).toBe(true)
    expect(listOttoTokens()[0]!.lastUsedAt).toBe(new Date(t2).toISOString())

    // Revocation invalidates immediately even on cached reads
    expect(revokeOttoToken(created.summary.id)).toBe(true)
    expect(revokeOttoToken(created.summary.id)).toBe(false)
    expect(verifyOttoToken(created.token, t2 + 1000)).toBe(false)
  })

  it('exposes admin CRUD endpoints GET / POST / DELETE /admin/otto-tokens', async () => {
    const empty = await app.request('/admin/otto-tokens')
    expect(empty.status).toBe(200)
    expect(await empty.json()).toEqual({ data: [] })

    const invalid = await app.request('/admin/otto-tokens', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: '   ' })
    })
    expect(invalid.status).toBe(400)

    const createRes = await app.request('/admin/otto-tokens', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: 'Scripts annexes' })
    })
    expect(createRes.status).toBe(201)
    const created = (await createRes.json()) as {
      data: {
        token: string
        summary: { id: string; name: string; prefix: string }
      }
    }
    expect(created.data.token.startsWith('otto_')).toBe(true)
    expect(created.data.summary.name).toBe('Scripts annexes')

    const listed = (await (await app.request('/admin/otto-tokens')).json()) as {
      data: Array<{ id: string; name: string }>
    }
    expect(listed.data).toHaveLength(1)
    expect(listed.data[0]?.id).toBe(created.data.summary.id)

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
