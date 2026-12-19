import { activityRowKey } from '@/features/activity/lib/feed-entry'
import type { ActivityListItem } from '@/shared/types/activities'

export const ACTIVITY_PAGE_SIZE = 50

export function refreshWindowLimit(loadedCount: number): number {
  return Math.max(ACTIVITY_PAGE_SIZE, loadedCount)
}

export function appendUniqueActivityRows(
  previous: ActivityListItem[],
  incoming: ActivityListItem[]
): ActivityListItem[] {
  if (incoming.length === 0) return previous
  const seen = new Set(previous.map(activityRowKey))
  const extra = incoming.filter((row) => !seen.has(activityRowKey(row)))
  return extra.length === 0 ? previous : [...previous, ...extra]
}

export function pageIsFull(receivedCount: number, requestedLimit: number): boolean {
  return requestedLimit > 0 && receivedCount >= requestedLimit
}
