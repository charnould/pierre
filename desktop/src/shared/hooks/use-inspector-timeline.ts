import type { TimelineResponse } from '@pierre/shared/timeline'
import { useEffect, useRef, useState } from 'react'

import { serverApi } from '@/shared/api'

const MAX_CACHE_ENTRIES = 24

type TimelineTarget = {
  url: string
  leaseId?: string
  clientId?: string
  ticketId?: string
  unitId?: string
}

const timelineCache = new Map<string, TimelineResponse>()

function normalizeTarget(input: {
  url: string | undefined
  leaseId?: string | null
  clientId?: string | null
  ticketId?: string | null
  unitId?: string | null
}): TimelineTarget | null {
  const url = input.url?.trim()
  if (!url) return null
  const leaseId = input.leaseId?.trim() || ''
  if (leaseId) return { url, leaseId }
  const clientId = input.clientId?.trim() || ''
  if (clientId) return { url, clientId }
  const ticketId = input.ticketId?.trim() || ''
  if (ticketId) return { url, ticketId }
  const unitId = input.unitId?.trim() || ''
  if (unitId) return { url, unitId }
  return null
}

function cacheKeyFor(target: TimelineTarget): string {
  return `${target.url}\0${target.leaseId ?? ''}\0${target.clientId ?? ''}\0${target.ticketId ?? ''}\0${target.unitId ?? ''}`
}

function touchCached(key: string): TimelineResponse | null {
  const hit = timelineCache.get(key)
  if (!hit) return null
  timelineCache.delete(key)
  timelineCache.set(key, hit)
  return hit
}

function writeCached(key: string, value: TimelineResponse): void {
  timelineCache.delete(key)
  timelineCache.set(key, value)
  if (timelineCache.size > MAX_CACHE_ENTRIES) {
    const oldest = timelineCache.keys().next().value
    if (oldest !== undefined) timelineCache.delete(oldest)
  }
}

async function fetchTimeline(target: TimelineTarget): Promise<TimelineResponse | null> {
  if (!serverApi.getTimeline) return null
  const result = await serverApi.getTimeline({
    url: target.url,
    ...(target.leaseId
      ? { id_bail: target.leaseId }
      : target.clientId
        ? { id_client: target.clientId }
        : target.ticketId
          ? { id_reclamation: target.ticketId }
          : { id_lot: target.unitId })
  })
  if (result) writeCached(cacheKeyFor(target), result)
  return result
}

export async function prefetchInspectorTimeline(input: {
  url: string | undefined
  leaseId?: string | null
  clientId?: string | null
  ticketId?: string | null
  unitId?: string | null
}): Promise<TimelineResponse | null> {
  const target = normalizeTarget(input)
  if (!target) return null
  const hit = touchCached(cacheKeyFor(target))
  if (hit) return hit
  try {
    return await fetchTimeline(target)
  } catch {
    return null
  }
}

export function invalidateInspectorTimeline(url?: string): void {
  if (!url) {
    timelineCache.clear()
    return
  }
  const prefix = `${url}\0`
  for (const key of timelineCache.keys()) {
    if (key.startsWith(prefix)) timelineCache.delete(key)
  }
}

export function useInspectorTimeline({
  url,
  leaseId,
  clientId,
  ticketId,
  unitId,
  enabled
}: {
  url: string | undefined
  leaseId?: string | null
  clientId?: string | null
  ticketId?: string | null
  unitId?: string | null
  enabled: boolean
}) {
  const baseLease = leaseId?.trim() || ''
  const baseClient = clientId?.trim() || ''
  const baseTicket = ticketId?.trim() || ''
  const baseUnit = unitId?.trim() || ''
  const baseKey = `${baseLease}\0${baseClient}\0${baseTicket}\0${baseUnit}`

  const [selectedLeaseOverride, setSelectedLeaseOverride] = useState<{
    baseKey: string
    leaseId: string
  } | null>(null)
  const [reloadNonce, setReloadNonce] = useState(0)

  const activeLease =
    selectedLeaseOverride?.baseKey === baseKey ? selectedLeaseOverride.leaseId : baseLease
  const activeClient = activeLease ? '' : baseClient
  const activeTicket = activeLease || activeClient ? '' : baseTicket
  const activeUnit = activeLease || activeClient || activeTicket ? '' : baseUnit
  const target = enabled
    ? normalizeTarget({
        url,
        leaseId: activeLease,
        clientId: activeClient,
        ticketId: activeTicket,
        unitId: activeUnit
      })
    : null

  const cacheKey = target ? cacheKeyFor(target) : ''
  const requestKey = cacheKey ? `${cacheKey}\0${reloadNonce}` : ''
  const cached = cacheKey ? (timelineCache.get(cacheKey) ?? null) : null
  const activeCacheKeyRef = useRef(cacheKey)

  const [state, setState] = useState<{ key: string; data: TimelineResponse | null }>({
    key: '',
    data: null
  })

  useEffect(() => {
    activeCacheKeyRef.current = cacheKey
  }, [cacheKey])

  useEffect(() => {
    if (!url || !cacheKey || !requestKey) return
    if (reloadNonce === 0 && touchCached(cacheKey)) return

    const activeTarget = normalizeTarget({
      url,
      leaseId: activeLease,
      clientId: activeClient,
      ticketId: activeTicket,
      unitId: activeUnit
    })
    if (!activeTarget) return

    let cancelled = false
    void fetchTimeline(activeTarget)
      .then((result) => {
        if (!cancelled) setState({ key: requestKey, data: result })
      })
      .catch(() => {
        if (!cancelled) setState({ key: requestKey, data: null })
      })

    return () => {
      cancelled = true
    }
  }, [activeClient, activeLease, activeTicket, activeUnit, cacheKey, reloadNonce, requestKey, url])

  const selectLease = (nextLeaseId: string) => {
    const trimmed = nextLeaseId.trim()
    if (!trimmed) return
    setSelectedLeaseOverride({ baseKey, leaseId: trimmed })
  }

  const refresh = () => {
    if (activeCacheKeyRef.current) timelineCache.delete(activeCacheKeyRef.current)
    setReloadNonce((n) => n + 1)
  }

  const settled = !requestKey || state.key === requestKey
  const data = requestKey && state.key === requestKey ? state.data : cached
  const loading = Boolean(requestKey) && !settled && cached == null

  return {
    timeline: data,
    loading,
    activeLeaseId: data?.bail?.id_bail || activeLease || null,
    isDefaultLease:
      !selectedLeaseOverride ||
      selectedLeaseOverride.baseKey !== baseKey ||
      selectedLeaseOverride.leaseId === baseLease,
    selectLease,
    refresh
  }
}
