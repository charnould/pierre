import { afterAll, beforeAll, describe, expect, mock, test } from 'bun:test'

import { installDesktopTestDom } from '@test/dom-harness'

import type { ActivityFeedApi } from '@/features/activity/hooks/use-activity-feed'
import type { FeedEntry } from '@/features/activity/lib/feed-entry'
import type { ReaderTarget } from '@/features/activity/lib/reader-target'
import { localTodayIso } from '@/shared/lib/timeline/activity-notification-date'
import type { ActivityListItem, TaskActivity } from '@/shared/types/activities'
import type { UserPrincipal } from '@/shared/types/users'

const resolvedUiSettings = { mascot: { shape: 'galet', color: '#5b8c5a' } }

let realUiSettingsContext: Record<string, unknown>
let restoreDom: (() => void) | undefined

beforeAll(async () => {
  realUiSettingsContext = { ...(await import('@/contexts/ui-settings-context')) }
  await mock.module('@/contexts/ui-settings-context', () => ({
    ...realUiSettingsContext,
    useUiSettings: () => ({ settings: resolvedUiSettings }),
    useResolvedUiSettings: () => resolvedUiSettings
  }))
  restoreDom = installDesktopTestDom()
})

afterAll(async () => {
  await mock.module('@/contexts/ui-settings-context', () => realUiSettingsContext)
  restoreDom?.()
})

function addDaysIso(days: number): string {
  const date = new Date()
  date.setDate(date.getDate() + days)
  return localTodayIso(date)
}

function openTask(title: string, dueDate = localTodayIso(), id = 11): TaskActivity {
  return {
    id,
    threadId: null,
    module: 'impayes',
    type: 'tache',
    targetRef: 'LOC-1',
    id_bail: 'LOC-1',
    id_lot: null,
    id_reclamation: null,
    id_client: null,
    occurredAt: '2026-09-17T08:00:00Z',
    updatedAt: null,
    author: '@bob',
    updatedBy: null,
    dueOn: dueDate,
    channel: null,
    recipient: null,
    status: 'ouvert',
    subject: title,
    content: null,
    details: { assignes: ['@alice'] },
    mentions: [{ actor: '@alice', role: 'assignation' }],
    idempotencyKey: null,
    externalId: null
  }
}

const user: UserPrincipal = {
  email: 'alice@exemple.fr',
  isAdministrator: false,
  moduleIds: ['tickets', 'repayment', 'relocation', 'insurance'],
  chatbotIds: ['default'],
  preferredName: null
}

function followedActivity(): FeedEntry {
  const row: ActivityListItem = {
    id: 42,
    threadId: null,
    module: 'impayes',
    type: 'note',
    targetRef: 'LOC-1',
    id_bail: 'LOC-1',
    id_lot: null,
    id_reclamation: null,
    id_client: null,
    occurredAt: '2026-09-17T10:00:00Z',
    updatedAt: null,
    author: '@bob',
    updatedBy: null,
    dueOn: null,
    channel: null,
    recipient: null,
    status: null,
    subject: null,
    content: 'A noté un appel',
    details: null,
    mentions: [],
    idempotencyKey: null,
    externalId: null,
    my: null,
    read: true,
    reaction: null,
    reactions: {}
  }
  return { kind: 'activity', row }
}

function feedStub(overrides?: Partial<ActivityFeedApi>): ActivityFeedApi {
  return {
    notificationsFeed: [],
    teamEntries: [],
    tasksMine: [],
    tasksDelegated: [],
    unreadCount: 0,
    completeTask: async () => true,
    markEntryRead: async () => {},
    markEntryUnread: async () => {},
    markAllRead: async () => {},
    showOwnActivity: false,
    followedActivityAuthors: [],
    showRead: false,
    setShowRead: () => {},
    loadMoreNotifications: async () => {},
    loadMoreActivities: async () => {},
    loadMoreTasksMine: async () => {},
    loadMoreTasksDelegated: async () => {},
    hasMoreNotifications: false,
    hasMoreActivities: false,
    hasMoreTasksMine: false,
    hasMoreTasksDelegated: false,
    setShowOwnActivity: async () => {},
    setFollowedActivityAuthors: async () => {},
    toggleBoost: async () => null,
    getBoost: () => undefined,
    createActivity: async () => null,
    rows: [],
    refresh: async () => {},
    notifications: {} as ActivityFeedApi['notifications'],
    ...overrides
  }
}

