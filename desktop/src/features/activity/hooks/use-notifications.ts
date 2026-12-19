import { useCallback, useEffect, useMemo, useRef, useState } from 'react'

import { activityActorHandle } from '@/features/activity/lib/activity-boost'
import type { ActivityBoostEmoji } from '@/features/activity/lib/activity-boosts'
import { activityRowKey } from '@/features/activity/lib/feed-entry'
import { serverApi } from '@/shared/api'
import { toast } from '@/shared/components/ui/toast'
import { warnRenderer } from '@/shared/lib/renderer-log'
import type {
  ActivityListItem,
  ActivityModule,
  CreateActivityBody
} from '@/shared/types/activities'
import { mentionOf } from '@/shared/types/activities'

import {
  ACTIVITY_PAGE_SIZE,
  appendUniqueActivityRows,
  pageIsFull,
  refreshWindowLimit
} from './activity-page'

export function useNotifications(
  url: string | undefined,
  userLogin: string,
  enabled = true,
  unreadOnly = false
) {
  const [rows, setRows] = useState<ActivityListItem[]>([])
  const [loading, setLoading] = useState(false)
  const [hasMore, setHasMore] = useState(false)
  const rowsRef = useRef(rows)
  const hasMoreRef = useRef(hasMore)
  useEffect(() => {
    rowsRef.current = rows
    hasMoreRef.current = hasMore
  })
  const requestGeneration = useRef(0)
  const loadingMoreRef = useRef(false)
  const unreadOnlyRef = useRef(unreadOnly)

  const refresh = useCallback(async () => {
    if (!enabled || !url || !serverApi.getActivities) {
      setRows([])
      setHasMore(false)
      return
    }
    const filterChanged = unreadOnlyRef.current !== unreadOnly
    unreadOnlyRef.current = unreadOnly
    if (filterChanged) {
      rowsRef.current = []
      setRows([])
      setHasMore(false)
    }
    const generation = ++requestGeneration.current
    const initial = rowsRef.current.length === 0
    const limit = refreshWindowLimit(rowsRef.current.length)
    if (initial) setLoading(true)
    try {
      const res = await serverApi.getActivities({
        url,
        inbox: true,
        unreadOnly,
        limit,
        offset: 0
      })
      if (!res || generation !== requestGeneration.current) return
      setRows(res.data)
      setHasMore(pageIsFull(res.data.length, limit))
    } catch (error) {
      if (generation !== requestGeneration.current) return
      warnRenderer('useNotifications.refresh', error)
    } finally {
      if (initial && generation === requestGeneration.current) setLoading(false)
    }
  }, [enabled, unreadOnly, url])

  const loadMore = useCallback(async () => {
    if (
      !enabled ||
      !url ||
      !serverApi.getActivities ||
      !hasMoreRef.current ||
      loadingMoreRef.current
    ) {
      return
    }
    const generation = requestGeneration.current
    const offset = rowsRef.current.length
    loadingMoreRef.current = true
    try {
      const res = await serverApi.getActivities({
        url,
        inbox: true,
        unreadOnly,
        limit: ACTIVITY_PAGE_SIZE,
        offset
      })
      if (!res || generation !== requestGeneration.current) return
      setRows((prev) => appendUniqueActivityRows(prev, res.data))
      setHasMore(pageIsFull(res.data.length, ACTIVITY_PAGE_SIZE))
    } finally {
      loadingMoreRef.current = false
    }
  }, [enabled, unreadOnly, url])

  const replaceRows = useCallback((nextRows: ActivityListItem[], limit: number) => {
    rowsRef.current = nextRows
    setRows(nextRows)
    setHasMore(pageIsFull(nextRows.length, limit))
  }, [])

  const createActivity = useCallback(
    async (body: CreateActivityBody) => {
      if (!url || !serverApi.createActivity) return null
      const res = await serverApi.createActivity({ url, ...body })
      if (!res) {
        toast.add({ title: 'Activité non enregistrée', type: 'error' })
        return null
      }
      await refresh()
      return res
    },
    [refresh, url]
  )

  const actorHandle = activityActorHandle(userLogin)

  const patchReadState = useCallback(
    async (row: ActivityListItem, read: boolean, options?: { refresh?: boolean }) => {
      if (!url || !serverApi.patchActivity) return null
      if (row.boost) {
        const res = await serverApi.patchActivity({
          url,
          id: row.id,
          patch: { operation: 'setBoostRead', reactor: row.boost.reactor, read }
        })
        if (res && options?.refresh !== false) await refresh()
        return res
      }
      if (!mentionOf(row.mentions, actorHandle)) return null
      const res = await serverApi.patchActivity({
        url,
        id: row.id,
        patch: { operation: 'setMentionRead', read }
      })
      if (res && options?.refresh !== false) await refresh()
      return res
    },
    [actorHandle, refresh, url]
  )

  const markRead = useCallback(
    async (id: number | string) => {
      const row = rows.find((entry) => activityRowKey(entry) === id || entry.id === id)
      if (!row) return null
      return patchReadState(row, true)
    },
    [patchReadState, rows]
  )

  const markUnread = useCallback(
    async (id: number | string) => {
      const row = rows.find((entry) => activityRowKey(entry) === id || entry.id === id)
      if (!row) return null
      return patchReadState(row, false)
    },
    [patchReadState, rows]
  )

  const markAllRead = useCallback(async () => {
    const unread = rows.filter((row) => row.read === false)
    await Promise.all(unread.map((row) => patchReadState(row, true, { refresh: false })))
    await refresh()
  }, [patchReadState, refresh, rows])

  const toggleBoost = useCallback(
    async (id: number, emoji: ActivityBoostEmoji) => {
      if (!url || !serverApi.patchActivity) return null
      const row = rows.find((entry) => entry.id === id)
      const current = row?.reaction ?? null
      const nextEmoji = current === emoji ? null : emoji
      const res = await serverApi.patchActivity({
        url,
        id,
        patch: { operation: 'setBoost', emoji: nextEmoji }
      })
      if (res) await refresh()
      return res
    },
    [refresh, rows, url]
  )

  const getBoost = useCallback(
    (id: number): ActivityBoostEmoji | undefined => {
      const row = rows.find((entry) => entry.id === id)
      if (!row) return undefined
      const emoji = row.reaction ?? undefined
      return emoji as ActivityBoostEmoji | undefined
    },
    [rows]
  )

  const hasUnreadFor = useCallback(
    (module: ActivityModule, targetRef: string) =>
      rows.some(
        (row) => row.module === module && row.targetRef === targetRef && row.read === false
      ),
    [rows]
  )

  const markAllReadForRef = useCallback(
    async (module: ActivityModule, targetRef: string) => {
      const unread = rows.filter(
        (row) => row.module === module && row.targetRef === targetRef && row.read === false
      )
      await Promise.all(unread.map((row) => patchReadState(row, true, { refresh: false })))
      await refresh()
    },
    [patchReadState, refresh, rows]
  )

  const unreadCount = useMemo(() => rows.filter((row) => row.read === false).length, [rows])

  return useMemo(
    () => ({
      rows,
      replaceRows,
      loading,
      unreadCount,
      hasMore,
      refresh,
      loadMore,
      createActivity,
      markRead,
      markUnread,
      markAllRead,
      toggleBoost,
      getBoost,
      hasUnreadFor,
      markAllReadForRef
    }),
    [
      rows,
      replaceRows,
      loading,
      unreadCount,
      hasMore,
      refresh,
      loadMore,
      createActivity,
      markRead,
      markUnread,
      markAllRead,
      toggleBoost,
      getBoost,
      hasUnreadFor,
      markAllReadForRef
    ]
  )
}

export type NotificationsApi = ReturnType<typeof useNotifications>
