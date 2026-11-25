import { authSecret, serverBaseUrl } from '../auth'

const COOKIE_NAME = 'pierre_intake_session'
const DIGITS_RE = /^\d+$/

let cachedSecret = ''
let cachedKey: Uint8Array | null = null

function sessionKey(): Uint8Array {
  const secret = authSecret()
  if (cachedKey && cachedSecret === secret) return cachedKey
  cachedSecret = secret
  cachedKey = new Bun.CryptoHasher('sha256').update(`pierre:intake-session:${secret}`).digest()
  return cachedKey
}

function passwordsDigest(passwords: readonly string[]): string {
  return new Bun.CryptoHasher('sha256')
    .update([...passwords].sort().join('\0'))
    .digest('hex')
    .slice(0, 16)
}

function signPayload(token: string, exp: number, pwh: string): string {
  return new Bun.CryptoHasher('sha256', sessionKey()).update(`${token}.${exp}.${pwh}`).digest('hex')
}

function constantTimeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false
  let diff = 0
  for (let i = 0; i < a.length; i += 1) {
    diff |= a.charCodeAt(i) ^ b.charCodeAt(i)
  }
  return diff === 0
}

export function createIntakeSessionCookie(
  token: string,
  passwords: readonly string[],
  sessionMinutes: number,
  nowMs = Date.now()
): string {
  const maxAge = Math.max(1, Math.round(sessionMinutes)) * 60
  const exp = Math.floor(nowMs / 1000) + maxAge
  const sig = signPayload(token, exp, passwordsDigest(passwords))
  const secure = serverBaseUrl().startsWith('https://') ? '; Secure' : ''
  return `${COOKIE_NAME}=${exp}.${sig}; HttpOnly; SameSite=Lax; Path=/repondre/${encodeURIComponent(token)}; Max-Age=${maxAge}${secure}`
}

export function verifyIntakeSessionCookie(
  cookieHeader: string | undefined,
  token: string,
  passwords: readonly string[],
  nowMs = Date.now()
): boolean {
  if (!cookieHeader || passwords.length === 0) return false
  const pwh = passwordsDigest(passwords)
  const nowSec = Math.floor(nowMs / 1000)
  const prefix = `${COOKIE_NAME}=`

  for (const part of cookieHeader.split(';')) {
    const trimmed = part.trim()
    if (!trimmed.startsWith(prefix)) continue
    const segments = trimmed.slice(prefix.length).split('.')
    if (segments.length !== 2) continue
    const [expRaw, sig] = segments as [string, string]
    if (!DIGITS_RE.test(expRaw) || sig.length !== 64) continue
    const exp = Number(expRaw)
    if (!Number.isSafeInteger(exp) || exp <= nowSec) continue
    const expectedSig = signPayload(token, exp, pwh)
    if (constantTimeEqual(sig, expectedSig)) return true
  }
  return false
}
