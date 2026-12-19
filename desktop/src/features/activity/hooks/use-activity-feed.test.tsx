import { afterAll, beforeAll, describe, expect, test } from 'bun:test'
import { readFileSync } from 'node:fs'
import { relative, resolve } from 'node:path'

import { installDesktopTestDom, mockServerApi } from '@test/dom-harness'

import { clearUpdatesCache } from '@/features/updates/lib/github-updates'
import type {
  ActivityListItem,
  GetActivitiesParams,
  GetActivityFeedSyncParams
} from '@/shared/types/activities'
import type { Settings } from '@/shared/types/settings'

import { useActivityFeed } from './use-activity-feed'

let restoreDom: (() => void) | undefined
let savedApi: unknown
let savedApiOwner: { api?: unknown } | undefined

beforeAll(() => {
  restoreDom = installDesktopTestDom()
  savedApiOwner = globalThis.window
  savedApi = savedApiOwner.api
})

afterAll(() => {
  clearUpdatesCache()
  if (savedApiOwner) savedApiOwner.api = savedApi
  restoreDom?.()
})

function activityRow(id: number, read: boolean): ActivityListItem {
  return {
    id,
    threadId: null,
    module: 'reclamations',
    type: 'note',
    targetRef: 'REC-1',
    id_bail: null,
    id_lot: null,
    id_reclamation: 'REC-1',
    id_client: null,
    occurredAt: '2026-07-26T10:00:00Z',
    updatedAt: null,
    author: '@agent',
    updatedBy: null,
    dueOn: null,
    channel: null,
    recipient: null,
    status: null,
    subject: null,
    content: 'coucou',
    details: null,
    mentions: [{ actor: '@alice', role: 'mention' }],
    idempotencyKey: null,
    externalId: null,
    my: { actor: '@alice', role: 'mention' },
    read,
    reaction: null,
    reactions: {}
  }
}

type FeedApi = ReturnType<typeof useActivityFeed>

const UPDATE_ENTRY = {
  slug: 'v2-arrives',
  title: 'La v2 arrive',
  date: '2026-07-01'
}

async function renderFeed(
  options: {
    updates?: (typeof UPDATE_ENTRY)[]
    settings?: Partial<Settings>
  } = {}
) {
  clearUpdatesCache()
  const { act, useState } = await import('react')
  const { createRoot } = await import('react-dom/client')

  const state = {
    rows: [activityRow(1, false), activityRow(2, false)],
    syncCalls: 0,
    syncRequests: [] as GetActivityFeedSyncParams[],
    getActivitiesCalls: 0,
    activityRequests: [] as GetActivitiesParams[],
    patchedIds: [] as number[],
    savedSettings: [] as Settings[]
  }

  const restoreServerApi = mockServerApi({
    syncActivityFeed: async (params: GetActivityFeedSyncParams) => {
      state.syncCalls += 1
      state.syncRequests.push(params)
      return {
        notModified: false,
        etag: `"v${state.syncCalls}"`,
        data: {
          notifications: state.rows.slice(0, params.inboxLimit).map((row) => ({ ...row })),
          authored:
            params.authors.length > 0
              ? state.rows.slice(0, params.authoredLimit).map((row) => ({ ...row }))
              : [],
          tasksMine: [],
          tasksDelegated: []
        }
      }
    },
    getActivities: async (params: GetActivitiesParams) => {
      state.getActivitiesCalls += 1
      state.activityRequests.push(params)
      const offset = params.offset ?? 0
      const limit = params.limit ?? state.rows.length
      return {
        data: state.rows.slice(offset, offset + limit).map((row) => ({ ...row }))
      }
    },
    patchActivity: async ({ id }: { id: number }) => {
      state.patchedIds.push(id)
      return { ok: true } as never
    }
  })

  window.api = {
    saveSettings: async (next: Settings) => {
      state.savedSettings.push(next)
      return true
    },
    fetchUrl: async () => JSON.stringify(options.updates ?? [])
  } as unknown as typeof window.api

  const renders: FeedApi[] = []

  function Harness() {
    const [settings, setSettings] = useState<Settings>({
      url: 'https://pierre.test',
      email: 'alice@pierre.test',
      ...options.settings
    })
    renders.push(
      useActivityFeed({
        settings,
        onSettingsChange: setSettings,
        userLogin: 'alice',
        isLoggedIn: true
      })
    )
    return null
  }

  const container = document.createElement('div')
  document.body.append(container)
  const root = createRoot(container)

  await act(async () => {
    root.render(<Harness />)
  })
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 20))
  })

  return {
    state,
    last: () => renders[renders.length - 1],
    settle: async (fn: () => Promise<void>) => {
      await act(async () => {
        await fn()
      })
      await act(async () => {
        await new Promise((resolve) => setTimeout(resolve, 20))
      })
    },
    cleanup: async () => {
      restoreServerApi()
      await act(async () => {
        root.unmount()
      })
      container.remove()
    }
  }
}

