import type { UpdateEntry } from '@/features/updates/types'

type Slugs = string[] | undefined

export function resolveUpdatesReadSlugs(slugs: Slugs) {
  return slugs ?? []
}
export function isUpdateEntryUnread(slugs: Slugs, entry: UpdateEntry) {
  return !slugs?.includes(entry.slug)
}
export function markEntryRead(slugs: Slugs, slug: string) {
  return slugs?.includes(slug) ? slugs : [...(slugs ?? []), slug]
}
export function markEntryUnread(slugs: Slugs, slug: string) {
  return slugs?.includes(slug) ? slugs.filter((s) => s !== slug) : (slugs ?? [])
}
export function markAllUpdatesRead(list: UpdateEntry[], slugs: Slugs) {
  return !list.length ? (slugs ?? []) : [...new Set([...(slugs ?? []), ...list.map((e) => e.slug)])]
}
export function countUnread(list: UpdateEntry[], slugs: Slugs) {
  return list.filter((e) => isUpdateEntryUnread(slugs, e)).length
}
export function latestUnreadEntry(list: UpdateEntry[], slugs: Slugs) {
  return list.find((e) => isUpdateEntryUnread(slugs, e)) ?? null
}
