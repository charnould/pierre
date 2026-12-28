import type { TimelineResponse } from '@pierre/shared/timeline'
import { useEffect, useState } from 'react'

import { serverApi } from '@/shared/api'

const MAX_CACHE_ENTRIES = 24
const timelineCache = new Map<string, TimelineResponse>()

type TimelineInput = {
  url: string | undefined
  leaseId?: string | null
  clientId?: string | null
  ticketId?: string | null
  unitId?: string | null
}
type TimelineTarget = {
  url: string
  field: 'id_bail' | 'id_client' | 'id_reclamation' | 'id_lot'
  id: string
}

const TARGET_MAP = [
  ['leaseId', 'id_bail'],
  ['clientId', 'id_client'],
  ['ticketId', 'id_reclamation'],
  ['unitId', 'id_lot']
] as const

function normalizeTarget(input: TimelineInput): TimelineTarget | null {
  const url = input.url?.trim()
  if (!url) return null
  for (const [prop, field] of TARGET_MAP) {
    const id = input[prop]?.trim()
    if (id) return { url, field, id }
  }
  return null
}

function cacheKeyFor(t: TimelineTarget) {
  return `${t.url}\0${t.field}\0${t.id}`
}

function touchCached(key: string): TimelineResponse | null {
  const hit = timelineCache.get(key)
  if (!hit) return null
  timelineCache.delete(key)
  timelineCache.set(key, hit)
  return hit
}

async function fetchTimeline(target: TimelineTarget): Promise<TimelineResponse | null> {
  if (!serverApi.getTimeline) return null
  const result = await serverApi.getTimeline({
    url: target.url,
    [target.field]: target.id
  })
  if (result) {
    const key = cacheKeyFor(target)
    timelineCache.delete(key)
    timelineCache.set(key, result)
    if (timelineCache.size > MAX_CACHE_ENTRIES) {
      const oldest = timelineCache.keys().next().value
      if (oldest !== undefined) timelineCache.delete(oldest)
    }
  }
  return result
}

export async function prefetchInspectorTimeline(
  input: TimelineInput
): Promise<TimelineResponse | null> {
  const target = normalizeTarget(input)
  if (!target) return null
  return touchCached(cacheKeyFor(target)) ?? fetchTimeline(target).catch(() => null)
}

export function invalidateInspectorTimeline(url?: string): void {
  if (!url) return timelineCache.clear()
  for (const key of timelineCache.keys()) if (key.startsWith(`${url}\0`)) timelineCache.delete(key)
}

export function useInspectorTimeline({
  url,
  leaseId,
  clientId,
  ticketId,
  unitId,
  enabled
}: TimelineInput & { enabled: boolean }) {
  const baseLease = leaseId?.trim() || ''
  const baseKey = `${baseLease}\0${clientId?.trim() || ''}\0${ticketId?.trim() || ''}\0${unitId?.trim() || ''}`
  const [override, setOverride] = useState<{
    baseKey: string
    leaseId: string
  } | null>(null)
  const [reloadNonce, setReloadNonce] = useState(0)
  const [state, setState] = useState<{
    key: string
    data: TimelineResponse | null
  }>({
    key: '',
    data: null
  })

  const activeLease = override?.baseKey === baseKey ? override.leaseId : baseLease
  const target = enabled
    ? normalizeTarget({
        url,
        leaseId: activeLease,
        clientId: activeLease ? '' : clientId,
        ticketId: activeLease ? '' : ticketId,
        unitId: activeLease ? '' : unitId
      })
    : null
  const cacheKey = target ? cacheKeyFor(target) : ''
  const requestKey = cacheKey ? `${cacheKey}\0${reloadNonce}` : ''
  const cached = cacheKey ? (timelineCache.get(cacheKey) ?? null) : null

  useEffect(() => {
    if (!cacheKey || !requestKey || (reloadNonce === 0 && touchCached(cacheKey))) return
    const [targetUrl, field, id] = cacheKey.split('\0') as [string, TimelineTarget['field'], string]
    let cancelled = false
    void fetchTimeline({ url: targetUrl, field, id })
      .then((data) => !cancelled && setState({ key: requestKey, data }))
      .catch(() => !cancelled && setState({ key: requestKey, data: null }))
    return () => {
      cancelled = true
    }
  }, [cacheKey, reloadNonce, requestKey])

  const data = requestKey && state.key === requestKey ? state.data : cached
  return {
    timeline: data,
    loading: Boolean(requestKey) && state.key !== requestKey && cached == null,
    activeLeaseId: data?.bail?.id_bail || activeLease || null,
    isDefaultLease: !override || override.baseKey !== baseKey || override.leaseId === baseLease,
    selectLease: (next: string) => {
      if (next.trim()) setOverride({ baseKey, leaseId: next.trim() })
    },
    refresh: () => {
      if (cacheKey) timelineCache.delete(cacheKey)
      setReloadNonce((n) => n + 1)
    }
  }
}