async function renderHome(options?: {
  feed?: ActivityFeedApi
  user?: UserPrincipal
  url?: string
  chatOpen?: boolean
  configId?: string | null
  onConfigId?: (configId: string) => void
  onNavigate?: (tab: string) => void
  onSubmitPrompt?: (text: string) => void
}) {
  const { act, useEffect } = await import('react')
  const { createRoot } = await import('react-dom/client')
  const { TooltipProvider } = await import('@/shared/components/ui/tooltip')
  const { HomeView } = await import('./home-view')
  const { ActivityRailProvider, useActivityRailPanel } =
    await import('@/features/activity/lib/activity-rail-context')

  const rail: {
    open: boolean
    railTab: string
    readerTarget: ReaderTarget | null
  } = { open: false, railTab: 'personal', readerTarget: null }
  function Probe() {
    const { open, railTab, readerTarget } = useActivityRailPanel()
    useEffect(() => {
      rail.open = open
      rail.railTab = railTab
      rail.readerTarget = readerTarget
    }, [open, railTab, readerTarget])
    return null
  }

  const container = document.createElement('div')
  document.body.append(container)
  const root = createRoot(container)
  await act(async () => {
    root.render(
      <TooltipProvider>
        <ActivityRailProvider>
          <Probe />
          <HomeView
            hidden={false}
            onNavigate={options?.onNavigate ?? (() => {})}
            onSubmitPrompt={options?.onSubmitPrompt ?? (() => {})}
            url={options?.url}
            chatOpen={options?.chatOpen}
            configId={options?.configId ?? null}
            onConfigId={options?.onConfigId ?? (() => {})}
            agentName="Pierre"
            user={options?.user ?? user}
            feed={options?.feed ?? feedStub()}
          />
        </ActivityRailProvider>
      </TooltipProvider>
    )
  })
  await act(async () => {
    await import('@/features/activity/components/activity-timeline-list')
  })

  return {
    act,
    rail,
    cleanup: async () => {
      await act(async () => root.unmount())
      container.remove()
    }
  }
}

