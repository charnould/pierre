import { useState } from 'react'

export function useDirectoryFilterSort<T, SortKey extends string>(options: {
  items: readonly T[]
  defaultSort: SortKey
  matchesQuery: (item: T, normalizedQuery: string) => boolean
  compare: (a: T, b: T, sortKey: SortKey) => number
}) {
  const [query, setQuery] = useState('')
  const [sortKey, setSortKey] = useState<SortKey>(options.defaultSort)
  const q = query.trim().toLowerCase()
  const filtered = q
    ? options.items.filter((item) => options.matchesQuery(item, q))
    : [...options.items]
  filtered.sort((a, b) => options.compare(a, b, sortKey))
  return { query, setQuery, sortKey, setSortKey, items: filtered }
}
