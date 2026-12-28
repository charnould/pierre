import type { IntakeUnlockedPayload, IntakeUnlockResponse } from '@pierre/shared/intakes'

export type UnlockedSession = Pick<IntakeUnlockedPayload, 'form' | 'speechUrl'>

export function newSubmissionId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function')
    return crypto.randomUUID()
  const b = crypto.getRandomValues(new Uint8Array(16))
  b[6] = ((b[6] ?? 0) & 0x0f) | 0x40
  b[8] = ((b[8] ?? 0) & 0x3f) | 0x80
  return [...b]
    .map((n, i) => ([4, 6, 8, 10].includes(i) ? '-' : '') + n.toString(16).padStart(2, '0'))
    .join('')
}

export async function postJson<T>(url: string, init: RequestInit) {
  try {
    const res = await fetch(url, { method: 'POST', ...init })
    return { res, body: (await res.json().catch(() => null)) as T | null }
  } catch {
    return null
  }
}

export async function requestIntakeUnlock(url: string, password: string) {
  const out = await postJson<IntakeUnlockResponse>(url, {
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ password })
  })
  if (!out)
    return {
      ok: false as const,
      message: 'Erreur réseau. Veuillez réessayer.'
    }
  const d = out.res.ok && out.body && 'data' in out.body ? out.body.data : null
  if (d)
    return {
      ok: true as const,
      session: { form: d.form, speechUrl: d.speechUrl },
      initialSubmissionId: d.initialSubmissionId || newSubmissionId()
    }
  const e = out.body && 'error' in out.body ? out.body.error : undefined
  return {
    ok: false as const,
    message: e?.fields?.['_password'] || e?.message || 'Mot de passe incorrect.'
  }
}
