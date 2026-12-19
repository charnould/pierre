import { serverApi } from '@/shared/api'
import type { Activity, ActivityListItem } from '@/shared/types/activities'
import type { LedgerMovementRow } from '@/shared/types/ledger'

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

const MAX_REPAYMENT_TIMELINES = 16
const cache = new Map<string, CacheRecord>()
const generations = new Map<string, number>()

function retainTimeline(key: string, record: CacheRecord): void {
  cache.delete(key)
  cache.set(key, record)
  while (cache.size > MAX_REPAYMENT_TIMELINES) {
    const oldest = cache.keys().next().value
    if (oldest === undefined) return
    cache.delete(oldest)
    generations.delete(oldest)
  }
}

export function clearRepaymentTimelineCache(): void {
  cache.clear()
  generations.clear()
}

export function repaymentTimelineCacheKey(
  url: string,
  id_client: string | undefined,
  id_bail: string | undefined
): string {
  return JSON.stringify([url, id_client ?? null, id_bail ?? null])
}

export function getRepaymentTimelineCache(key: string): RepaymentTimelineCacheEntry | null {
  const entry = cache.get(key)
  if (!entry) return null
  return {
    movements: entry.movements,
    notifications: entry.notifications,
    openActionEvents: entry.openActionEvents,
    movementsError: entry.movementsError,
    notificationsError: entry.notificationsError,
    openActionsError: entry.openActionsError,
    ...(entry.agentBusy !== undefined ? { agentBusy: entry.agentBusy } : {})
  }
}

export function setRepaymentTimelineCache(key: string, entry: RepaymentTimelineCacheEntry): void {
  const generation = (generations.get(key) ?? 0) + 1
  generations.set(key, generation)
  retainTimeline(key, {
    ...entry,
    generation,
    promise: undefined
  })
}

export function invalidateRepaymentTimelineCache(
  url: string,
  id_client: string | undefined,
  id_bail: string | undefined
): void {
  const key = repaymentTimelineCacheKey(url, id_client, id_bail)
  generations.set(key, (generations.get(key) ?? 0) + 1)
  cache.delete(key)
}

export function replaceActivityById(
  rows: ActivityListItem[],
  activity: Activity | ActivityListItem
): ActivityListItem[] {
  let found = false
  const next = rows.map((row) => {
    if (row.id !== activity.id) return row
    found = true
    return { ...row, ...activity }
  })
  return found ? next : rows
}

/** Applies a confirmed PATCH locally and invalidates any in-flight prefetch. */
export function patchRepaymentTimelineActivity(
  key: string,
  activity: Activity | ActivityListItem
): void {
  const existing = cache.get(key)
  const generation = (generations.get(key) ?? 0) + 1
  generations.set(key, generation)
  if (!existing) return
  retainTimeline(key, {
    ...existing,
    notifications: replaceActivityById(existing.notifications, activity),
    openActionEvents: replaceActivityById(existing.openActionEvents, activity),
    generation,
    promise: undefined
  })
}

export function prefetchRepaymentTimeline(params: {
  url: string
  id_client?: string
  id_bail?: string
  force?: boolean
}): Promise<RepaymentTimelineCacheEntry> {
  const key = repaymentTimelineCacheKey(params.url, params.id_client, params.id_bail)
  const existing = cache.get(key)
  if (!params.force && existing?.promise) return existing.promise

  const generation = (generations.get(key) ?? 0) + 1
  generations.set(key, generation)
  const fallback: RepaymentTimelineCacheEntry = {
    movements: existing?.movements ?? [],
    notifications: existing?.notifications ?? [],
    openActionEvents: existing?.openActionEvents ?? [],
    movementsError: existing?.movementsError ?? false,
    notificationsError: existing?.notificationsError ?? false,
    openActionsError: existing?.openActionsError ?? false,
    agentBusy: existing?.agentBusy ?? false
  }
  const promise = fetchRepaymentTimeline(params, fallback).then((entry) => {
    if (cache.get(key)?.generation === generation) {
      retainTimeline(key, { ...entry, generation, promise: undefined })
    }
    return entry
  })

  retainTimeline(key, {
    ...fallback,
    generation,
    promise
  })

  return promise
}

async function fetchRepaymentTimeline(
  params: {
    url: string
    id_client?: string
    id_bail?: string
  },
  fallback: RepaymentTimelineCacheEntry
): Promise<RepaymentTimelineCacheEntry> {
  const { url, id_bail } = params
  if (!id_bail) {
    return {
      movements: [],
      notifications: [],
      openActionEvents: [],
      movementsError: false,
      notificationsError: false,
      openActionsError: false
    }
  }
  if (!serverApi.getRepaymentTimeline) {
    return {
      ...fallback,
      movementsError: true,
      notificationsError: true,
      openActionsError: true
    }
  }

  try {
    const response = await serverApi.getRepaymentTimeline({ url, id_bail })
    if (!response) {
      return {
        ...fallback,
        movementsError: true,
        notificationsError: true,
        openActionsError: true
      }
    }
    return {
      movements: response.errors.movements ? fallback.movements : response.data.movements,
      notifications: response.errors.notifications
        ? fallback.notifications
        : response.data.notifications,
      openActionEvents: response.errors.openActions
        ? fallback.openActionEvents
        : response.data.openActionEvents,
      movementsError: response.errors.movements,
      notificationsError: response.errors.notifications,
      openActionsError: response.errors.openActions,
      agentBusy: Boolean(response.agentBusy)
    }
  } catch {
    return {
      ...fallback,
      movementsError: true,
      notificationsError: true,
      openActionsError: true
    }
  }
}