describe('useActivityFeed owns the only notification store', () => {
  test('fetches the activity feed in one sync call per mount, not once per consumer', async () => {
    const harness = await renderFeed()

    expect(harness.state.syncCalls).toBe(1)
    expect(harness.state.getActivitiesCalls).toBe(0)

    await harness.cleanup()
  })

  test('exposes the same store that backs its own rows and refresh', async () => {
    const harness = await renderFeed()
    const feed = harness.last()

    expect(feed.notifications.rows).toBe(feed.rows)
    expect(feed.notifications.refresh).toBe(feed.refresh)
    expect(feed.notifications.createActivity).toBe(feed.createActivity)

    await harness.cleanup()
  })

  test('marking read through the store moves the badge the titlebar and mascot read', async () => {
    const harness = await renderFeed()

    expect(harness.last().unreadCount).toBe(2)
    expect(harness.last().notifications.unreadCount).toBe(2)

    harness.state.rows = [activityRow(1, true), activityRow(2, true)]
    const markAllReadForRef = harness.last().notifications.markAllReadForRef
    await harness.settle(() => markAllReadForRef('reclamations', 'REC-1'))

    expect(harness.last().notifications.unreadCount).toBe(0)
    expect(harness.last().unreadCount).toBe(0)

    await harness.cleanup()
  })

  test('the store the views consume is never empty when the feed has rows', async () => {
    const harness = await renderFeed()
    const feed = harness.last()

    expect(feed.notifications.rows).toHaveLength(2)
    expect(feed.notificationsFeed).toHaveLength(2)
    expect(typeof feed.notifications.hasUnreadFor).toBe('function')
    expect(typeof feed.notifications.markAllReadForRef).toBe('function')
    expect(typeof feed.notifications.createActivity).toBe('function')
    expect(feed.notifications.hasUnreadFor('reclamations', 'REC-1')).toBe(true)

    await harness.cleanup()
  })

  test('loads selected authors into teamEntries and persists scope changes', async () => {
    const harness = await renderFeed({
      settings: {
        showOwnActivity: true,
        followedActivityAuthors: ['@bob']
      }
    })

    expect(harness.state.syncRequests).toContainEqual({
      url: 'https://pierre.test',
      authors: ['@alice', '@bob'],
      unreadOnly: true,
      inboxLimit: 50,
      authoredLimit: 50,
      tasksLimit: 50,
      etag: undefined
    })
    expect(harness.last().notificationsFeed).toHaveLength(2)
    expect(harness.last().teamEntries).toHaveLength(2)
    expect(
      harness
        .last()
        .teamEntries.map((entry) => (entry.kind === 'activity' ? entry.row.id : -1))
        .sort((a, b) => a - b)
    ).toEqual([1, 2])

    await harness.settle(() => harness.last().setShowOwnActivity(false))
    expect(harness.state.savedSettings.at(-1)).toMatchObject({
      showOwnActivity: false,
      followedActivityAuthors: ['@bob']
    })

    await harness.settle(() => harness.last().setFollowedActivityAuthors(['@claire']))
    expect(harness.state.savedSettings.at(-1)).toMatchObject({
      showOwnActivity: false,
      followedActivityAuthors: ['@claire']
    })

    await harness.cleanup()
  })
})

describe('the mention and changelog read models stay separate', () => {
  test('the feed badge folds in updates; the store the views consume does not', async () => {
    const harness = await renderFeed({ updates: [UPDATE_ENTRY] })

    expect(harness.last().notifications.unreadCount).toBe(2)
    expect(harness.last().unreadCount).toBe(3)
    expect(harness.last().notificationsFeed).toHaveLength(3)

    await harness.cleanup()
  })

  test('marking an update read touches settings, not a single mention', async () => {
    const harness = await renderFeed({ updates: [UPDATE_ENTRY] })

    const updateEntry = harness
      .last()
      .notificationsFeed.find(
        (entry) => entry.kind === 'update' && entry.entry.slug === UPDATE_ENTRY.slug
      )!
    expect(updateEntry).toBeDefined()

    const markEntryRead = harness.last().markEntryRead
    await harness.settle(() => markEntryRead(updateEntry))

    expect(harness.state.savedSettings.at(-1)?.updatesReadSlugs).toEqual([UPDATE_ENTRY.slug])
    expect(harness.state.patchedIds).toEqual([])
    expect(harness.last().unreadCount).toBe(2)
    expect(harness.last().notifications.unreadCount).toBe(2)

    await harness.cleanup()
  })

  test('marking an update unread removes the slug from settings', async () => {
    const harness = await renderFeed({ updates: [UPDATE_ENTRY] })

    const updateEntry = harness
      .last()
      .notificationsFeed.find(
        (entry) => entry.kind === 'update' && entry.entry.slug === UPDATE_ENTRY.slug
      )!
    await harness.settle(() => harness.last().markEntryRead(updateEntry))
    expect(harness.last().unreadCount).toBe(2)

    await harness.settle(() => harness.last().markEntryUnread(updateEntry))

    expect(harness.state.savedSettings.at(-1)?.updatesReadSlugs).toEqual([])
    expect(harness.state.patchedIds).toEqual([])
    expect(harness.last().unreadCount).toBe(3)
    expect(harness.last().notifications.unreadCount).toBe(2)

    await harness.cleanup()
  })

  test('marking a mention read touches the activity, not the read slugs', async () => {
    const harness = await renderFeed({ updates: [UPDATE_ENTRY] })

    const mentionEntry = harness
      .last()
      .notificationsFeed.find((entry) => entry.kind === 'activity' && entry.row.id === 1)!
    harness.state.rows = [activityRow(1, true), activityRow(2, false)]
    await harness.settle(() => harness.last().markEntryRead(mentionEntry))

    expect(harness.state.patchedIds).toEqual([1])
    expect(harness.state.savedSettings).toEqual([])
    expect(harness.last().notifications.unreadCount).toBe(1)
    expect(harness.last().unreadCount).toBe(2)

    await harness.cleanup()
  })
})

