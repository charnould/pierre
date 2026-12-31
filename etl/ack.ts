// Client HTTP ouvert `otto ack` : acquitte des activités ERP (`PATCH /otto/activites`).

import { createPalette, statusMark } from '../shared/terminal-ui'
import {
  fetchWithRetry,
  normalizePushUrl,
  type PushDeps,
  readErrorExcerpt,
  resolveAuthToken
} from './push'
import { OTTO_VERSION } from './update'

const ACK_TIMEOUT_MS = 30_000
const ACK_BATCH_SIZE = 5000
const POSITIVE_INT_RE = /^[1-9]\d*$/u

export type AckStatus = 'envoye' | 'echoue'

export type AckOptions = {
  status?: AckStatus
  reason?: string
  env?: Record<string, string | undefined>
  deps?: PushDeps
}

export type AckResult = {
  url: string
  status: AckStatus
  requested: number
  updated: number
}

export function parseActivityIds(raw: string): number[] {
  const tokens = raw
    .split(/[\s,]+/u)
    .map((part) => part.trim())
    .filter(Boolean)
  const ids: number[] = []
  for (const token of tokens) {
    if (!POSITIVE_INT_RE.test(token)) {
      throw new Error(`Identifiant d’activité invalide : « ${token} » (entier positif attendu).`)
    }
    const num = Number(token)
    if (!Number.isSafeInteger(num)) {
      throw new Error(`Identifiant d’activité hors limites : « ${token} ».`)
    }
    ids.push(num)
  }
  return ids
}

export async function ackActivities(
  rawUrl: string,
  ids: readonly number[],
  options: AckOptions = {}
): Promise<AckResult> {
  const status: AckStatus = options.status ?? 'envoye'
  const reason = options.reason?.trim()
  if (reason && status !== 'echoue') {
    throw new Error('Option --reason réservée à --status echoue.')
  }

  const baseUrl = normalizePushUrl(rawUrl)
  const uniqueIds = [...new Set(ids)]
  if (uniqueIds.length === 0) {
    return { url: baseUrl, status, requested: 0, updated: 0 }
  }

  const token = await resolveAuthToken(options.env ?? Bun.env)
  const deps = {
    fetch: options.deps?.fetch ?? ((input: string, init?: RequestInit) => fetch(input, init)),
    sleep: options.deps?.sleep ?? ((ms: number) => Bun.sleep(ms))
  }
  const ackUrl = `${baseUrl}/activites`
  const headers: Record<string, string> = {
    'User-Agent': `otto/${OTTO_VERSION}`,
    'Content-Type': 'application/json',
    Accept: 'application/json',
    ...(token ? { Authorization: `Bearer ${token}` } : {})
  }

  let updated = 0
  for (let offset = 0; offset < uniqueIds.length; offset += ACK_BATCH_SIZE) {
    const chunk = uniqueIds.slice(offset, offset + ACK_BATCH_SIZE)
    const body = { ids: chunk, status, ...(reason ? { reason } : {}) }
    const res = await fetchWithRetry(
      ackUrl,
      { method: 'PATCH', headers, body: JSON.stringify(body) },
      ACK_TIMEOUT_MS,
      deps
    )
    if (!res.ok) {
      const detail = await readErrorExcerpt(res)
      throw new Error(`PATCH ${ackUrl} a échoué (HTTP ${res.status})${detail}`)
    }
    const payload = (await res.json()) as { data?: { updated?: number } }
    updated += payload.data?.updated ?? 0
  }

  return { url: baseUrl, status, requested: uniqueIds.length, updated }
}

export function formatAckReport(result: AckResult, options: { color?: boolean } = {}): string {
  const c = createPalette(options.color ?? false)
  if (result.requested === 0) {
    return `  ${statusMark(c, 'warn')}  ${c.bold}AUCUN ID${c.reset} — aucun acquittement envoyé\n`
  }
  return `  ${statusMark(c, 'ok')}  ${c.bold}ACQUITTÉ${c.reset} ${c.dim}(${result.status})${c.reset} → ${result.url}\n     ${c.dim}${result.updated}/${result.requested} activité(s) mise(s) à jour${c.reset}\n`
}
