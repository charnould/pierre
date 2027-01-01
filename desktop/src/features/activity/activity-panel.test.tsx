import { describe, expect, mock, test } from 'bun:test'

import type { ActivityListItem } from '@pierre/shared/activities'
import { mockServerApi, setupDesktopTestDom } from '@test/dom-harness'
import { loadCustomizationFixture } from '@test/instance-customization-fixture'

import type { FeedEntry } from '@/features/activity/lib/feed-entry'
import type { ReaderTarget } from '@/features/activity/lib/reader-target'
import { resetCustomization } from '@/shared/lib/instance-customization'
import { clearOrgUsersCache } from '@/shared/lib/org-users-cache'

setupDesktopTestDom()

type ChangeListItem = Extract<ActivityListItem, { type: 'changement' }>
type NoteListItem = Extract<ActivityListItem, { type: 'note' }>
type OutboundListItem = Extract<ActivityListItem, { type: 'message_sortant' }>

function changeRow(id: number, overrides: Partial<ChangeListItem> = {}): ChangeListItem {
  return {
    id,
    threadId: null,
    module: 'reclamations',
    type: 'changement',
    targetRef: 'REC-1',
    id_bail: null,
    id_lot: null,
    id_reclamation: 'REC-1',
    id_client: null,
    occurredAt: '2026-08-21T09:00:00Z',
    updatedAt: null,
    author: '@alice',
    updatedBy: null,
    dueOn: null,
    channel: null,
    recipient: null,
    status: null,
    subject: 'statut',
    content: null,
    details: { avant: 'ouvert', apres: 'clos' },
    mentions: [],
    idempotencyKey: null,
    externalId: null,
    my: null,
    read: true,
    reaction: null,
    reactions: {},
    ...overrides
  }
}

function noteRow(id: number, overrides: Partial<NoteListItem> = {}): NoteListItem {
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
    occurredAt: '2026-08-21T10:00:00Z',
    updatedAt: null,
    author: '@bob',
    updatedBy: null,
    dueOn: null,
    channel: null,
    recipient: null,
    status: null,
    subject: null,
    content: 'Message reçu',
    details: null,
    mentions: [{ actor: '@alice', role: 'mention' }],
    idempotencyKey: null,
    externalId: null,
    my: { actor: '@alice', role: 'mention' },
    read: false,
    reaction: null,
    reactions: {},
    ...overrides
  }
}

function outboundRow(id: number, overrides: Partial<OutboundListItem> = {}): OutboundListItem {
  return {
    id,
    threadId: null,
    module: 'impayes',
    type: 'message_sortant',
    targetRef: 'LOC-1',
    id_bail: 'LOC-1',
    id_lot: null,
    id_reclamation: null,
    id_client: null,
    occurredAt: '2026-08-21T11:00:00Z',
    updatedAt: null,
    author: '@alice',
    updatedBy: null,
    dueOn: null,
    channel: 'email',
    recipient: 'caf@example.fr',
    status: 'envoye',
    subject: 'Dossier APL',
    content: 'Merci de rétablir le versement.',
    details: { destinataire: 'caf', action: 'Contacter la CAF' },
    mentions: [],
    idempotencyKey: null,
    externalId: null,
    my: null,
    read: true,
    reaction: null,
    reactions: {},
    ...overrides
  }
}

const unreadMentionEntry: FeedEntry = {
  kind: 'activity',
  row: noteRow(1, { read: false })
}
const readMentionEntry: FeedEntry = {
  kind: 'activity',
  row: noteRow(4, {
    targetRef: 'REC-3',
    id_reclamation: 'REC-3',
    content: 'Ancien message',
    occurredAt: '2026-08-20T18:00:00Z',
    read: true
  })
}
const teamChangeEntry: FeedEntry = { kind: 'activity', row: changeRow(2) }

function orgUser(login: string, email: string, displayName: string) {
  return {
    login,
    email,
    hasAvatar: false,
    avatarBytes: 0,
    avatarVersion: 0,
    displayName
  }
}

