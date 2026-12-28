import type { Activity, ActivityModule } from '@pierre/shared/activities'
import { useCallback, useEffect, useRef, useState } from 'react'

import { serverApi } from '@/shared/api'

type State = {
  key: string | null
  rows: Activity[]
  agentBusy: boolean
  status: 'idle' | 'loading' | 'refreshing' | 'ready'
}
const EMPTY: State = { key: null, rows: [], agentBusy: false, status: 'idle' }

export function useNotificationTimeline(
  url: string | undefined,
  type: ActivityModule | undefined,
  ref: string | undefined,
  enabled = true,
  onAgentSettled?: () => void
) {
  const key = enabled && url && type && ref ? JSON.stringify([url, type, ref]) : null
  const [state, setState] = useState<State>(EMPTY)
  const m = useRef({
    reqId: 0,
    fetchedKey: null as string | null,
    prevBusy: false,
    onSettled: onAgentSettled
  })
  useEffect(() => {
    m.current.onSettled = onAgentSettled
  })

  const fetchOnce = useCallback(
    async (ignoreEmpty = false) => {
      const id = ++m.current.reqId
      if (!key || !url || !type || !ref || !serverApi.getActivities) return setState(EMPTY)
      try {
        const res = await serverApi.getActivities({
          url,
          module: type,
          targetRef: ref
        })
        if (id !== m.current.reqId || (ignoreEmpty && !res)) return
        setState((s) => ({
          key,
          rows: res?.data ?? (s.key === key ? s.rows : []),
          agentBusy: Boolean(res?.agentBusy),
          status: 'ready'
        }))
      } finally {
        if (id === m.current.reqId)
          setState((s) => (s.key === key && s.status !== 'ready' ? { ...s, status: 'ready' } : s))
      }
    },
    [key, ref, type, url]
  )

  const refresh = useCallback(async () => {
    if (!key || !serverApi.getActivities) {
      ++m.current.reqId
      return setState(EMPTY)
    }
    setState((s) =>
      s.key === key && s.status === 'ready'
        ? { ...s, status: 'refreshing' }
        : { key, rows: [], agentBusy: false, status: 'loading' }
    )
    await fetchOnce()
  }, [fetchOnce, key])

  const isCurrent = state.key === key
  const agentBusy = isCurrent ? state.agentBusy : false
  useEffect(() => {
    if (m.current.prevBusy && !agentBusy) m.current.onSettled?.()
    m.current.prevBusy = agentBusy
  }, [agentBusy])

  useEffect(() => {
    const meta = m.current
    if (!key || !serverApi.getActivities) {
      meta.fetchedKey = null
      return
    }
    let cancelled = false
    if (meta.fetchedKey !== key) {
      meta.fetchedKey = key
      void fetchOnce()
    }
    if (!agentBusy) return
    const deadline = Date.now() + 90_000
    const interval = setInterval(() => {
      if (cancelled || Date.now() >= deadline) {
        clearInterval(interval)
        if (!cancelled)
          setState((s) => (s.key === key && s.agentBusy ? { ...s, agentBusy: false } : s))
        return
      }
      void fetchOnce(true)
    }, 2_000)
    return () => {
      cancelled = true
      clearInterval(interval)
    }
  }, [agentBusy, fetchOnce, key])

  const initialLoading = key != null && (!isCurrent || state.status === 'loading')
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
