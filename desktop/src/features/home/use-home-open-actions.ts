import { useCallback, useEffect, useRef, useState } from 'react'

import { pageIsFull } from '@/features/activity/hooks/activity-page'
import { serverApi } from '@/shared/api'
import { type ActionActivity, parseActionActivity } from '@/shared/lib/activities/action-activity'
import { createRequestSequencer } from '@/shared/lib/request-sequencer'
import type { ActivityListItem, GetActivitiesParams } from '@/shared/types/activities'

const HOME_ACTIONS_VISIBLE_POLL_MS = 30_000
const HOME_ACTIONS_HIDDEN_POLL_MS = 120_000

function toOpenActions(rows: ActivityListItem[] | undefined): ActionActivity[] {
  return (rows ?? []).flatMap((row) => {
    const parsed = parseActionActivity(row)
    return parsed?.state === 'open' ? [parsed] : []
  })
}

function appendUniqueActions(
  previous: ActionActivity[],
  incoming: ActionActivity[]
): ActionActivity[] {
  if (incoming.length === 0) return previous
  const seen = new Set(previous.map((action) => action.row.id))
  const extra = incoming.filter((action) => !seen.has(action.row.id))
  return extra.length === 0 ? previous : [...previous, ...extra]
}

function windowLimit(pageSize: number, loaded: number): number {
  return Math.max(pageSize, loaded)
}

type Lane = 'mine' | 'delegated'

export function useHomeOpenActions({
  url,
  enabled,
  mineLimit,
  delegatedLimit
}: {
  url: string | undefined
  enabled: boolean
  mineLimit: number
  delegatedLimit: number
}): {
  mine: ActionActivity[]
  delegated: ActionActivity[]
  refresh: () => Promise<void>
  loadMoreMine: () => Promise<void>
  loadMoreDelegated: () => Promise<void>
  hasMoreMine: boolean
  hasMoreDelegated: boolean
} {
  const [mine, setMine] = useState<ActionActivity[]>([])
  const [delegated, setDelegated] = useState<ActionActivity[]>([])
  const [hasMoreMine, setHasMoreMine] = useState(false)
  const [hasMoreDelegated, setHasMoreDelegated] = useState(false)
  const mineRef = useRef(mine)
  const delegatedRef = useRef(delegated)
  const hasMoreMineRef = useRef(hasMoreMine)
  const hasMoreDelegatedRef = useRef(hasMoreDelegated)
  const loadingMineRef = useRef(false)
  const loadingDelegatedRef = useRef(false)
  const sequencerRef = useRef(createRequestSequencer())
  useEffect(() => {
    mineRef.current = mine
    delegatedRef.current = delegated
    hasMoreMineRef.current = hasMoreMine
    hasMoreDelegatedRef.current = hasMoreDelegated
  })

  const fetchLane = useCallback(
    async (lane: Lane, limit: number, offset: number) => {
      if (!url || !serverApi.getActivities) return null
      const params: GetActivitiesParams =
        lane === 'mine'
          ? {
              url,
              currentThreads: true,
              state: 'open',
              assignee: 'me',
              order: 'due_asc',
              limit,
              offset
            }
          : {
              url,
              currentThreads: true,
              state: 'open',
              createdBy: 'me',
              assignee: 'other',
              order: 'due_asc',
              limit,
              offset
            }
      return serverApi.getActivities(params)
    },
    [url]
  )

  const refresh = useCallback(
    async (mode: 'first' | 'window' = 'window') => {
      if (!enabled || !url || !serverApi.getActivities) return
      const token = sequencerRef.current.begin()
      const minePage = mode === 'first' ? mineLimit : windowLimit(mineLimit, mineRef.current.length)
      const delegatedPage =
        mode === 'first' ? delegatedLimit : windowLimit(delegatedLimit, delegatedRef.current.length)
      const [mineRes, delegatedRes] = await Promise.all([
        fetchLane('mine', minePage, 0),
        fetchLane('delegated', delegatedPage, 0)
      ])
      if (!sequencerRef.current.isCurrent(token)) return
      setMine(toOpenActions(mineRes?.data))
      setDelegated(toOpenActions(delegatedRes?.data))
      setHasMoreMine(pageIsFull(mineRes?.data.length ?? 0, minePage))
      setHasMoreDelegated(pageIsFull(delegatedRes?.data.length ?? 0, delegatedPage))
    },
    [delegatedLimit, enabled, fetchLane, mineLimit, url]
  )

  const loadMoreLane = useCallback(
    async (lane: Lane) => {
      const isMine = lane === 'mine'
      const loadingRef = isMine ? loadingMineRef : loadingDelegatedRef
      const hasMore = isMine ? hasMoreMineRef.current : hasMoreDelegatedRef.current
      const loaded = isMine ? mineRef.current : delegatedRef.current
      const limit = isMine ? mineLimit : delegatedLimit
      if (!enabled || !url || !serverApi.getActivities || !hasMore || loadingRef.current) return
      loadingRef.current = true
      const token = sequencerRef.current.begin()
      try {
        const response = await fetchLane(lane, limit, loaded.length)
        if (!response || !sequencerRef.current.isCurrent(token)) return
        const incoming = toOpenActions(response.data)
        if (isMine) {
          setMine((previous) => appendUniqueActions(previous, incoming))
          setHasMoreMine(pageIsFull(response.data.length, limit))
        } else {
          setDelegated((previous) => appendUniqueActions(previous, incoming))
          setHasMoreDelegated(pageIsFull(response.data.length, limit))
        }
      } finally {
        loadingRef.current = false
      }
    },
    [delegatedLimit, enabled, fetchLane, mineLimit, url]
  )

  const loadMoreMine = useCallback(() => loadMoreLane('mine'), [loadMoreLane])
  const loadMoreDelegated = useCallback(() => loadMoreLane('delegated'), [loadMoreLane])
  const refreshWindow = useCallback(() => refresh('window'), [refresh])

  useEffect(() => {
    if (!enabled) return
    let disposed = false
    let timer: number | undefined

    const schedule = () => {
      if (disposed) return
      const delay = document.hidden ? HOME_ACTIONS_HIDDEN_POLL_MS : HOME_ACTIONS_VISIBLE_POLL_MS
      timer = window.setTimeout(() => {
        void refresh('window').finally(schedule)
      }, delay)
    }

    const wake = () => {
      if (timer !== undefined) window.clearTimeout(timer)
      void refresh('window').finally(schedule)
    }

    const visibilityChanged = () => {
      if (!document.hidden) {
        wake()
        return
      }
      if (timer !== undefined) window.clearTimeout(timer)
      schedule()
    }

    // Remote open-action lists — this effect is the sync boundary.
    // oxlint-disable-next-line react/set-state-in-effect
    void refresh('first').finally(schedule)
    document.addEventListener('visibilitychange', visibilityChanged)
    window.addEventListener('focus', wake)
    return () => {
      disposed = true
      if (timer !== undefined) window.clearTimeout(timer)
      document.removeEventListener('visibilitychange', visibilityChanged)
      window.removeEventListener('focus', wake)
    }
  }, [enabled, refresh])

  return {
    mine,
    delegated,
    refresh: refreshWindow,
    loadMoreMine,
    loadMoreDelegated,
    hasMoreMine,
    hasMoreDelegated
  }
}
