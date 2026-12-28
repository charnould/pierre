import {
  type ActivityListItem,
  type GetActivitiesParams,
  loginFromEmail,
  type TaskActivity
} from '@pierre/shared/activities'
import { useEffect, useEffectEvent, useRef, useState } from 'react'

import { useNotifications } from '@/features/activity/hooks/use-notifications'
import * as fe from '@/features/activity/lib/feed-entry'
import { useUpdatesNotification } from '@/features/updates/hooks/use-updates-notification'
import * as upd from '@/features/updates/lib/updates-notification'
import { serverApi } from '@/shared/api'
import { toast } from '@/shared/components/ui/toast'
import { warnRenderer } from '@/shared/lib/renderer-log'
import type { Settings } from '@/shared/types/settings'

import * as pg from './activity-page'

function onlyTasks(rows: ActivityListItem[]): TaskActivity[] {
  return rows.filter((r): r is Extract<ActivityListItem, { type: 'tache' }> => r.type === 'tache')
}

function useActivityLane(enabled: boolean, buildParams: (o: number) => GetActivitiesParams | null) {
  const [state, setState] = useState({
    rows: [] as ActivityListItem[],
    hasMore: false
  })
  const loadingRef = useRef(false)
  return {
    ...state,
    count: () => state.rows.length,
    replace: (rows: ActivityListItem[], limit: number) => {
      const hasMore = pg.pageIsFull(rows.length, limit)
      setState({ rows, hasMore })
    },
    remove: (id: number) => setState((s) => ({ ...s, rows: s.rows.filter((r) => r.id !== id) })),
    loadMore: async () => {
      if (!enabled || !serverApi.getActivities || !state.hasMore || loadingRef.current) return
      const params = buildParams(state.rows.length)
      if (!params) return
      loadingRef.current = true
      try {
        const res = await serverApi.getActivities(params)
        if (!res) return
        const hasMore = pg.pageIsFull(res.data.length, pg.ACTIVITY_PAGE_SIZE)
        setState((s) => ({
          rows: pg.appendUniqueActivityRows(s.rows, res.data),
          hasMore
        }))
      } finally {
        loadingRef.current = false
      }
    }
  }
}

