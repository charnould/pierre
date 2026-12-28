import type { ActivityListItem, ActivityModule } from '@pierre/shared/activities'

export function useUnreadCaseIds(
  rows: readonly ActivityListItem[],
  module: ActivityModule,
  normalizeRef?: (targetRef: string) => string
): ReadonlySet<string> {
  const ids = new Set<string>()
  for (const row of rows) {
    if (row.read || row.module !== module) continue
    const raw = row.targetRef.trim()
    if (!raw) continue
    const key = normalizeRef ? normalizeRef(raw) : raw
    if (key) ids.add(key)
  }
  return ids
}
