import type { ActivityListItem } from '@pierre/shared/activities'

import { activityRowKey } from '@/features/activity/lib/feed-entry'

export const ACTIVITY_PAGE_SIZE = 50
export function refreshWindowLimit(n: number) {
  return Math.max(ACTIVITY_PAGE_SIZE, n)
}
export function pageIsFull(received: number, limit: number) {
  return limit > 0 && received >= limit
}

export function appendUniqueActivityRows(prev: ActivityListItem[], incoming: ActivityListItem[]) {
  if (incoming.length === 0) return prev
  const seen = new Set(prev.map(activityRowKey))
  const extra = incoming.filter((row) => !seen.has(activityRowKey(row)))
  return extra.length === 0 ? prev : [...prev, ...extra]
}
