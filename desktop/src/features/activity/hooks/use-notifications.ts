import {
  type ActivityListItem,
  type ActivityModule,
  type CreateActivityBody,
  mentionOf
} from '@pierre/shared/activities'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'

import { activityActorHandle } from '@/features/activity/lib/activity-boost'
import type { ActivityBoostEmoji } from '@/features/activity/lib/activity-boosts'
import { activityRowKey } from '@/features/activity/lib/feed-entry'
import { serverApi } from '@/shared/api'
import { toast } from '@/shared/components/ui/toast'
import { warnRenderer } from '@/shared/lib/renderer-log'

import * as pg from './activity-page'

export function useNotifications(
  url: string | undefined,
  userLogin: string,
  enabled = true,
  unreadOnly = false
) {
  const [rows, setRows] = useState<ActivityListItem[]>([])
  const [loading, setLoading] = useState(false)
  const [hasMore, setHasMore] = useState(false)
  const m = useRef({ rows, hasMore, gen: 0, loadingMore: false, unreadOnly })
  useEffect(() => {
    m.current.rows = rows
    m.current.hasMore = hasMore
  })

  const replaceRows = useCallback((next: ActivityListItem[], limit: number) => {
    m.current.rows = next
    setRows(next)
    setHasMore(pg.pageIsFull(next.length, limit))
  }, [])

  return useMemo(() => {
    const actor = activityActorHandle(userLogin)
    async function refresh() {
      if (!enabled || !url || !serverApi.getActivities)
        return replaceRows([], pg.ACTIVITY_PAGE_SIZE)
      if (m.current.unreadOnly !== unreadOnly) {
        m.current.unreadOnly = unreadOnly
        replaceRows([], pg.ACTIVITY_PAGE_SIZE)
      }
      const gen = ++m.current.gen
      const initial = m.current.rows.length === 0
      const limit = pg.refreshWindowLimit(m.current.rows.length)
      if (initial) setLoading(true)
      try {
        const res = await serverApi.getActivities({
          url,
          inbox: true,
          unreadOnly,
          limit,
          offset: 0
        })
        if (res && gen === m.current.gen) replaceRows(res.data, limit)
      } catch (err) {
        if (gen === m.current.gen) warnRenderer('useNotifications.refresh', err)
      } finally {
        if (initial && gen === m.current.gen) setLoading(false)
      }
    }

    async function loadMore() {
      if (
        !enabled ||
        !url ||
        !serverApi.getActivities ||
        !m.current.hasMore ||
        m.current.loadingMore
      )
        return
      const gen = m.current.gen
      m.current.loadingMore = true
      try {
        const res = await serverApi.getActivities({
          url,
          inbox: true,
          unreadOnly,
          limit: pg.ACTIVITY_PAGE_SIZE,
          offset: m.current.rows.length
        })
        if (!res || gen !== m.current.gen) return
        setRows((prev) => pg.appendUniqueActivityRows(prev, res.data))
        setHasMore(pg.pageIsFull(res.data.length, pg.ACTIVITY_PAGE_SIZE))
      } finally {
        m.current.loadingMore = false
      }
    }

    async function patchRead(row: ActivityListItem, read: boolean, shouldRefresh = true) {
      if (!url || !serverApi.patchActivity) return null
      const patch = row.boost
        ? ({
            operation: 'setBoostRead',
            reactor: row.boost.reactor,
            read
          } as const)
        : mentionOf(row.mentions, actor)
          ? ({ operation: 'setMentionRead', read } as const)
          : null
      if (!patch) return null
      const res = await serverApi.patchActivity({ url, id: row.id, patch })
      if (res && shouldRefresh) await refresh()
      return res
    }

    function setRead(id: number | string, read: boolean) {
      const row = rows.find((e) => activityRowKey(e) === id || e.id === id)
      return row ? patchRead(row, read) : Promise.resolve(null)
    }

    async function markMany(targets: ActivityListItem[]) {
      await Promise.all(targets.map((r) => patchRead(r, true, false)))
      await refresh()
    }

    return {
      rows,
      replaceRows,
      loading,
      unreadCount: rows.filter((r) => !r.read).length,
      hasMore,
      refresh,
      loadMore,
      createActivity: async (body: CreateActivityBody) => {
        if (!url || !serverApi.createActivity) return null
        const res = await serverApi.createActivity({ url, ...body })
        if (!res) {
          toast.add({ title: 'Activité non enregistrée', type: 'error' })
          return null
        }
        await refresh()
        return res
      },
      setRead,
      markRead: (id: number | string) => setRead(id, true),
      markUnread: (id: number | string) => setRead(id, false),
      markAllRead: () => markMany(rows.filter((r) => !r.read)),
      toggleBoost: async (id: number, emoji: ActivityBoostEmoji) => {
        if (!url || !serverApi.patchActivity) return null
        const cur = rows.find((e) => e.id === id)?.reaction ?? null
        const res = await serverApi.patchActivity({
          url,
          id,
          patch: { operation: 'setBoost', emoji: cur === emoji ? null : emoji }
        })
        if (res) await refresh()
        return res
      },
      getBoost: (id: number) =>
        (rows.find((e) => e.id === id)?.reaction ?? undefined) as ActivityBoostEmoji | undefined,
      hasUnreadFor: (mod: ActivityModule, ref: string) =>
        rows.some((r) => r.module === mod && r.targetRef === ref && !r.read),
      markAllReadForRef: (mod: ActivityModule, ref: string) =>
        markMany(rows.filter((r) => r.module === mod && r.targetRef === ref && !r.read))
    }
  }, [enabled, hasMore, loading, replaceRows, rows, unreadOnly, url, userLogin])
}

export type NotificationsApi = ReturnType<typeof useNotifications>
