import { useCallback, useEffect, useMemo, useRef, useState } from 'react'

import type { Activity, ActivityListItem } from '@/shared/types/activities'
import type { LedgerMovementRow } from '@/shared/types/ledger'

import { buildRepaymentTimeline, type RepaymentTimelineItem } from '../lib/build-repayment-timeline'
import {
  resolveTenantDebtEpisode,
  type TenantBalancePoint
} from '../lib/build-tenant-balance-series'
import {
  getRepaymentTimelineCache,
  patchRepaymentTimelineActivity,
  prefetchRepaymentTimeline,
  repaymentTimelineCacheKey,
  replaceActivityById
} from '../lib/repayment-timeline-cache'

const AGENT_POLL_INTERVAL_MS = 2_000
const AGENT_POLL_MAX_MS = 90_000

/** Stable identities, so the timeline memo does not recompute on every render. */
const NO_MOVEMENTS: LedgerMovementRow[] = []
const NO_NOTIFICATIONS: ActivityListItem[] = []

export type TimelineRefreshResult = {
  ok: boolean
  movementsError: boolean
  notificationsError: boolean
  openActionsError: boolean
}

const IDLE_REFRESH: TimelineRefreshResult = {
  ok: true,
  movementsError: false,
  notificationsError: false,
  openActionsError: false
}

type TimelineState = {
  key: string | null
  movements: LedgerMovementRow[]
  notifications: ActivityListItem[]
  openActionEvents: ActivityListItem[]
  movementsError: boolean
  notificationsError: boolean
  openActionsError: boolean
  agentBusy: boolean
  status: 'idle' | 'loading' | 'refreshing' | 'ready'
}

function hasDisplayedData(current: TimelineState): boolean {
  return (
    current.status === 'ready' ||
    current.status === 'refreshing' ||
    current.notifications.length > 0 ||
    current.movements.length > 0 ||
    current.openActionEvents.length > 0
  )
}

function readInitialState(requestKey: string | null): TimelineState {
  if (!requestKey) {
    return {
      key: null,
      movements: [],
      notifications: [],
      openActionEvents: [],
      movementsError: false,
      notificationsError: false,
      openActionsError: false,
      agentBusy: false,
      status: 'idle'
    }
  }

  const cached = getRepaymentTimelineCache(requestKey)
  if (!cached) {
    return {
      key: requestKey,
      movements: [],
      notifications: [],
      openActionEvents: [],
      movementsError: false,
      notificationsError: false,
      openActionsError: false,
      agentBusy: false,
      status: 'loading'
    }
  }

  return {
    key: requestKey,
    movements: cached.movements,
    notifications: cached.notifications,
    openActionEvents: cached.openActionEvents,
    movementsError: cached.movementsError,
    notificationsError: cached.notificationsError,
    openActionsError: cached.openActionsError,
    agentBusy: cached.agentBusy ?? false,
    status: 'ready'
  }
}

