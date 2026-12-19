import { useCallback, useEffect, useMemo, useRef, useState } from 'react'

import { useNotifications } from '@/features/activity/hooks/use-notifications'
import {
  activityRowKey,
  type FeedEntry,
  feedEntryDate,
  feedEntryKey
} from '@/features/activity/lib/feed-entry'
import { useUpdatesNotification } from '@/features/updates/hooks/use-updates-notification'
import {
  filterEntriesByScope,
  isUpdateEntryUnread,
  markEntryRead as markUpdateSlugRead,
  markEntryUnread as markUpdateSlugUnread,
  markScopeRead,
  resolveUpdatesReadSlugs
} from '@/features/updates/lib/updates-notification'
import { serverApi } from '@/shared/api'
import { toast } from '@/shared/components/ui/toast'
import { warnRenderer } from '@/shared/lib/renderer-log'
import {
  type ActivityListItem,
  type GetActivitiesParams,
  loginFromEmail,
  type TaskActivity
} from '@/shared/types/activities'
import type { Settings } from '@/shared/types/settings'

import {
  ACTIVITY_PAGE_SIZE,
  appendUniqueActivityRows,
  pageIsFull,
  refreshWindowLimit
} from './activity-page'

const ACTIVITY_VISIBLE_POLL_MS = 30_000
const ACTIVITY_HIDDEN_POLL_MS = 120_000

type UseActivityFeedOptions = {
  settings: Settings
  onSettingsChange: (settings: Settings) => void
  userLogin: string
  isLoggedIn: boolean
}

function useActivityLane(
  enabled: boolean,
  buildPageParams: (offset: number) => GetActivitiesParams | null
) {
  const [rows, setRows] = useState<ActivityListItem[]>([])
  const [hasMore, setHasMore] = useState(false)
  const countRef = useRef(0)
  const hasMoreRef = useRef(false)
  const loadingMoreRef = useRef(false)

  useEffect(() => {
    countRef.current = rows.length
    hasMoreRef.current = hasMore
  })

  const replaceRows = useCallback((nextRows: ActivityListItem[], limit: number) => {
    countRef.current = nextRows.length
    setRows(nextRows)
    const full = pageIsFull(nextRows.length, limit)
    hasMoreRef.current = full
    setHasMore(full)
  }, [])

  const removeById = useCallback((id: number) => {
    setRows((previous) => {
      const next = previous.filter((row) => row.id !== id)
      countRef.current = next.length
      return next
    })
  }, [])

  const loadMore = useCallback(async () => {
    if (!enabled || !serverApi.getActivities || !hasMoreRef.current || loadingMoreRef.current) {
      return
    }
    const params = buildPageParams(countRef.current)
    if (!params) return
    loadingMoreRef.current = true
    try {
      const res = await serverApi.getActivities(params)
      if (!res) return
      setRows((previous) => appendUniqueActivityRows(previous, res.data))
      setHasMore(pageIsFull(res.data.length, ACTIVITY_PAGE_SIZE))
    } finally {
      loadingMoreRef.current = false
    }
  }, [buildPageParams, enabled])

  return { rows, hasMore, countRef, replaceRows, removeById, loadMore }
}

