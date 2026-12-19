import {
  type FeedEntry,
  feedEntryDate,
  feedEntryIsRead,
  feedEntryKey
} from '@/features/activity/lib/feed-entry'
import {
  formatTimelineGutterDate,
  overdueDays as computeOverdueDays
} from '@/shared/lib/timeline/activity-notification-date'
import type { TaskActivity } from '@/shared/types/activities'

export type PersonalStreamFilter = 'all' | 'mine' | 'delegated' | 'unread'
type PersonalStreamBucket = 'overdue' | 'present' | 'upcoming'

type PersonalStreamItem =
  | {
      kind: 'task'
      key: string
      row: TaskActivity
      isDelegated: boolean
      overdueDays: number
      bucket: PersonalStreamBucket
      dateTime: string
      dayKey: string
      showDay: boolean
      newDay: boolean
      isToday: boolean
      unreadEntry: FeedEntry | null
    }
  | {
      kind: 'notification'
      key: string
      entry: FeedEntry
      bucket: 'present'
      dateTime: string
      dayKey: string
      showDay: boolean
      newDay: boolean
      isToday: boolean
    }

export type PersonalStreamResult = {
  items: PersonalStreamItem[]
  counts: Record<PersonalStreamFilter, number>
  upcomingDividerIndex: number
}

type RawTaskItem = {
  kind: 'task'
  key: string
  row: TaskActivity
  isDelegated: boolean
  overdueDays: number
  bucket: PersonalStreamBucket
  dateTime: string
  unreadEntry: FeedEntry | null
}

type RawNotificationItem = {
  kind: 'notification'
  key: string
  entry: FeedEntry
  bucket: 'present'
  dateTime: string
}

function compareTasksDueAsc(left: RawTaskItem, right: RawTaskItem): number {
  const leftDue = left.row.dueOn ?? '9999-12-31'
  const rightDue = right.row.dueOn ?? '9999-12-31'
  if (leftDue !== rightDue) return leftDue.localeCompare(rightDue)
  return left.row.id - right.row.id
}

export function buildPersonalStream({
  notifications,
  tasksMine,
  tasksDelegated,
  todayIso,
  filter = 'all',
  includeRead = false
}: {
  notifications: readonly FeedEntry[]
  tasksMine: readonly TaskActivity[]
  tasksDelegated: readonly TaskActivity[]
  todayIso: string
  filter?: PersonalStreamFilter
  includeRead?: boolean
}): PersonalStreamResult {
  const unreadByActivityId = new Map<number, FeedEntry>()
  for (const entry of notifications) {
    if (entry.kind === 'activity' && !entry.row.read && !unreadByActivityId.has(entry.row.id)) {
      unreadByActivityId.set(entry.row.id, entry)
    }
  }

  const taskIds = new Set<number>()
  const overdue: RawTaskItem[] = []
  const todayTasks: RawTaskItem[] = []
  const upcoming: RawTaskItem[] = []

  const addTask = (row: TaskActivity, isDelegated: boolean) => {
    if (taskIds.has(row.id)) return
    taskIds.add(row.id)
    const due = row.dueOn?.trim() || null
    const days = due ? computeOverdueDays(due, todayIso) : 0
    const bucket: PersonalStreamBucket =
      days > 0 ? 'overdue' : due && due > todayIso ? 'upcoming' : 'present'
    const item: RawTaskItem = {
      kind: 'task',
      key: `task:${row.id}`,
      row,
      isDelegated,
      overdueDays: days,
      bucket,
      dateTime: due ?? row.occurredAt,
      unreadEntry: unreadByActivityId.get(row.id) ?? null
    }
    if (bucket === 'overdue') overdue.push(item)
    else if (bucket === 'upcoming') upcoming.push(item)
    else todayTasks.push(item)
  }

  for (const row of tasksMine) addTask(row, false)
  for (const row of tasksDelegated) addTask(row, true)

  overdue.sort(compareTasksDueAsc)
  todayTasks.sort(compareTasksDueAsc)
  upcoming.sort(compareTasksDueAsc)

  const notificationItems: RawNotificationItem[] = []
  for (const entry of notifications) {
    if (entry.kind === 'activity' && taskIds.has(entry.row.id)) continue
    if (!includeRead && feedEntryIsRead(entry)) continue
    notificationItems.push({
      kind: 'notification',
      key: feedEntryKey(entry),
      entry,
      bucket: 'present',
      dateTime: feedEntryDate(entry)
    })
  }
  notificationItems.sort((left, right) => {
    const diff = new Date(right.dateTime).getTime() - new Date(left.dateTime).getTime()
    if (diff !== 0) return diff
    return right.key.localeCompare(left.key)
  })

  const mineCount = tasksMine.length
  const delegatedCount = tasksDelegated.filter(
    (row) => !tasksMine.some((m) => m.id === row.id)
  ).length
  const unreadNotifications = notificationItems.filter((item) => !feedEntryIsRead(item.entry))

  const counts: Record<PersonalStreamFilter, number> = {
    all: mineCount + delegatedCount + notificationItems.length,
    mine: mineCount,
    delegated: delegatedCount,
    unread: unreadNotifications.length
  }

  let selected: Array<RawTaskItem | RawNotificationItem>
  if (filter === 'mine') {
    selected = [
      ...overdue.filter((item) => !item.isDelegated),
      ...todayTasks.filter((item) => !item.isDelegated),
      ...upcoming.filter((item) => !item.isDelegated)
    ]
  } else if (filter === 'delegated') {
    selected = [
      ...overdue.filter((item) => item.isDelegated),
      ...todayTasks.filter((item) => item.isDelegated),
      ...upcoming.filter((item) => item.isDelegated)
    ]
  } else if (filter === 'unread') {
    selected = unreadNotifications
  } else {
    selected = [...overdue, ...todayTasks, ...notificationItems, ...upcoming]
  }

  const referenceYear = Number(todayIso.slice(0, 4)) || new Date().getFullYear()
  let previousDayKey = ''
  let previousBucket: PersonalStreamBucket | null = null
  let upcomingDividerIndex = -1

  const items: PersonalStreamItem[] = selected.map((item, index) => {
    const gutter = formatTimelineGutterDate(item.dateTime, referenceYear)
    const dayKey = gutter.dayKey
    const showDay = dayKey !== previousDayKey || item.bucket !== previousBucket
    const newDay = index > 0 && showDay && item.bucket === previousBucket
    if (upcomingDividerIndex === -1 && item.bucket === 'upcoming' && index > 0) {
      upcomingDividerIndex = index
    }
    previousDayKey = dayKey
    previousBucket = item.bucket
    return {
      ...item,
      dayKey,
      showDay,
      newDay,
      isToday: dayKey === todayIso
    }
  })

  return { items, counts, upcomingDividerIndex }
}