export function useActivityFeed({
  settings,
  onSettingsChange,
  userLogin,
  isLoggedIn
}: {
  settings: Settings
  onSettingsChange: (s: Settings) => void
  userLogin: string
  isLoggedIn: boolean
}) {
  const [showRead, setShowRead] = useState(false)
  const { url } = settings
  const notifications = useNotifications(url, userLogin, isLoggedIn, !showRead)
  const ownAuthor = userLogin ? `@${loginFromEmail(userLogin)}` : ''
  const followedAuthors = (settings.followedActivityAuthors ?? [])
    .map((e) => loginFromEmail(e))
    .filter(Boolean)
    .map((l) => `@${l}`)
  const authors = [
    ...(settings.showOwnActivity && ownAuthor ? [ownAuthor] : []),
    ...followedAuthors.filter((a) => a !== ownAuthor)
  ]
  const authorsKey = authors.join('\n')
  function taskParams(extra: Pick<GetActivitiesParams, 'assignee' | 'createdBy'>, offset: number) {
    return url
      ? ({
          url,
          type: 'tache',
          taskStatus: 'ouvert',
          order: 'due_asc',
          limit: pg.ACTIVITY_PAGE_SIZE,
          offset,
          ...extra
        } as GetActivitiesParams)
      : null
  }

  const authored = useActivityLane(isLoggedIn, (offset) =>
    url && authors.length ? { url, authors, limit: pg.ACTIVITY_PAGE_SIZE, offset } : null
  )
  const tasksMine = useActivityLane(isLoggedIn, (o) => taskParams({ assignee: 'me' }, o))
  const tasksDelegated = useActivityLane(isLoggedIn, (o) =>
    taskParams({ createdBy: 'me', assignee: 'other' }, o)
  )
  const updates = useUpdatesNotification({ settings, onSettingsChange })

  const getLaneLimits = useEffectEvent((): [number, number, number] => [
    pg.refreshWindowLimit(notifications.rows.length),
    pg.refreshWindowLimit(authored.count()),
    Math.max(
      pg.refreshWindowLimit(tasksMine.count()),
      pg.refreshWindowLimit(tasksDelegated.count())
    )
  ])
  const applyLanes = useEffectEvent(
    (
      d: {
        notifications: ActivityListItem[]
        authored: ActivityListItem[]
        tasksMine: ActivityListItem[]
        tasksDelegated: ActivityListItem[]
      },
      limits: [number, number, number]
    ) => {
      notifications.replaceRows(d.notifications, limits[0])
      authored.replace(d.authored, limits[1])
      tasksMine.replace(d.tasksMine, limits[2])
      tasksDelegated.replace(d.tasksDelegated, limits[2])
    }
  )
  const syncRef = useRef({
    etag: '',
    inFlight: false,
    pollNow: null as (() => void) | null
  })

  useEffect(() => {
    const sync = syncRef.current
    sync.etag = ''
    if (!isLoggedIn || !url || !serverApi.syncActivityFeed) {
      applyLanes(
        { notifications: [], authored: [], tasksMine: [], tasksDelegated: [] },
        [50, 50, 50]
      )
      sync.pollNow = null
      return
    }
    const authorList = authorsKey ? authorsKey.split('\n') : []
    let disposed = false
    let timer: number | undefined
    function schedule() {
      if (!disposed)
        timer = window.setTimeout(() => void poll(), document.hidden ? 120_000 : 30_000)
    }
    async function poll() {
      if (disposed || sync.inFlight) return
      sync.inFlight = true
      const [inboxLimit, authoredLimit, tasksLimit] = getLaneLimits()
      try {
        const res = await serverApi.syncActivityFeed({
          url: url!,
          authors: authorList,
          unreadOnly: !showRead,
          inboxLimit,
          authoredLimit,
          tasksLimit,
          etag: sync.etag || undefined
        })
        if (disposed || !res) return
        sync.etag = res.etag
        if (!res.notModified) applyLanes(res.data, [inboxLimit, authoredLimit, tasksLimit])
      } catch (err) {
        if (!disposed) warnRenderer('useActivityFeed.poll', err)
      } finally {
        sync.inFlight = false
        schedule()
      }
    }
    function wake() {
      if (sync.inFlight) return
      if (timer !== undefined) window.clearTimeout(timer)
      void poll()
    }
    function onVis() {
      if (!document.hidden) return wake()
      if (timer !== undefined) window.clearTimeout(timer)
      schedule()
    }
    sync.pollNow = wake
    void poll()
    document.addEventListener('visibilitychange', onVis)
    for (const ev of ['focus', 'online'] as const) window.addEventListener(ev, wake)
    return () => {
      disposed = true
      sync.pollNow = null
      if (timer !== undefined) window.clearTimeout(timer)
      document.removeEventListener('visibilitychange', onVis)
      for (const ev of ['focus', 'online'] as const) window.removeEventListener(ev, wake)
    }
  }, [authorsKey, isLoggedIn, showRead, url, userLogin])

  const readSlugs = upd.resolveUpdatesReadSlugs(settings.updatesReadSlugs)
  const notificationsFeed: fe.FeedEntry[] = [
    ...notifications.rows.map((row): fe.FeedEntry => ({
      kind: 'activity',
      row
    })),
    ...updates.entries.map((entry): fe.FeedEntry => ({
      kind: 'update',
      entry,
      isRead: !upd.isUpdateEntryUnread(readSlugs, entry)
    }))
  ].toSorted(fe.compareFeedEntriesDesc)

  async function saveSettings(patch: Partial<Settings>) {
    const next = { ...settings, ...patch }
    onSettingsChange(next)
    await window.api?.saveSettings(next)
  }

  async function setEntryRead(entry: fe.FeedEntry, read: boolean) {
    if (entry.kind === 'update') {
      const prev = settings.updatesReadSlugs
      const next = read
        ? upd.markEntryRead(prev, entry.entry.slug)
        : prev?.includes(entry.entry.slug)
          ? upd.markEntryUnread(prev, entry.entry.slug)
          : prev
      if (next !== prev) await saveSettings({ updatesReadSlugs: next })
      return
    }
    syncRef.current.etag = ''
    await notifications.setRead(fe.activityRowKey(entry.row), read)
  }

  async function completeTask(id: number) {
    if (!url || !serverApi.patchActivity) return false
    const res = await serverApi.patchActivity({
      url,
      id,
      patch: { operation: 'completeTask' }
    })
    if (!res) {
      toast.add({ title: 'Tâche non enregistrée', type: 'error' })
      return false
    }
    tasksMine.remove(id)
    tasksDelegated.remove(id)
    toast.add({ title: 'Tâche terminée', type: 'success' })
    syncRef.current.etag = ''
    syncRef.current.pollNow?.()
    return true
  }

  async function markAllRead() {
    const next = upd.markAllUpdatesRead(updates.entries, settings.updatesReadSlugs)
    if (next.length !== (settings.updatesReadSlugs?.length ?? 0))
      await saveSettings({ updatesReadSlugs: next })
    syncRef.current.etag = ''
    await notifications.markAllRead()
  }

  const { rows, refresh, createActivity, toggleBoost, getBoost } = notifications
  return {
    notificationsFeed,
    teamEntries: authored.rows
      .filter((r) => Boolean(r.targetRef))
      .map((row): fe.FeedEntry => ({ kind: 'activity', row })),
    tasksMine: onlyTasks(tasksMine.rows),
    tasksDelegated: onlyTasks(tasksDelegated.rows),
    unreadCount: notifications.unreadCount + updates.unreadCount,
    completeTask,
    markEntryRead: (e: fe.FeedEntry) => setEntryRead(e, true),
    markEntryUnread: (e: fe.FeedEntry) => setEntryRead(e, false),
    markAllRead,
    showOwnActivity: settings.showOwnActivity === true,
    followedActivityAuthors: followedAuthors,
    showRead,
    setShowRead,
    loadMoreNotifications: notifications.loadMore,
    loadMoreActivities: authored.loadMore,
    loadMoreTasksMine: tasksMine.loadMore,
    loadMoreTasksDelegated: tasksDelegated.loadMore,
    hasMoreNotifications: notifications.hasMore,
    hasMoreActivities: authored.hasMore,
    hasMoreTasksMine: tasksMine.hasMore,
    hasMoreTasksDelegated: tasksDelegated.hasMore,
    setShowOwnActivity: (showOwnActivity: boolean) => saveSettings({ showOwnActivity }),
    setFollowedActivityAuthors: (followedActivityAuthors: string[]) =>
      saveSettings({ followedActivityAuthors }),
    toggleBoost,
    getBoost,
    createActivity,
    rows,
    refresh,
    notifications
  }
}

export type ActivityFeedApi = ReturnType<typeof useActivityFeed>
