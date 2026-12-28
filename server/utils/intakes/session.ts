import type { Context } from 'hono'
import { generateCookie, getCookie, setCookie } from 'hono/cookie'

import { constantTimeEqual, hmacSha512, sha512Hex } from '../../../shared/crypto'
import { serverBaseUrl } from '../auth'
import { masterKey } from '../master-key'

const COOKIE_NAME = 'pierre_intake_session'
const DIGITS_RE = /^\d+$/
const HEX_128_RE = /^[a-f0-9]{128}$/

function passwordsDigest(passwords: readonly string[]): string {
  return sha512Hex([...passwords].toSorted().join('\0')).slice(0, 16)
}

function signPayload(token: string, exp: number, pwh: string): Uint8Array {
  return hmacSha512(masterKey().intakeHmacKey, `${token}.${exp}.${pwh}`)
}

function intakeCookieOptions(token: string, maxAge: number) {
  return {
    httpOnly: true,
    sameSite: 'Lax' as const,
    path: `/repondre/${encodeURIComponent(token)}`,
    maxAge,
    secure: serverBaseUrl().startsWith('https://')
  }
}

function buildSessionValue(
  token: string,
  passwords: readonly string[],
  sessionMinutes: number,
  nowMs: number
): { value: string; maxAge: number } {
  const maxAge = Math.max(1, Math.round(sessionMinutes)) * 60
  const exp = Math.floor(nowMs / 1000) + maxAge
  const sig = signPayload(token, exp, passwordsDigest(passwords)).toHex()
  return { value: `${exp}.${sig}`, maxAge }
}

function verifyValue(
  rawValue: string | undefined,
  token: string,
  passwords: readonly string[],
  nowMs: number
): boolean {
  if (!rawValue || passwords.length === 0) return false
  const segments = rawValue.split('.')
  if (segments.length !== 2) return false
  const [expRaw, sigHex] = segments as [string, string]
  if (!DIGITS_RE.test(expRaw) || !HEX_128_RE.test(sigHex)) return false
  const exp = Number(expRaw)
  const nowSec = Math.floor(nowMs / 1000)
  if (!Number.isSafeInteger(exp) || exp <= nowSec) return false
  const received = Uint8Array.fromHex(sigHex)
  const payload = `${token}.${exp}.${passwordsDigest(passwords)}`
  for (const key of masterKey().intakeHmacKeys) {
    if (constantTimeEqual(received, hmacSha512(key, payload))) return true
  }
  return false
}

export function setIntakeSessionCookie(
  c: Context,
  token: string,
  passwords: readonly string[],
  sessionMinutes: number,
  nowMs = Date.now()
): void {
  const { value, maxAge } = buildSessionValue(token, passwords, sessionMinutes, nowMs)
  setCookie(c, COOKIE_NAME, value, intakeCookieOptions(token, maxAge))
}

export function hasValidIntakeSessionCookie(
  c: Context,
  token: string,
  passwords: readonly string[],
  nowMs = Date.now()
): boolean {
  return verifyValue(getCookie(c, COOKIE_NAME), token, passwords, nowMs)
}

export function createIntakeSessionCookie(
  token: string,
  passwords: readonly string[],
  sessionMinutes: number,
  nowMs = Date.now()
): string {
  const { value, maxAge } = buildSessionValue(token, passwords, sessionMinutes, nowMs)
  return generateCookie(COOKIE_NAME, value, intakeCookieOptions(token, maxAge))
}

export function verifyIntakeSessionCookie(
  cookieHeader: string | undefined,
  token: string,
  passwords: readonly string[],
  nowMs = Date.now()
): boolean {
  if (!cookieHeader || passwords.length === 0) return false
  const prefix = `${COOKIE_NAME}=`
  for (const part of cookieHeader.split(';')) {
    const trimmed = part.trim()
    if (!trimmed.startsWith(prefix)) continue
    if (verifyValue(trimmed.slice(prefix.length), token, passwords, nowMs)) return true
  }
  return false
}
