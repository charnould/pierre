import type { Activity, ActivityListItem } from '@pierre/shared/activities'
import { useCallback, useEffect, useEffectEvent, useRef, useState } from 'react'

import { buildRepaymentTimeline } from '../lib/build-repayment-timeline'
import { resolveTenantDebtEpisode } from '../lib/build-tenant-balance-series'
import {
  EMPTY_TIMELINE_ENTRY,
  getRepaymentTimelineCache,
  patchRepaymentTimelineActivity,
  prefetchRepaymentTimeline,
  type RepaymentTimelineCacheEntry,
  repaymentTimelineCacheKey,
  replaceActivityById
} from '../lib/repayment-timeline-cache'

export type TimelineRefreshResult = {
  ok: boolean
  movementsError: boolean
  notificationsError: boolean
  openActionsError: boolean
}

const IDLE: TimelineRefreshResult = {
  ok: true,
  movementsError: false,
  notificationsError: false,
  openActionsError: false
}
type State = RepaymentTimelineCacheEntry & {
  key: string | null
  status: 'idle' | 'loading' | 'refreshing' | 'ready'
}
function mk(key: string | null, e: RepaymentTimelineCacheEntry, status: State['status']): State {
  return {
    ...e,
    key,
    agentBusy: e.agentBusy ?? false,
    status
  }
}

export function useRepaymentTenantTimeline(
  url: string | undefined,
  clientId: string | undefined,
  leaseId: string | undefined,
  enabled = true,
  currentBalance?: number,
  onAgentSettled?: () => void
) {
  const requestKey = enabled && url ? repaymentTimelineCacheKey(url, clientId, leaseId) : null
  const [state, setState] = useState<State>(() => {
    if (!requestKey) return mk(null, EMPTY_TIMELINE_ENTRY, 'idle')
    const c = getRepaymentTimelineCache(requestKey)
    return c ? mk(requestKey, c, 'ready') : mk(requestKey, EMPTY_TIMELINE_ENTRY, 'loading')
  })
  const reqIdRef = useRef(0)
  const notifyAgentSettled = useEffectEvent(() => onAgentSettled?.())

  const loadEntry = useCallback(
    async (force?: boolean) => {
      if (!requestKey || !url) return null
      const id = ++reqIdRef.current
      const captured = requestKey
      const entry = await prefetchRepaymentTimeline({
        url,
        id_client: clientId,
        id_bail: leaseId,
        force
      })
      if (id !== reqIdRef.current) return null
      setState(mk(captured, entry, 'ready'))
      return entry
    },
    [clientId, leaseId, requestKey, url]
  )

  const refresh = useCallback(
    async (options?: { force?: boolean }): Promise<TimelineRefreshResult> => {
      if (!requestKey || !url) return IDLE
      const cached = getRepaymentTimelineCache(requestKey)
      setState((cur) => {
        const has =
          cur.status === 'ready' ||
          cur.status === 'refreshing' ||
          cur.notifications.length > 0 ||
          cur.movements.length > 0 ||
          cur.openActionEvents.length > 0
        if (cur.key === requestKey && has) return { ...cur, status: 'refreshing' }
        return cached
          ? mk(requestKey, cached, 'refreshing')
          : mk(requestKey, EMPTY_TIMELINE_ENTRY, 'loading')
      })
      const e = await loadEntry(options?.force)
      return e
        ? {
            ok: !e.movementsError && !e.notificationsError && !e.openActionsError,
            movementsError: e.movementsError,
            notificationsError: e.notificationsError,
            openActionsError: e.openActionsError
          }
        : IDLE
    },
    [loadEntry, requestKey, url]
  )

  const applyActivityPatch = useCallback(
    (activity: Activity | ActivityListItem) => {
      reqIdRef.current += 1
      if (requestKey) patchRepaymentTimelineActivity(requestKey, activity)
      setState((cur) =>
        cur.key !== requestKey
          ? cur
          : {
              ...cur,
              notifications: replaceActivityById(cur.notifications, activity),
              openActionEvents: replaceActivityById(cur.openActionEvents, activity),
              status: 'ready'
            }
      )
    },
    [requestKey]
  )

  useEffect(() => {
    void loadEntry(false)
    return () => {
      reqIdRef.current += 1
    }
  }, [loadEntry])

  const isCurrent = state.key === requestKey
  const cached = !isCurrent && requestKey ? getRepaymentTimelineCache(requestKey) : null
  const cur = isCurrent ? state : (cached ?? EMPTY_TIMELINE_ENTRY)
  const agentBusy = Boolean(cur.agentBusy)
  const prevBusyRef = useRef(false)
  useEffect(() => {
    if (prevBusyRef.current && !agentBusy) notifyAgentSettled()
    prevBusyRef.current = agentBusy
  }, [agentBusy])

  useEffect(() => {
    if (!agentBusy || !requestKey || !url) return
    let cancelled = false
    const captured = requestKey
    const deadline = Date.now() + 90_000
    const interval = setInterval(() => {
      if (cancelled || Date.now() >= deadline) {
        clearInterval(interval)
        if (!cancelled)
          setState((c) => (c.key === captured && c.agentBusy ? { ...c, agentBusy: false } : c))
        return
      }
      void loadEntry(true)
    }, 2_000)
    return () => {
      cancelled = true
      clearInterval(interval)
    }
  }, [agentBusy, loadEntry, requestKey, url])

  const initialLoading = requestKey != null && !cached && (!isCurrent || state.status === 'loading')
  const refreshing = isCurrent && state.status === 'refreshing'
  const episode =
    currentBalance == null ? null : resolveTenantDebtEpisode(cur.movements, currentBalance)
  const entries = buildRepaymentTimeline(cur.movements, cur.notifications, {
    currentBalance,
    ...(currentBalance == null ? {} : { episode })
  })

  return {
    ...cur,
    entries,
    episode,
    agentBusy,
    loading: initialLoading || refreshing,
    initialLoading,
    refreshing,
    loadingMovements: initialLoading,
    refresh,
    applyActivityPatch
  }
}