async function renderPanel(
  feed: Record<string, unknown>,
  options?: { getTickets?: () => Promise<unknown> }
) {
  const { act, useEffect, useState } = await import('react')
  const { createRoot } = await import('react-dom/client')
  const { TooltipProvider } = await import('@/shared/components/ui/tooltip')
  const { ActivityPanel } = await import('./activity-panel')
  const { ActivityRailProvider, useActivityRailActions, useActivityRailPanel } =
    await import('@/features/activity/lib/activity-rail-context')

  loadCustomizationFixture()
  const restoreServerApi = mockServerApi({
    getActivities: () => new Promise(() => {}),
    getTickets: (options?.getTickets ?? (() => new Promise(() => {}))) as never,
    getUsers: async () => ({
      data: [
        orgUser('alice', 'alice@example.test', 'Alice'),
        orgUser('bob', 'bob@example.test', 'Bob')
      ]
    })
  })

  function OpenPanel() {
    const { setOpen } = useActivityRailActions()
    useEffect(() => setOpen(true), [setOpen])
    return null
  }

  const rail: { open: boolean; readerTarget: ReaderTarget | null } = {
    open: false,
    readerTarget: null
  }
  function Probe() {
    const { open, readerTarget } = useActivityRailPanel()
    useEffect(() => {
      rail.open = open
      rail.readerTarget = readerTarget
    }, [open, readerTarget])
    return null
  }

  function PanelWithReadToggle() {
    const [showRead, setShowRead] = useState(Boolean(feed['showRead']))
    return (
      <ActivityPanel
        feed={
          {
            notificationsFeed: [],
            teamEntries: [],
            tasksMine: [],
            tasksDelegated: [],
            completeTask: async () => true,
            markEntryRead: async () => {},
            markEntryUnread: async () => {},
            markAllRead: async () => {},
            loadMoreNotifications: async () => {},
            loadMoreActivities: async () => {},
            hasMoreNotifications: false,
            hasMoreActivities: false,
            ...feed,
            showRead: feed['showRead'] ?? showRead,
            setShowRead: feed['setShowRead'] ?? setShowRead
          } as never
        }
        url="https://activity.test"
        userLogin="alice@example.test"
      />
    )
  }

  const container = document.createElement('div')
  document.body.append(container)
  const root = createRoot(container)
  await act(async () => {
    root.render(
      <TooltipProvider>
        <ActivityRailProvider>
          <OpenPanel />
          <Probe />
          <PanelWithReadToggle />
        </ActivityRailProvider>
      </TooltipProvider>
    )
    await new Promise((resolve) => window.setTimeout(resolve, 50))
  })

  return {
    act,
    rail,
    cleanup: async () => {
      restoreServerApi()
      await act(async () => root.unmount())
      container.remove()
      clearOrgUsersCache()
      resetCustomization()
    }
  }
}

