import type { IntakeUnlockedPayload, IntakeUnlockResponse } from '@pierre/shared/intakes'

export type UnlockedSession = Pick<IntakeUnlockedPayload, 'form' | 'speechUrl'>

type UnlockResult =
  | { ok: true; session: UnlockedSession; initialSubmissionId: string }
  | { ok: false; message: string }

/** Generates a UUID v4 even on plain HTTP non-localhost origins where `crypto.randomUUID` is unavailable. */
export function newSubmissionId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID()
  }
  const bytes = new Uint8Array(16)
  crypto.getRandomValues(bytes)
  bytes[6] = (bytes[6]! & 0x0f) | 0x40
  bytes[8] = (bytes[8]! & 0x3f) | 0x80
  const hex = Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('')
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`
}

export async function requestIntakeUnlock(
  unlockUrl: string,
  password: string
): Promise<UnlockResult> {
  try {
    const response = await fetch(unlockUrl, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ password })
    })
    const payload = (await response.json().catch(() => null)) as IntakeUnlockResponse | null

    if (response.ok && payload && 'data' in payload) {
      return {
        ok: true,
        session: {
          form: payload.data.form,
          speechUrl: payload.data.speechUrl
        },
        initialSubmissionId: payload.data.initialSubmissionId || newSubmissionId()
      }
    }

    const err = payload && 'error' in payload ? payload.error : undefined
    return {
      ok: false,
      message: err?.fields?._password || err?.message || 'Mot de passe incorrect.'
    }
  } catch {
    return { ok: false, message: 'Erreur réseau. Veuillez réessayer.' }
  }
}
