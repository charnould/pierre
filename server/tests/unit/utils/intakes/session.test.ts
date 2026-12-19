import { afterAll, beforeAll, describe, expect, it } from 'bun:test'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import {
  createIntakeSessionCookie,
  verifyIntakeSessionCookie
} from '../../../../utils/intakes/session'
import { initMasterKey } from '../../../../utils/master-key'
import { setDatastoreRoot } from '../../../../utils/paths'

let root = ''

beforeAll(async () => {
  root = await mkdtemp(join(tmpdir(), 'pierre-intake-session-'))
  setDatastoreRoot(root)
  await initMasterKey()
})

afterAll(async () => {
  setDatastoreRoot(null)
  await rm(root, { recursive: true, force: true })
})

describe('intake HMAC-SHA-512 session cookies', () => {
  it('signs and verifies sliding HMAC-SHA-512 intake session cookies', () => {
    const now = Date.UTC(2026, 10, 25, 12, 0, 0)
    const setCookie = createIntakeSessionCookie('tok-1', ['p1', 'p2'], 15, now)
    expect(setCookie).toContain('HttpOnly')
    expect(setCookie).toContain('SameSite=Lax')
    expect(setCookie).toContain('Path=/repondre/tok-1')
    expect(setCookie).toContain('Max-Age=900')
    const cookiePair = setCookie.split(';')[0]!
    const cookieValue = cookiePair.split('=')[1]!
    const parts = cookieValue.split('.')
    expect(parts).toHaveLength(2)
    expect(parts[1]).toMatch(/^[a-f0-9]{128}$/)

    expect(verifyIntakeSessionCookie(cookiePair, 'tok-1', ['p2', 'p1'], now + 60_000)).toBe(true)
    expect(verifyIntakeSessionCookie(cookiePair, 'tok-1', ['p1', 'p2'], now + 15 * 60_000)).toBe(
      false
    )
    expect(verifyIntakeSessionCookie(cookiePair, 'tok-2', ['p1', 'p2'], now + 60_000)).toBe(false)
    expect(verifyIntakeSessionCookie(cookiePair, 'tok-1', ['p1'], now + 60_000)).toBe(false)
    expect(verifyIntakeSessionCookie(`${cookiePair}x`, 'tok-1', ['p1', 'p2'], now + 60_000)).toBe(
      false
    )
  })
})