describe('ActivityPanel', () => {
  test('shows unified Notifications, Todos, Todos déléguées and Équipe tabs, Inspector sibling drawer, and follow controls', async () => {
    const markEntryRead = mock(async () => {})
    const markEntryUnread = mock(async () => {})
    const markAllRead = mock(async () => {})
    const setShowOwnActivity = mock(async () => {})
    const setFollowedActivityAuthors = mock(async () => {})
    const { act, cleanup } = await renderPanel({
      notificationsFeed: [unreadMentionEntry, readMentionEntry],
      teamEntries: [teamChangeEntry],
      unreadCount: 1,
      markEntryRead,
      markEntryUnread,
      markAllRead,
      showOwnActivity: true,
      followedActivityAuthors: [],
      setShowOwnActivity,
      setFollowedActivityAuthors
    })

    try {
      const headerTabs = [
        ...document.querySelectorAll<HTMLElement>('[data-slot="drawer-header"] [role="tab"]')
      ]
      expect(headerTabs.map((tab) => tab.textContent)).toEqual([
        'Notifications1',
        'Todos',
        'Todos déléguées',
        'Équipe'
      ])
      expect(headerTabs[0]?.getAttribute('aria-selected')).toBe('true')
      expect(
        document.querySelectorAll('[data-drawer-variant="activity"] [data-slot="tabs-list"]')
      ).toHaveLength(1)
      expect(document.body.textContent).not.toContain('Mon fil')
      expect(document.body.textContent).toContain('Message reçu')
      expect(document.body.textContent).not.toContain('Ancien message')
      expect(document.body.textContent).toContain('Tout lu')

      const showRead = document.querySelector<HTMLElement>('[data-slot="checkbox"]')
      expect(showRead).not.toBeNull()
      expect(document.body.textContent).toContain('Afficher les lues')

      await act(async () => {
        showRead?.click()
      })
      expect(document.body.textContent).toContain('Ancien message')

      const sheet = document.querySelector<HTMLElement>('[data-slot="drawer-popup"]')
      expect(sheet?.className).toContain('rounded-md')
      expect(sheet?.className).toContain('bg-background')
      expect(sheet?.className).toContain('shadow-md')
      expect(sheet?.className).toContain('[--drawer-content-width:var(--work-column-width)]')

      const unreadRow = document.querySelector<HTMLElement>('[data-timeline-id="activity:1"]')
      expect(unreadRow).not.toBeNull()
      await act(async () => {
        unreadRow?.click()
      })
      expect(markEntryRead).toHaveBeenCalledWith(unreadMentionEntry)
      const drawers = [...document.querySelectorAll<HTMLElement>('[data-slot="drawer-popup"]')]
      expect(drawers).toHaveLength(2)
      expect(drawers[0]?.dataset['drawerVariant']).toBe('activity')
      expect(drawers[1]?.dataset['drawerVariant']).toBe('inspector')
      expect(document.querySelectorAll('[data-slot="drawer-overlay"]')).toHaveLength(1)

      const teamTab = headerTabs[3]
      await act(async () => teamTab?.click())
      expect(teamTab?.getAttribute('aria-selected')).toBe('true')
      expect(document.body.textContent).toContain('A modifié statut en')
      expect(document.body.textContent).toContain('clos')
      expect(document.body.textContent).toContain('1 suivi')

      const followButton = document.querySelector<HTMLButtonElement>(
        '[data-slot="popover-trigger"]'
      )
      await act(async () => {
        followButton?.click()
        await new Promise((resolve) => window.setTimeout(resolve, 20))
      })
      const followAlice = document.querySelector<HTMLElement>('[aria-label="Suivre Alice"]')
      const followBob = document.querySelector<HTMLElement>('[aria-label="Suivre Bob"]')
      expect(followAlice).not.toBeNull()
      expect(followBob).not.toBeNull()
      await act(async () => followAlice?.click())
      expect(setShowOwnActivity).toHaveBeenCalledWith(false)
      await act(async () => followBob?.click())
      expect(setFollowedActivityAuthors).toHaveBeenCalledWith(['@bob'])
    } finally {
      await cleanup()
    }
  })

  test('shows a canonical missing state after the ticket skeleton settles', async () => {
    const { act, cleanup } = await renderPanel(
      {
        notificationsFeed: [unreadMentionEntry],
        unreadCount: 1,
        showOwnActivity: false,
        followedActivityAuthors: []
      },
      { getTickets: async () => ({ data: [] }) }
    )

    try {
      const row = document.querySelector<HTMLElement>('[data-timeline-id="activity:1"]')
      await act(async () => {
        row?.click()
        await new Promise((resolve) => window.setTimeout(resolve, 20))
      })
      expect(document.body.textContent).toContain('Dossier introuvable')
      expect(document.body.textContent).toContain('REC-1')
      expect(document.querySelector('[aria-label="Chargement du dossier"]')).toBeNull()
    } finally {
      await cleanup()
    }
  })

  test('leaves the ticket loading state when the dossier is found', async () => {
    const { act, cleanup } = await renderPanel(
      {
        notificationsFeed: [unreadMentionEntry],
        unreadCount: 1,
        showOwnActivity: false,
        followedActivityAuthors: []
      },
      {
        getTickets: async () => ({
          data: [
            {
              id_reclamation: 'REC-1',
              id_bail: 'BAIL-1',
              message_initial: 'Fuite'
            }
          ]
        })
      }
    )

    try {
      const row = document.querySelector<HTMLElement>('[data-timeline-id="activity:1"]')
      await act(async () => {
        await import('@/features/activity/components/activity-inspector-content')
        row?.click()
        await new Promise((resolve) => window.setTimeout(resolve, 20))
      })
      const inspector = document.querySelector('[data-drawer-variant="inspector"]')
      expect(inspector?.textContent).toContain('REC-1')
      expect(inspector?.textContent).not.toContain('Dossier introuvable')
    } finally {
      await cleanup()
    }
  })

  test('routes updates to ActivityReader instead of the Inspector', async () => {
    const markEntryRead = mock(async () => {})
    const updateEntry: FeedEntry = {
      kind: 'update',
      entry: {
        slug: 'desktop-alpha',
        title: 'Nouvelle version',
        date: '2026-10-10'
      },
      isRead: false
    }
    const { act, cleanup, rail } = await renderPanel({
      notificationsFeed: [updateEntry],
      unreadCount: 1,
      markEntryRead,
      showOwnActivity: false,
      followedActivityAuthors: []
    })

    try {
      const row = document.querySelector<HTMLElement>('[data-timeline-id="update:desktop-alpha"]')
      await act(async () => {
        row?.click()
      })
      expect(rail.open).toBe(false)
      expect(rail.readerTarget).toEqual({
        kind: 'update',
        slug: 'desktop-alpha',
        title: 'Nouvelle version',
        date: '2026-10-10'
      })
      expect(markEntryRead).toHaveBeenCalledWith(updateEntry)
      expect(document.querySelector('[data-drawer-variant="inspector"]')).toBeNull()
    } finally {
      await cleanup()
    }
  })

  test('uses the canonical serif voice for drawer Empty descriptions', async () => {
    const { cleanup } = await renderPanel({
      notificationsFeed: [],
      unreadCount: 0,
      showOwnActivity: false,
      followedActivityAuthors: []
    })

    try {
      expect(document.body.textContent).toContain('Tout est à jour.')
      const description = document.querySelector<HTMLElement>('[data-slot="empty-description"]')
      expect(description?.className).toContain('font-serif')
      expect(description?.className).toContain('text-base')
      expect(description?.className).toContain('leading-6')
    } finally {
      await cleanup()
    }
  })

  test('asks who to follow before showing an activity list', async () => {
    const setFollowedActivityAuthors = mock(async () => {})
    const { act, cleanup } = await renderPanel({
      notificationsFeed: [unreadMentionEntry],
      teamEntries: [teamChangeEntry],
      unreadCount: 1,
      showOwnActivity: false,
      followedActivityAuthors: [],
      setFollowedActivityAuthors
    })

    try {
      const teamTab = [
        ...document.querySelectorAll<HTMLElement>('[data-slot="drawer-header"] [role="tab"]')
      ][3]
      await act(async () => teamTab?.click())
      expect(document.body.textContent).toContain('Qui suivre')
      expect(document.body.textContent).not.toContain('a modifié statut')
      expect(document.querySelector('[data-slot="popover-trigger"]')).toBeNull()

      await act(async () => {
        document.querySelector<HTMLElement>('[aria-label="Suivre Bob"]')?.click()
      })
      expect(setFollowedActivityAuthors).toHaveBeenCalledWith(['@bob'])
    } finally {
      await cleanup()
    }
  })

  test('loads more notifications when the list sentinel intersects', async () => {
    let observerCallback: IntersectionObserverCallback | undefined
    const OriginalObserver = globalThis.IntersectionObserver
    globalThis.IntersectionObserver = class {
      constructor(callback: IntersectionObserverCallback) {
        observerCallback = callback
      }
      observe() {}
      unobserve() {}
      disconnect() {}
      takeRecords() {
        return []
      }
      root = null
      rootMargin = ''
      thresholds = []
    } as unknown as typeof IntersectionObserver

    const loadMoreNotifications = mock(async () => {})
    const { act, cleanup } = await renderPanel({
      notificationsFeed: [unreadMentionEntry],
      unreadCount: 1,
      showOwnActivity: true,
      followedActivityAuthors: [],
      loadMoreNotifications,
      hasMoreNotifications: true
    })

    try {
      expect(document.querySelector('[data-activity-list-sentinel]')).not.toBeNull()
      await act(async () => {
        observerCallback?.([{ isIntersecting: true } as IntersectionObserverEntry], {
          disconnect() {},
          observe() {},
          unobserve() {},
          takeRecords() {
            return []
          },
          root: null,
          rootMargin: '',
          scrollMargin: '',
          thresholds: []
        })
      })
      expect(loadMoreNotifications).toHaveBeenCalled()
    } finally {
      globalThis.IntersectionObserver = OriginalObserver
      await cleanup()
    }
  })

  test('montre la communication en ligne compacte et ouvre le dossier au clic', async () => {
    const emailRow = outboundRow(21)
    const { act, cleanup } = await renderPanel({
      teamEntries: [{ kind: 'activity', row: emailRow }],
      unreadCount: 0,
      showOwnActivity: true,
      followedActivityAuthors: []
    })

    try {
      const teamTab = [
        ...document.querySelectorAll<HTMLElement>('[data-slot="drawer-header"] [role="tab"]')
      ][3]
      await act(async () => teamTab?.click())
      expect(document.body.textContent).toContain('A envoyé un courriel dans')
      const activityRowEl = document.querySelector<HTMLElement>('[data-wf-row][role="button"]')
      expect(activityRowEl).not.toBeNull()
      await act(async () => {
        activityRowEl?.click()
      })
      expect([...document.querySelectorAll<HTMLElement>('[data-slot="drawer-popup"]')].length).toBe(
        2
      )
    } finally {
      await cleanup()
    }
  })

  test('keeps --work-column-width synced with Home two-column geometry in globals.css', async () => {
    const css = await Bun.file(new URL('../../globals.css', import.meta.url)).text()
    expect(css).toContain('--home-max-width: 80rem;')
    expect(css).toContain('--home-canvas-px: 2rem;')
    expect(css).toContain('--home-work-gap: 1rem;')
    expect(css).toMatch(/@media \(width >= 64rem\)\s*\{[\s\S]*--work-column-width:/)
    expect(css).toContain(
      '(min(var(--home-max-width), 100vw - var(--home-canvas-px) * 2) - var(--home-work-gap)) / 2'
    )
    expect(css).toMatch(/@media \(width >= 80rem\)\s*\{[\s\S]*--home-canvas-px:\s*3rem;/)
  })
})