describe('inbox paging and the Lues toggle', () => {
  test('loads the unread inbox in pages of 50', async () => {
    const harness = await renderFeed()

    expect(harness.state.syncRequests[0]).toEqual({
      url: 'https://pierre.test',
      authors: [],
      unreadOnly: true,
      inboxLimit: 50,
      authoredLimit: 50,
      tasksLimit: 50,
      etag: undefined
    })
    expect(harness.last().showRead).toBe(false)
    expect(harness.last().hasMoreNotifications).toBe(false)

    await harness.cleanup()
  })

  test('revealing reads refetches the first page without unreadOnly', async () => {
    const harness = await renderFeed()

    await harness.settle(async () => {
      harness.last().setShowRead(true)
    })

    expect(harness.last().showRead).toBe(true)
    expect(harness.state.syncRequests).toContainEqual({
      url: 'https://pierre.test',
      authors: [],
      unreadOnly: false,
      inboxLimit: 50,
      authoredLimit: 50,
      tasksLimit: 50,
      etag: undefined
    })

    await harness.cleanup()
  })

  test('loadMore appends the next inbox page by offset', async () => {
    const harness = await renderFeed()
    harness.state.rows = Array.from({ length: 60 }, (_, index) => activityRow(index + 1, false))

    await harness.settle(() => harness.last().refresh())

    expect(harness.last().notifications.rows).toHaveLength(50)
    expect(harness.last().hasMoreNotifications).toBe(true)

    await harness.settle(() => harness.last().loadMoreNotifications())

    expect(harness.state.activityRequests.at(-1)).toEqual({
      url: 'https://pierre.test',
      inbox: true,
      unreadOnly: true,
      limit: 50,
      offset: 50
    })
    expect(harness.last().notifications.rows).toHaveLength(60)
    expect(harness.last().hasMoreNotifications).toBe(false)

    await harness.cleanup()
  })

  test('loadMore appends the next authored page by offset', async () => {
    const harness = await renderFeed({
      settings: {
        showOwnActivity: false,
        followedActivityAuthors: ['@bob']
      }
    })
    harness.state.rows = Array.from({ length: 60 }, (_, index) => activityRow(index + 1, false))

    await harness.settle(() => harness.last().setFollowedActivityAuthors(['@claire']))

    expect(harness.last().hasMoreActivities).toBe(true)

    await harness.settle(() => harness.last().loadMoreActivities())

    expect(harness.state.activityRequests.at(-1)).toEqual({
      url: 'https://pierre.test',
      authors: ['@claire'],
      limit: 50,
      offset: 50
    })
    expect(harness.last().hasMoreActivities).toBe(false)

    await harness.cleanup()
  })
})

/**
 * The app-wide store belongs to `useActivityFeed`. A second call would fetch and
 * refresh a copy the badge cannot see.
 */
const ALLOWED_CALLERS = [
  'features/activity/hooks/use-activity-feed.ts',
  'features/activity/hooks/use-notifications.test.tsx'
]

describe('useNotifications call sites', () => {
  test('are only the ones we know about', async () => {
    const srcDir = resolve(import.meta.dir, '../../..')
    const glob = new Bun.Glob('**/*.{ts,tsx}')

    const ignored = new Set([
      'features/activity/hooks/use-notifications.ts',
      relative(srcDir, import.meta.path)
    ])

    const callers: string[] = []
    for await (const file of glob.scan({ cwd: srcDir })) {
      const path = relative(srcDir, resolve(srcDir, file))
      if (ignored.has(path)) continue
      if (readFileSync(resolve(srcDir, file), 'utf8').includes('useNotifications(')) {
        callers.push(path)
      }
    }

    expect(callers.sort()).toEqual(ALLOWED_CALLERS)
  })

  test('do not include app.tsx, which reads feed.notifications instead', () => {
    const appSource = readFileSync(resolve(import.meta.dir, '../../../app/app.tsx'), 'utf8')
    expect(appSource).not.toContain('useNotifications')
    expect(appSource).toContain('feed.notifications')
  })
})
