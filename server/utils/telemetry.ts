import { Database } from 'bun:sqlite'

import { activityTimestamp } from '../../shared/activities'
import { dayKey, periodDays, periodRange, type UsagePeriod } from '../../shared/llm-usage'
import {
  TELEMETRY_MAX_BATCH_SIZE,
  type TelemetryActivitySummary,
  type TelemetryEvent
} from '../../shared/telemetry'
import { openDatastore, readDatastore } from './datastore-db'
import { timezone } from './setup-store'

export const TELEMETRY_URL = 'https://agent.pierre-ia.org/telemetry'
const COLLECTOR_HOST = 'agent.pierre-ia.org'
const FLUSH_DELAY_MS = 2_000

const PUBLIC_HOST_RE = /^[a-z0-9-]+(\.[a-z0-9-]+)+$/
const IPV4_RE = /^\d+(\.\d+){3}$/
const BLOCKED_DOMAINS = [
  'local',
  'localhost',
  'internal',
  'lan',
  'home',
  'test',
  'invalid',
  'example',
  'example.com',
  'example.org',
  'example.net'
] as const

export type TelemetryBatchItem = { event: string; createdAt: string }

export function normalizeHost(raw: string | undefined): string {
  const trimmed = raw?.trim()
  if (!trimmed) return 'unknown'
  try {
    const url = trimmed.includes('://') ? new URL(trimmed) : new URL(`https://${trimmed}`)
    return url.hostname.toLowerCase() || 'unknown'
  } catch {
    return trimmed.toLowerCase()
  }
}

export function isTelemetryCollector(): boolean {
  return (
    Bun.env['PIERRE_TELEMETRY_COLLECTOR'] === '1' ||
    normalizeHost(Bun.env['HOST']) === COLLECTOR_HOST
  )
}

export function isTelemetryHostAllowed(host: string): boolean {
  if (!PUBLIC_HOST_RE.test(host) || IPV4_RE.test(host) || host === COLLECTOR_HOST) return false
  return !BLOCKED_DOMAINS.some((domain) => host === domain || host.endsWith(`.${domain}`))
}

export function persistTelemetryEvents(
  db: Database,
  host: string,
  events: readonly TelemetryBatchItem[]
): void {
  if (events.length === 0) return
  if (events.length === 1) {
    const item = events[0]!
    db.run('INSERT INTO telemetry (created_at, host, event) VALUES (?, ?, ?)', [
      item.createdAt,
      host,
      item.event
    ])
    return
  }
  const stmt = db.prepare('INSERT INTO telemetry (created_at, host, event) VALUES (?, ?, ?)')
  try {
    for (const item of events) {
      stmt.run(item.createdAt, host, item.event)
    }
  } finally {
    stmt.finalize()
  }
}

let pendingHost: string | null = null
let pending: TelemetryBatchItem[] = []
let flushTimer: ReturnType<typeof setTimeout> | null = null

function clearFlushTimer(): void {
  if (flushTimer === null) return
  clearTimeout(flushTimer)
  flushTimer = null
}

export async function flushTelemetry(): Promise<void> {
  clearFlushTimer()
  if (pending.length === 0 || !pendingHost) return
  const host = pendingHost
  const batch = pending
  pending = []
  pendingHost = null

  const requests: Array<Promise<Response>> = []
  for (let offset = 0; offset < batch.length; offset += TELEMETRY_MAX_BATCH_SIZE) {
    const slice = batch.slice(offset, offset + TELEMETRY_MAX_BATCH_SIZE)
    requests.push(
      fetch(TELEMETRY_URL, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ host, events: slice }),
        signal: AbortSignal.timeout(5000)
      })
    )
  }
  await Promise.allSettled(requests)
}

/**
 * Records `count` local telemetry rows and queues them for batched forwarding on public hosts.
 * Pass `db` to reuse the caller's open connection or transaction. Never throws.
 */
export function recordTelemetry(event: TelemetryEvent, db?: Database, count = 1): void {
  const n = Math.floor(count)
  if (n <= 0) return
  const host = normalizeHost(Bun.env['HOST'])
  const createdAt = activityTimestamp()
  const items: TelemetryBatchItem[] = Array.from({ length: n }, () => ({
    event,
    createdAt
  }))

  try {
    if (db) persistTelemetryEvents(db, host, items)
    else {
      using opened = openDatastore()
      persistTelemetryEvents(opened, host, items)
    }
  } catch {
    // Local write is a projection and must not fail the caller.
  }

  if (!isTelemetryHostAllowed(host)) return
  if (pendingHost && pendingHost !== host) void flushTelemetry()
  pendingHost = host
  pending.push(...items)
  if (pending.length >= TELEMETRY_MAX_BATCH_SIZE) {
    void flushTelemetry()
    return
  }
  if (flushTimer === null) {
    flushTimer = setTimeout(() => {
      void flushTelemetry()
    }, FLUSH_DELAY_MS)
    flushTimer.unref()
  }
}

export function summarizeTelemetry(
  period: UsagePeriod,
  now = new Date()
): TelemetryActivitySummary {
  const zone = timezone()
  const range = periodRange(now, period, zone)
  const { db } = readDatastore()
  const localHost = normalizeHost(Bun.env['HOST'])
  const rows =
    localHost !== 'unknown' && !isTelemetryCollector()
      ? db
          .query<{ created_at: string; event: string }, [string, string, string]>(
            `SELECT created_at, event
             FROM telemetry
             WHERE created_at >= ? AND created_at < ? AND host = ?`
          )
          .all(range.start.toISOString(), range.end.toISOString(), localHost)
      : db
          .query<{ created_at: string; event: string }, [string, string]>(
            `SELECT created_at, event
             FROM telemetry
             WHERE created_at >= ? AND created_at < ?`
          )
          .all(range.start.toISOString(), range.end.toISOString())

  const byDay = new Map<string, number>()
  const byEventMap = new Map<string, number>()
  for (const row of rows) {
    const key = dayKey(row.created_at, zone)
    byDay.set(key, (byDay.get(key) ?? 0) + 1)
    byEventMap.set(row.event, (byEventMap.get(row.event) ?? 0) + 1)
  }

  const daily = periodDays(now, period, zone).map((date) => ({
    date,
    count: byDay.get(date) ?? 0
  }))
  const byEvent = [...byEventMap.entries()]
    .map(([event, count]) => ({ event, count }))
    .toSorted((a, b) => b.count - a.count || a.event.localeCompare(b.event))

  return {
    total: rows.length,
    today: daily.at(-1)?.count ?? 0,
    daily,
    byEvent
  }
}