export function useRepaymentTenantTimeline(
  url: string | undefined,
  id_client: string | undefined,
  id_bail: string | undefined,
  enabled = true,
  currentBalance?: number,
  onAgentSettled?: () => void
) {
  const requestKey = useMemo(
    () => (enabled && url ? repaymentTimelineCacheKey(url, id_client, id_bail) : null),
    [enabled, id_client, id_bail, url]
  )
  const [state, setState] = useState<TimelineState>(() => readInitialState(requestKey))
  const requestIdRef = useRef(0)
  const requestKeyRef = useRef(requestKey)
  const onAgentSettledRef = useRef(onAgentSettled)
  useEffect(() => {
    requestKeyRef.current = requestKey
    onAgentSettledRef.current = onAgentSettled
  })

  const refresh = useCallback(
    async (options?: { force?: boolean }): Promise<TimelineRefreshResult> => {
      const requestId = ++requestIdRef.current

      if (!requestKey || !url) {
        return IDLE_REFRESH
      }

      const cached = getRepaymentTimelineCache(requestKey)
      setState((current) => {
        if (current.key === requestKey && hasDisplayedData(current)) {
          return { ...current, status: 'refreshing' }
        }
        if (cached) {
          return {
            key: requestKey,
            movements: cached.movements,
            notifications: cached.notifications,
            openActionEvents: cached.openActionEvents,
            movementsError: cached.movementsError,
            notificationsError: cached.notificationsError,
            openActionsError: cached.openActionsError,
            agentBusy: cached.agentBusy ?? false,
            status: 'refreshing'
          }
        }
        return {
          key: requestKey,
          movements: [],
          notifications: [],
          openActionEvents: [],
          movementsError: false,
          notificationsError: false,
          openActionsError: false,
          agentBusy: false,
          status: 'loading'
        }
      })

      const entry = await prefetchRepaymentTimeline({
        url,
        id_client,
        id_bail,
        force: options?.force
      })
      if (requestId !== requestIdRef.current || requestKey !== requestKeyRef.current) {
        return IDLE_REFRESH
      }

      setState({
        key: requestKey,
        movements: entry.movements,
        notifications: entry.notifications,
        openActionEvents: entry.openActionEvents,
        movementsError: entry.movementsError,
        notificationsError: entry.notificationsError,
        openActionsError: entry.openActionsError,
        agentBusy: entry.agentBusy ?? false,
        status: 'ready'
      })
      return {
        ok: !entry.movementsError && !entry.notificationsError && !entry.openActionsError,
        movementsError: entry.movementsError,
        notificationsError: entry.notificationsError,
        openActionsError: entry.openActionsError
      }
    },
    [id_client, id_bail, requestKey, url]
  )

  const applyActivityPatch = useCallback(
    (activity: Activity | ActivityListItem) => {
      requestIdRef.current += 1
      if (requestKey) patchRepaymentTimelineActivity(requestKey, activity)
      setState((current) => {
        if (current.key !== requestKey) return current
        return {
          ...current,
          notifications: replaceActivityById(current.notifications, activity),
          openActionEvents: replaceActivityById(current.openActionEvents, activity),
          status: 'ready'
        }
      })
    },
    [requestKey]
  )

  useEffect(() => {
    if (!requestKey || !url) return
    const requestId = ++requestIdRef.current
    const capturedKey = requestKey
    void prefetchRepaymentTimeline({
      url,
      id_client,
      id_bail
    }).then((entry) => {
      if (requestId !== requestIdRef.current || capturedKey !== requestKeyRef.current) return
      setState({
        key: capturedKey,
        movements: entry.movements,
        notifications: entry.notifications,
        openActionEvents: entry.openActionEvents,
        movementsError: entry.movementsError,
        notificationsError: entry.notificationsError,
        openActionsError: entry.openActionsError,
        agentBusy: entry.agentBusy ?? false,
        status: 'ready'
      })
    })
  }, [id_client, id_bail, requestKey, url])

  const isCurrent = state.key === requestKey
  const cached = !isCurrent && requestKey ? getRepaymentTimelineCache(requestKey) : null
  const agentBusy = isCurrent ? state.agentBusy : (cached?.agentBusy ?? false)
  const prevBusyRef = useRef(false)
  useEffect(() => {
    if (prevBusyRef.current && !agentBusy) {
      onAgentSettledRef.current?.()
    }
    prevBusyRef.current = agentBusy
  }, [agentBusy])

  useEffect(() => {
    if (!agentBusy || !requestKey || !url) return
    let cancelled = false
    const capturedKey = requestKey
    const deadline = Date.now() + AGENT_POLL_MAX_MS
    const interval = setInterval(() => {
      if (cancelled || Date.now() >= deadline) {
        clearInterval(interval)
        if (!cancelled) {
          setState((current) =>
            current.key === capturedKey && current.agentBusy
              ? { ...current, agentBusy: false }
              : current
          )
        }
        return
      }
      const requestId = ++requestIdRef.current
      void prefetchRepaymentTimeline({
        url,
        id_client,
        id_bail,
        force: true
      }).then((entry) => {
        if (
          cancelled ||
          requestId !== requestIdRef.current ||
          capturedKey !== requestKeyRef.current
        ) {
          return
        }
        setState({
          key: capturedKey,
          movements: entry.movements,
          notifications: entry.notifications,
          openActionEvents: entry.openActionEvents,
          movementsError: entry.movementsError,
          notificationsError: entry.notificationsError,
          openActionsError: entry.openActionsError,
          agentBusy: entry.agentBusy ?? false,
          status: 'ready'
        })
      })
    }, AGENT_POLL_INTERVAL_MS)
    return () => {
      cancelled = true
      clearInterval(interval)
    }
  }, [agentBusy, id_bail, id_client, requestKey, url])

  const initialLoading = requestKey != null && !cached && (!isCurrent || state.status === 'loading')
  const refreshing = isCurrent && state.status === 'refreshing'
  const movements = isCurrent ? state.movements : (cached?.movements ?? NO_MOVEMENTS)
  const notifications = isCurrent
    ? state.notifications
    : (cached?.notifications ?? NO_NOTIFICATIONS)
  const openActionEvents = isCurrent
    ? state.openActionEvents
    : (cached?.openActionEvents ?? NO_NOTIFICATIONS)
  const episode = useMemo(
    (): TenantBalancePoint[] | null =>
      currentBalance == null ? null : resolveTenantDebtEpisode(movements, currentBalance),
    [currentBalance, movements]
  )
  const entries = useMemo(
    () =>
      buildRepaymentTimeline(movements, notifications, {
        currentBalance,
        ...(currentBalance == null ? {} : { episode })
      }),
    [currentBalance, episode, movements, notifications]
  )

  return {
    entries,
    notifications,
    openActionEvents,
    movements,
    episode,
    agentBusy,
    loading: initialLoading || refreshing,
    initialLoading,
    refreshing,
    loadingMovements: initialLoading,
    movementsError: isCurrent ? state.movementsError : (cached?.movementsError ?? false),
    notificationsError: isCurrent
      ? state.notificationsError
      : (cached?.notificationsError ?? false),
    openActionsError: isCurrent ? state.openActionsError : (cached?.openActionsError ?? false),
    refresh,
    applyActivityPatch
  } satisfies {
    entries: RepaymentTimelineItem[]
    notifications: ActivityListItem[]
    openActionEvents: ActivityListItem[]
    movements: LedgerMovementRow[]
    episode: TenantBalancePoint[] | null
    agentBusy: boolean
    loading: boolean
    initialLoading: boolean
    refreshing: boolean
    loadingMovements: boolean
    movementsError: boolean
    notificationsError: boolean
    openActionsError: boolean
    refresh: (options?: { force?: boolean }) => Promise<TimelineRefreshResult>
    applyActivityPatch: (activity: Activity | ActivityListItem) => void
  }
}
