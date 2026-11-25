import { describe, expect, it } from 'bun:test'

import {
  createIntakeSessionCookie,
  verifyIntakeSessionCookie
} from '../../../../utils/intakes/session'

describe('intake HMAC session cookies', () => {
  it('signs and verifies sliding HMAC intake session cookies', () => {
    const now = Date.UTC(2026, 10, 25, 12, 0, 0)
    const setCookie = createIntakeSessionCookie('tok-1', ['p1', 'p2'], 15, now)
    expect(setCookie).toContain('HttpOnly')
    expect(setCookie).toContain('SameSite=Lax')
    expect(setCookie).toContain('Path=/repondre/tok-1')
    expect(setCookie).toContain('Max-Age=900')
    const cookiePair = setCookie.split(';')[0]!
    const cookieValue = cookiePair.split('=')[1]!
    expect(cookieValue.split('.')).toHaveLength(2)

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