export function useActivityFeed({
  settings,
  onSettingsChange,
  userLogin,
  isLoggedIn
}: UseActivityFeedOptions) {
  const [showRead, setShowRead] = useState(false)
  const notifications = useNotifications(settings.url, userLogin, isLoggedIn, !showRead)
  const ownAuthor = userLogin ? `@${loginFromEmail(userLogin)}` : ''
  const followedAuthors = useMemo(
    () =>
      (settings.followedActivityAuthors ?? [])
        .map((entry) => {
          const login = loginFromEmail(entry)
          return login ? `@${login}` : ''
        })
        .filter(Boolean),
    [settings.followedActivityAuthors]
  )
  const activityAuthors = useMemo(
    () => [
      ...(settings.showOwnActivity && ownAuthor ? [ownAuthor] : []),
      ...followedAuthors.filter((author) => author !== ownAuthor)
    ],
    [followedAuthors, ownAuthor, settings.showOwnActivity]
  )
  const authorsKey = activityAuthors.join('\n')

  const authoredPageParams = useCallback(
    (offset: number): GetActivitiesParams | null =>
      settings.url && activityAuthors.length > 0
        ? { url: settings.url, authors: activityAuthors, limit: ACTIVITY_PAGE_SIZE, offset }
        : null,
    [activityAuthors, settings.url]
  )
  const tasksMinePageParams = useCallback(
    (offset: number): GetActivitiesParams | null =>
      settings.url
        ? {
            url: settings.url,
            type: 'tache',
            taskStatus: 'ouvert',
            assignee: 'me',
            order: 'due_asc',
            limit: ACTIVITY_PAGE_SIZE,
            offset
          }
        : null,
    [settings.url]
  )
  const tasksDelegatedPageParams = useCallback(
    (offset: number): GetActivitiesParams | null =>
      settings.url
        ? {
            url: settings.url,
            type: 'tache',
            taskStatus: 'ouvert',
            createdBy: 'me',
            assignee: 'other',
            order: 'due_asc',
            limit: ACTIVITY_PAGE_SIZE,
            offset
          }
        : null,
    [settings.url]
  )

  const authoredLane = useActivityLane(isLoggedIn, authoredPageParams)
  const tasksMineLane = useActivityLane(isLoggedIn, tasksMinePageParams)
  const tasksDelegatedLane = useActivityLane(isLoggedIn, tasksDelegatedPageParams)
  const updates = useUpdatesNotification({ settings, onSettingsChange })

  const notificationRowsLength = useRef(0)
  useEffect(() => {
    notificationRowsLength.current = notifications.rows.length
  })

  const replaceNotificationRows = notifications.replaceRows
  const replaceAuthoredRows = authoredLane.replaceRows
  const replaceTasksMineRows = tasksMineLane.replaceRows
  const replaceTasksDelegatedRows = tasksDelegatedLane.replaceRows
  const feedEtag = useRef('')
  const syncInFlight = useRef(false)
  const pollNowRef = useRef<(() => void) | null>(null)

  useEffect(() => {
    feedEtag.current = ''
    if (!isLoggedIn || !settings.url || !serverApi.syncActivityFeed) {
      replaceNotificationRows([], ACTIVITY_PAGE_SIZE)
      replaceAuthoredRows([], ACTIVITY_PAGE_SIZE)
      replaceTasksMineRows([], ACTIVITY_PAGE_SIZE)
      replaceTasksDelegatedRows([], ACTIVITY_PAGE_SIZE)
      pollNowRef.current = null
      return
    }
    let disposed = false
    let timer: number | undefined

    const schedule = () => {
      if (disposed) return
      const delay = document.hidden ? ACTIVITY_HIDDEN_POLL_MS : ACTIVITY_VISIBLE_POLL_MS
      timer = window.setTimeout(() => void poll(), delay)
    }
    const poll = async () => {
      if (disposed || syncInFlight.current) return
      syncInFlight.current = true
      const inboxLimit = refreshWindowLimit(notificationRowsLength.current)
      const authoredLimit = refreshWindowLimit(authoredLane.countRef.current)
      const tasksLimit = Math.max(
        refreshWindowLimit(tasksMineLane.countRef.current),
        refreshWindowLimit(tasksDelegatedLane.countRef.current)
      )
      try {
        const result = await serverApi.syncActivityFeed({
          url: settings.url!,
          authors: activityAuthors,
          unreadOnly: !showRead,
          inboxLimit,
          authoredLimit,
          tasksLimit,
          etag: feedEtag.current || undefined
        })
        if (disposed || !result) return
        feedEtag.current = result.etag
        if (!result.notModified) {
          replaceNotificationRows(result.data.notifications, inboxLimit)
          replaceAuthoredRows(result.data.authored, authoredLimit)
          replaceTasksMineRows(result.data.tasksMine, tasksLimit)
          replaceTasksDelegatedRows(result.data.tasksDelegated, tasksLimit)
        }
      } catch (error) {
        if (!disposed) warnRenderer('useActivityFeed.poll', error)
      } finally {
        syncInFlight.current = false
        schedule()
      }
    }
    const wake = () => {
      if (syncInFlight.current) return
      if (timer !== undefined) window.clearTimeout(timer)
      void poll()
    }
    const visibilityChanged = () => {
      if (!document.hidden) {
        wake()
        return
      }
      if (timer !== undefined) window.clearTimeout(timer)
      schedule()
    }

    pollNowRef.current = wake
    void poll()
    document.addEventListener('visibilitychange', visibilityChanged)
    window.addEventListener('focus', wake)
    window.addEventListener('online', wake)
    return () => {
      disposed = true
      pollNowRef.current = null
      if (timer !== undefined) window.clearTimeout(timer)
      document.removeEventListener('visibilitychange', visibilityChanged)
      window.removeEventListener('focus', wake)
      window.removeEventListener('online', wake)
    }
  }, [
    activityAuthors,
    authoredLane.countRef,
    authorsKey,
    isLoggedIn,
    replaceAuthoredRows,
    replaceNotificationRows,
    replaceTasksDelegatedRows,
    replaceTasksMineRows,
    settings.url,
    showRead,
    tasksDelegatedLane.countRef,
    tasksMineLane.countRef,
    userLogin
  ])

  const readSlugs = useMemo(
    () => resolveUpdatesReadSlugs(settings.updatesReadSlugs),
    [settings.updatesReadSlugs]
  )

  const notificationsFeed = useMemo<FeedEntry[]>(() => {
    const activityEntries: FeedEntry[] = notifications.rows.map((row) => ({
      kind: 'activity',
      row
    }))
    const updateEntries: FeedEntry[] = filterEntriesByScope(
      updates.entries,
      updates.notifyScope
    ).map((entry) => ({
      kind: 'update',
      entry,
      isRead: !isUpdateEntryUnread(readSlugs, entry)
    }))
    return [...activityEntries, ...updateEntries].sort((left, right) => {
      const diff =
        new Date(feedEntryDate(right)).getTime() - new Date(feedEntryDate(left)).getTime()
      if (diff !== 0) return diff
      return feedEntryKey(right).localeCompare(feedEntryKey(left))
    })
  }, [notifications.rows, readSlugs, updates.entries, updates.notifyScope])

  const teamEntries = useMemo<FeedEntry[]>(
    () =>
      authoredLane.rows
        .filter((row) => Boolean(row.targetRef))
        .map((row) => ({ kind: 'activity', row })),
    [authoredLane.rows]
  )

  const tasksMine = useMemo<TaskActivity[]>(
    () =>
      tasksMineLane.rows.filter(
        (row): row is Extract<ActivityListItem, { type: 'tache' }> => row.type === 'tache'
      ),
    [tasksMineLane.rows]
  )

  const tasksDelegated = useMemo<TaskActivity[]>(
    () =>
      tasksDelegatedLane.rows.filter(
        (row): row is Extract<ActivityListItem, { type: 'tache' }> => row.type === 'tache'
      ),
    [tasksDelegatedLane.rows]
  )

  const unreadCount = notifications.unreadCount + updates.unreadCount

  const markEntryRead = useCallback(
    async (entry: FeedEntry) => {
      if (entry.kind === 'update') {
        const nextReadSlugs = markUpdateSlugRead(settings.updatesReadSlugs, entry.entry.slug)
        if (nextReadSlugs === settings.updatesReadSlugs) return
        const nextSettings = { ...settings, updatesReadSlugs: nextReadSlugs }
        onSettingsChange(nextSettings)
        await window.api?.saveSettings(nextSettings)
        return
      }
      feedEtag.current = ''
      await notifications.markRead(activityRowKey(entry.row))
    },
    [notifications, onSettingsChange, settings]
  )

  const markEntryUnread = useCallback(
    async (entry: FeedEntry) => {
      if (entry.kind === 'update') {
        if (!settings.updatesReadSlugs?.includes(entry.entry.slug)) return
        const nextReadSlugs = markUpdateSlugUnread(settings.updatesReadSlugs, entry.entry.slug)
        const nextSettings = { ...settings, updatesReadSlugs: nextReadSlugs }
        onSettingsChange(nextSettings)
        await window.api?.saveSettings(nextSettings)
        return
      }
      feedEtag.current = ''
      await notifications.markUnread(activityRowKey(entry.row))
    },
    [notifications, onSettingsChange, settings]
  )

  const markAllRead = useCallback(async () => {
    const nextReadSlugs = markScopeRead(
      updates.entries,
      updates.notifyScope,
      settings.updatesReadSlugs
    )
    if (nextReadSlugs.length !== (settings.updatesReadSlugs?.length ?? 0)) {
      const nextSettings = { ...settings, updatesReadSlugs: nextReadSlugs }
      onSettingsChange(nextSettings)
      await window.api?.saveSettings(nextSettings)
    }
    feedEtag.current = ''
    await notifications.markAllRead()
  }, [notifications, onSettingsChange, settings, updates.entries, updates.notifyScope])

  const completeTask = useCallback(
    async (id: number): Promise<boolean> => {
      if (!settings.url || !serverApi.patchActivity) return false
      const res = await serverApi.patchActivity({
        url: settings.url,
        id,
        patch: { operation: 'completeTask' }
      })
      if (!res) {
        toast.add({ title: 'Tâche non enregistrée', type: 'error' })
        return false
      }
      tasksMineLane.removeById(id)
      tasksDelegatedLane.removeById(id)
      toast.add({ title: 'Tâche terminée', type: 'success' })
      feedEtag.current = ''
      pollNowRef.current?.()
      return true
    },
    [settings.url, tasksDelegatedLane, tasksMineLane]
  )

  const updateActivityPreferences = useCallback(
    async (patch: Pick<Settings, 'showOwnActivity' | 'followedActivityAuthors'>) => {
      const nextSettings = { ...settings, ...patch }
      onSettingsChange(nextSettings)
      await window.api?.saveSettings(nextSettings)
    },
    [onSettingsChange, settings]
  )

  const setShowOwnActivity = useCallback(
    (showOwnActivity: boolean) =>
      updateActivityPreferences({
        showOwnActivity,
        followedActivityAuthors: settings.followedActivityAuthors
      }),
    [settings.followedActivityAuthors, updateActivityPreferences]
  )

  const setFollowedActivityAuthors = useCallback(
    (followedActivityAuthors: string[]) =>
      updateActivityPreferences({
        showOwnActivity: settings.showOwnActivity,
        followedActivityAuthors
      }),
    [settings.showOwnActivity, updateActivityPreferences]
  )

  return useMemo(
    () => ({
      notificationsFeed,
      teamEntries,
      tasksMine,
      tasksDelegated,
      unreadCount,
      completeTask,
      markEntryRead,
      markEntryUnread,
      markAllRead,
      showOwnActivity: settings.showOwnActivity === true,
      followedActivityAuthors: followedAuthors,
      showRead,
      setShowRead,
      loadMoreNotifications: notifications.loadMore,
      loadMoreActivities: authoredLane.loadMore,
      loadMoreTasksMine: tasksMineLane.loadMore,
      loadMoreTasksDelegated: tasksDelegatedLane.loadMore,
      hasMoreNotifications: notifications.hasMore,
      hasMoreActivities: authoredLane.hasMore,
      hasMoreTasksMine: tasksMineLane.hasMore,
      hasMoreTasksDelegated: tasksDelegatedLane.hasMore,
      setShowOwnActivity,
      setFollowedActivityAuthors,
      toggleBoost: notifications.toggleBoost,
      getBoost: notifications.getBoost,
      createActivity: notifications.createActivity,
      rows: notifications.rows,
      refresh: notifications.refresh,
      notifications
    }),
    [
      notificationsFeed,
      teamEntries,
      tasksMine,
      tasksDelegated,
      unreadCount,
      completeTask,
      markEntryRead,
      markEntryUnread,
      markAllRead,
      settings.showOwnActivity,
      followedAuthors,
      showRead,
      notifications,
      authoredLane.loadMore,
      authoredLane.hasMore,
      tasksMineLane.loadMore,
      tasksMineLane.hasMore,
      tasksDelegatedLane.loadMore,
      tasksDelegatedLane.hasMore,
      setShowOwnActivity,
      setFollowedActivityAuthors
    ]
  )
}

export type ActivityFeedApi = ReturnType<typeof useActivityFeed>
