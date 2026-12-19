import { useCallback, useEffect, useMemo, useRef, useState } from 'react'

import { serverApi } from '@/shared/api'
import type { Activity, ActivityModule } from '@/shared/types/activities'

const AGENT_POLL_INTERVAL_MS = 2_000
const AGENT_POLL_MAX_MS = 90_000

type TimelineState = {
  key: string | null
  rows: Activity[]
  agentBusy: boolean
  status: 'idle' | 'loading' | 'refreshing' | 'ready'
}

export function useNotificationTimeline(
  url: string | undefined,
  type: ActivityModule | undefined,
  ref: string | undefined,
  enabled = true,
  onAgentSettled?: () => void
) {
  const requestKey = useMemo(
    () => (enabled && url && type && ref ? JSON.stringify([url, type, ref]) : null),
    [enabled, ref, type, url]
  )
  const [state, setState] = useState<TimelineState>({
    key: null,
    rows: [],
    agentBusy: false,
    status: 'idle'
  })
  const requestIdRef = useRef(0)
  const onAgentSettledRef = useRef(onAgentSettled)
  useEffect(() => {
    onAgentSettledRef.current = onAgentSettled
  })

  const refresh = useCallback(async () => {
    const requestId = ++requestIdRef.current

    if (!requestKey || !url || !type || !ref || !serverApi.getActivities) {
      setState({ key: null, rows: [], agentBusy: false, status: 'idle' })
      return
    }

    setState((current) =>
      current.key === requestKey && current.status === 'ready'
        ? { ...current, status: 'refreshing' }
        : { key: requestKey, rows: [], agentBusy: false, status: 'loading' }
    )

    try {
      const res = await serverApi.getActivities({ url, module: type, targetRef: ref })
      if (requestId !== requestIdRef.current) return
      setState((current) => ({
        key: requestKey,
        rows: res?.data ?? (current.key === requestKey ? current.rows : []),
        agentBusy: Boolean(res?.agentBusy),
        status: 'ready'
      }))
    } finally {
      if (requestId === requestIdRef.current) {
        setState((current) =>
          current.key === requestKey && current.status !== 'ready'
            ? { ...current, status: 'ready' }
            : current
        )
      }
    }
  }, [ref, requestKey, type, url])

  useEffect(() => {
    if (!requestKey || !url || !type || !ref || !serverApi.getActivities) return
    const requestId = ++requestIdRef.current
    const capturedKey = requestKey
    void serverApi.getActivities({ url, module: type, targetRef: ref }).then((res) => {
      if (requestId !== requestIdRef.current) return
      setState({
        key: capturedKey,
        rows: res?.data ?? [],
        agentBusy: Boolean(res?.agentBusy),
        status: 'ready'
      })
    })
  }, [ref, requestKey, type, url])

  const isCurrent = state.key === requestKey
  const agentBusy = isCurrent ? state.agentBusy : false
  const prevBusyRef = useRef(false)
  useEffect(() => {
    if (prevBusyRef.current && !agentBusy) {
      onAgentSettledRef.current?.()
    }
    prevBusyRef.current = agentBusy
  }, [agentBusy])

  useEffect(() => {
    if (!agentBusy || !requestKey || !url || !type || !ref || !serverApi.getActivities) return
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
      void serverApi.getActivities({ url, module: type, targetRef: ref }).then((res) => {
        if (cancelled || requestId !== requestIdRef.current || !res) return
        setState((current) =>
          current.key === capturedKey
            ? {
                ...current,
                rows: res.data,
                agentBusy: Boolean(res.agentBusy),
                status: 'ready'
              }
            : current
        )
      })
    }, AGENT_POLL_INTERVAL_MS)
    return () => {
      cancelled = true
      clearInterval(interval)
    }
  }, [agentBusy, ref, requestKey, type, url])

  const initialLoading = requestKey != null && (!isCurrent || state.status === 'loading')
  const refreshing = isCurrent && state.status === 'refreshing'

  return {
    rows: isCurrent ? state.rows : [],
    agentBusy,
    loading: initialLoading || refreshing,
    initialLoading,
    refreshing,
    refresh
  }
}
