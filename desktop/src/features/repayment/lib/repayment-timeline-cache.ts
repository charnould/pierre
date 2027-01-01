import type { Activity, ActivityListItem } from '@pierre/shared/activities'
import type { LedgerMovementRow } from '@pierre/shared/ledger'

import { serverApi } from '@/shared/api'

export type RepaymentTimelineCacheEntry = {
  movements: LedgerMovementRow[]
  notifications: ActivityListItem[]
  openActionEvents: ActivityListItem[]
  movementsError: boolean
  notificationsError: boolean
  openActionsError: boolean
  agentBusy?: boolean
}

type CacheRecord = RepaymentTimelineCacheEntry & {
  generation: number
  promise?: Promise<RepaymentTimelineCacheEntry>
}

export const EMPTY_TIMELINE_ENTRY: RepaymentTimelineCacheEntry = {
  movements: [],
  notifications: [],
  openActionEvents: [],
  movementsError: false,
  notificationsError: false,
  openActionsError: false,
  agentBusy: false
}

const cache = new Map<string, CacheRecord>()
const generations = new Map<string, number>()
function nextGen(k: string) {
  const g = (generations.get(k) ?? 0) + 1
  generations.set(k, g)
  return g
}

function retain(key: string, record: CacheRecord) {
  cache.delete(key)
  cache.set(key, record)
  while (cache.size > 16) {
    const oldest = cache.keys().next().value
    if (oldest === undefined) return
    cache.delete(oldest)
    generations.delete(oldest)
  }
}

export function clearRepaymentTimelineCache() {
  cache.clear()
  generations.clear()
}
export function repaymentTimelineCacheKey(url: string, clientId?: string, leaseId?: string) {
  return JSON.stringify([url, clientId ?? null, leaseId ?? null])
}

export function getRepaymentTimelineCache(key: string): RepaymentTimelineCacheEntry | null {
  const e = cache.get(key)
  if (!e) return null
  const { generation: _generation, promise: _promise, ...entry } = e
  return entry
}
export function setRepaymentTimelineCache(key: string, entry: RepaymentTimelineCacheEntry) {
  return retain(key, {
    ...entry,
    generation: nextGen(key),
    promise: undefined
  })
}
export function invalidateRepaymentTimelineCache(url: string, clientId?: string, leaseId?: string) {
  const key = repaymentTimelineCacheKey(url, clientId, leaseId)
  nextGen(key)
  cache.delete(key)
}
export function replaceActivityById(
  rows: ActivityListItem[],
  activity: Activity | ActivityListItem
) {
  let found = false
  const next = rows.map((r) => (r.id === activity.id ? ((found = true), { ...r, ...activity }) : r))
  return found ? next : rows
}
export function patchRepaymentTimelineActivity(key: string, activity: Activity | ActivityListItem) {
  const existing = cache.get(key)
  const generation = nextGen(key)
  if (existing) {
    retain(key, {
      ...existing,
      notifications: replaceActivityById(existing.notifications, activity),
      openActionEvents: replaceActivityById(existing.openActionEvents, activity),
      generation,
      promise: undefined
    })
  }
}

function fail(fb: RepaymentTimelineCacheEntry): RepaymentTimelineCacheEntry {
  return {
    ...fb,
    movementsError: true,
    notificationsError: true,
    openActionsError: true
  }
}

export function prefetchRepaymentTimeline(p: {
  url: string
  id_client?: string
  id_bail?: string
  force?: boolean
}): Promise<RepaymentTimelineCacheEntry> {
  const key = repaymentTimelineCacheKey(p.url, p.id_client, p.id_bail)
  const existing = cache.get(key)
  if (!p.force && existing?.promise) return existing.promise
  const generation = nextGen(key)
  const fb: RepaymentTimelineCacheEntry = {
    ...EMPTY_TIMELINE_ENTRY,
    ...existing,
    agentBusy: existing?.agentBusy ?? false
  }
  const promise = (async (): Promise<RepaymentTimelineCacheEntry> => {
    if (!p.id_bail) return EMPTY_TIMELINE_ENTRY
    if (!serverApi.getRepaymentTimeline) return fail(fb)
    try {
      const res = await serverApi.getRepaymentTimeline({
        url: p.url,
        id_bail: p.id_bail
      })
      if (!res) return fail(fb)
      const { errors: e, data: d } = res
      return {
        movements: e.movements ? fb.movements : d.movements,
        notifications: e.notifications ? fb.notifications : d.notifications,
        openActionEvents: e.openActions ? fb.openActionEvents : d.openActionEvents,
        movementsError: e.movements,
        notificationsError: e.notifications,
        openActionsError: e.openActions,
        agentBusy: Boolean(res.agentBusy)
      }
    } catch {
      return fail(fb)
    }
  })().then((entry) => {
    if (cache.get(key)?.generation === generation)
      retain(key, { ...entry, generation, promise: undefined })
    return entry
  })
  retain(key, { ...fb, generation, promise })
  return promise
}