describe('HomeView', () => {
  test('renders the editorial header, composer, landscape métier doors, Mon fil and quiet Équipe', async () => {
    const { homeGreetings } = await import('./home-view')
    const { doorHint } = await import('./home-door')
    const { DESKTOP_CHAT_PLACEHOLDER } = await import('@/features/chat/components/chat-composer')
    const { cleanup } = await renderHome()
    try {
      const panel = document.querySelector<HTMLElement>('[data-tab-panel][aria-label="Accueil"]')
      expect(panel?.className.split(/\s+/)).toContain('flex')
      expect(panel?.className.split(/\s+/)).toContain('bg-background')
      expect(panel?.hasAttribute('data-timeline-canvas')).toBe(false)
      expect(panel?.className).not.toContain('transition-')

      const header = document.querySelector('header')
      expect(header?.className).toContain('gap-3')
      const lines = [...(header?.querySelectorAll('p') ?? [])]
      expect(lines).toHaveLength(2)
      const greetings = homeGreetings('Pierre')
      expect(greetings).toContain('Pierre est prêt à vous aider,')
      expect(greetings).toContain(lines[0]?.textContent)
      expect(homeGreetings('Pierre', 'Alice')).toContain('Bonjour Alice,')
      expect(lines[0]?.className).toContain('font-serif')
      expect(
        ['aujourd’hui', 'à présent', 'maintenant', 'à cet instant', 'en ce moment'].some(
          (moment) => lines[1]?.textContent === `Que souhaitez-vous faire ${moment} ?`
        )
      ).toBe(true)
      expect(lines[1]?.className).toContain('font-serif')

      const composer = document.querySelector('[data-slot="home-composer"]')
      expect(composer?.className).toContain('relative')
      expect(composer?.className).toContain('col-span-2')
      expect(composer?.parentElement?.className).toContain('items-stretch')
      const overlay = composer?.firstElementChild
      expect(overlay?.className).toContain('absolute')
      expect(overlay?.className).toContain('z-10')
      expect(overlay?.className).toContain('min-h-full')
      expect(composer?.querySelector('[data-slot="input-group"]')?.className).toContain('flex-1')
      const textarea = composer?.querySelector('textarea')
      expect(textarea?.getAttribute('placeholder')).toBe(DESKTOP_CHAT_PLACEHOLDER)
      expect(textarea?.className).not.toContain('field-sizing-fixed')
      expect(textarea?.className).toContain('field-sizing-content')

      const nav = document.querySelector('[aria-label="Métiers"]')
      expect(nav?.className).toContain('grid-cols-4')
      const door = nav?.querySelector<HTMLElement>('[data-door="repayment"]')
      expect(door?.tagName).toBe('BUTTON')
      expect(door?.className).toContain('bg-home-repayment')
      expect(door?.className).toContain('text-home-ink')
      expect(door?.className).toContain('min-h-28')
      expect(door?.firstElementChild?.tagName.toLowerCase()).toBe('svg')
      expect(door?.children).toHaveLength(3)
      expect(door?.children[1]?.textContent).toBe('Piloter les impayés')
      expect(doorHint('automations', 'Gustave')).toBe(
        'Définir quand et comment Gustave intervient sur vos dossiers et vos données.'
      )

      expect(document.body.textContent).toContain('Mon fil')
      expect(document.body.textContent).toContain('Équipe')
      expect(document.body.textContent).toContain('Tout est à jour.')
      const empties = [...document.querySelectorAll<HTMLElement>('[data-slot="empty"]')]
      expect(empties).toHaveLength(2)
      for (const empty of empties) {
        expect(empty.querySelector('[data-slot="empty-icon"] svg')).not.toBeNull()
        expect(empty.querySelector('[data-slot="empty-title"]')?.className).toContain('text-2xl')
        expect(empty.querySelector('[data-slot="empty-description"]')?.className).toContain(
          'text-base'
        )
        expect(empty.parentElement?.className).not.toContain('py-4')
      }
      expect(document.querySelector('[data-timeline-register="quiet"]')).toBeNull()
    } finally {
      await cleanup()
    }
  })

  test('submits a prompt from the home composer', async () => {
    const prompts: string[] = []
    const { act, cleanup } = await renderHome({
      onSubmitPrompt: (text) => prompts.push(text)
    })
    try {
      const textarea = document.querySelector<HTMLTextAreaElement>(
        '[data-slot="home-composer"] textarea'
      )!
      await act(async () => {
        Object.getOwnPropertyDescriptor(window.HTMLTextAreaElement.prototype, 'value')?.set?.call(
          textarea,
          '  Bonjour Pierre  '
        )
        textarea.dispatchEvent(new window.Event('input', { bubbles: true }))
      })
      const send = document.querySelector<HTMLButtonElement>('button[aria-label="Envoyer"]')
      await act(async () => send?.click())
      expect(prompts).toEqual(['Bonjour Pierre'])
      expect(textarea.value).toBe('')
    } finally {
      await cleanup()
    }
  })

  test('shows the Discuter profile selector on the home composer', async () => {
    const previous = window.api
    window.api = {
      getChatBoot: async () => ({
        convId: 'conv',
        configId: 'default',
        dataParam: '',
        greetings: [],
        disclaimer: null,
        examples: [],
        displayableConfigs: [
          { id: 'default', display: 'Pierre', isActive: true },
          { id: 'astreinte', display: "Agent d'astreinte", isActive: false }
        ],
        trace: 'none',
        attachments: false
      })
    } as unknown as typeof window.api
    const { act, cleanup } = await renderHome({ url: 'https://pierre.test' })
    try {
      await act(async () => {
        await Promise.resolve()
      })
      const selector = document.querySelector('[aria-label="Profil de Pierre"]')
      expect(selector).not.toBeNull()
      expect(selector?.textContent).toContain('Pierre')
      expect(document.querySelector('[data-slot="home-composer"]')?.contains(selector)).toBe(true)
    } finally {
      window.api = previous
      await cleanup()
    }
  })

  test('completes a personal task in one click from Mon fil without opening the drawer', async () => {
    const completeTask = mock(async () => true)
    const { act, cleanup } = await renderHome({
      feed: feedStub({
        tasksMine: [openTask('Relancer le locataire', addDaysIso(-2), 99)],
        completeTask
      })
    })
    try {
      expect(document.body.textContent).toContain('Relancer le locataire')
      expect(document.body.textContent).toContain('En retard · 2 j')
      const checkbox = document.querySelector<HTMLButtonElement>(
        'button[aria-label="Action à faire"]'
      )
      expect(checkbox).not.toBeNull()
      await act(async () => {
        checkbox?.click()
      })
      expect(completeTask).toHaveBeenCalledWith(99)
    } finally {
      await cleanup()
    }
  })

  test('opens an update entry from Mon fil and marks it read', async () => {
    const markEntryRead = mock(async () => {})
    const updateEntry: FeedEntry = {
      kind: 'update',
      entry: {
        slug: 'desktop-alpha',
        title: "Lancement de l'alpha de l'application Desktop",
        date: '2026-10-10'
      },
      isRead: false
    }
    const { act, cleanup, rail } = await renderHome({
      feed: feedStub({
        markEntryRead,
        notificationsFeed: [updateEntry]
      })
    })
    try {
      const row = document.querySelector<HTMLElement>('[data-timeline-id="update:desktop-alpha"]')
      expect(row).not.toBeNull()
      await act(async () => {
        row?.click()
      })
      expect(rail.readerTarget).toEqual({
        kind: 'update',
        slug: 'desktop-alpha',
        title: "Lancement de l'alpha de l'application Desktop",
        date: '2026-10-10'
      })
      expect(markEntryRead).toHaveBeenCalledWith(updateEntry)
    } finally {
      await cleanup()
    }
  })

  test('conceals the resting Home composer slot while the floating quick chat is open', async () => {
    const { cleanup } = await renderHome({ chatOpen: true })
    try {
      const slot = document.querySelector<HTMLElement>('[data-slot="home-composer"]')
      expect(slot?.className.split(/\s+/)).toContain('invisible')
      expect(slot?.className.split(/\s+/)).toContain('pointer-events-none')
      expect(slot?.getAttribute('aria-hidden')).toBe('true')
    } finally {
      await cleanup()
    }
  })

  test('renders team activities in the quiet register on the right column', async () => {
    const { cleanup } = await renderHome({
      feed: feedStub({
        teamEntries: [followedActivity()],
        followedActivityAuthors: ['@bob']
      })
    })
    try {
      expect(document.body.textContent).toContain('A noté un appel')
      expect(document.querySelector('[data-timeline-register="quiet"]')).not.toBeNull()
    } finally {
      await cleanup()
    }
  })
})
