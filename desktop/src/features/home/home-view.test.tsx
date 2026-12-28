import { afterAll, beforeAll, describe, expect, mock, test } from 'bun:test'

import type { ActivityListItem, TaskActivity } from '@pierre/shared/activities'
import type { UserPrincipal } from '@pierre/shared/users'
import { installDesktopTestDom } from '@test/dom-harness'

import type { ActivityFeedApi } from '@/features/activity/hooks/use-activity-feed'
import type { FeedEntry } from '@/features/activity/lib/feed-entry'
import type { ReaderTarget } from '@/features/activity/lib/reader-target'
import { localTodayIso } from '@/shared/lib/timeline/activity-notification-date'

const resolvedUiSettings = { mascot: { shape: 'galet', color: '#5b8c5a' } }

let realUiSettingsContext: Record<string, unknown>
let restoreDom: (() => void) | undefined

beforeAll(async () => {
  realUiSettingsContext = {
    ...(await import('@/contexts/ui-settings-context'))
  }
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
  const [year, month, day] = localTodayIso().split('-').map(Number)
  const utc = new Date(Date.UTC(year!, month! - 1, day! + days, 12))
  return `${utc.getUTCFullYear()}-${String(utc.getUTCMonth() + 1).padStart(2, '0')}-${String(utc.getUTCDate()).padStart(2, '0')}`
}

function openTask(
  title: string,
  dueDate = localTodayIso(),
  id = 11,
  overrides: Partial<TaskActivity> = {}
): TaskActivity {
  return {
    id,
    threadId: null,
    module: 'impayes',
    type: 'tache',
    targetRef: `LOC-${id}`,
    id_bail: `LOC-${id}`,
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
    externalId: null,
    ...overrides
  }
}

const user: UserPrincipal = {
  email: 'alice@exemple.fr',
  isAdministrator: false,
  moduleIds: ['tickets', 'repayment', 'relocation', 'insurance'],
  profileId: null,
  preferredName: null
}

function followedActivity(
  id = 42,
  author = '@bob',
  content = 'Appel gardien confirmé.'
): FeedEntry {
  const row: ActivityListItem = {
    id,
    threadId: null,
    module: 'impayes',
    type: 'note',
    targetRef: `LOC-${id}`,
    id_bail: `LOC-${id}`,
    id_lot: null,
    id_reclamation: null,
    id_client: null,
    occurredAt: '2026-09-17T10:00:00Z',
    updatedAt: null,
    author,
    updatedBy: null,
    dueOn: null,
    channel: null,
    recipient: null,
    status: null,
    subject: null,
    content,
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
  } = { open: false, railTab: 'notifications', readerTarget: null }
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
  test('renders the editorial header, composer, landscape métier doors, 3-tab actionable card, and permanent ambient Équipe card', async () => {
    const { homeGreetings } = await import('./home-view')
    const { doorHint } = await import('./home-door')
    const { DESKTOP_CHAT_PLACEHOLDER: desktopChatPlaceholder } =
      await import('@/features/chat/components/chat-composer')
    const { cleanup } = await renderHome()
    try {
      const panel = document.querySelector<HTMLElement>('[data-tab-panel][aria-label="Accueil"]')
      expect(panel?.className.split(/\s+/)).toContain('flex')
      expect(panel?.className.split(/\s+/)).toContain('bg-background')
      expect(panel?.hasAttribute('data-timeline-canvas')).toBe(false)
      expect(panel?.className).not.toContain('transition-')
      expect(panel?.firstElementChild?.className.split(/\s+/)).toContain('max-w-7xl')

      const header = document.querySelector('header')
      expect(header?.className).toContain('gap-3')
      const lines = [...(header?.querySelectorAll('p') ?? [])]
      expect(lines).toHaveLength(2)
      const greetings = homeGreetings('Pierre')
      expect(greetings).toContain('Pierre est prêt à vous aider,')
      expect(greetings).toContain(lines[0]?.textContent ?? '')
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
      expect(textarea?.getAttribute('placeholder')).toBe(desktopChatPlaceholder)
      expect(textarea?.className).not.toContain('field-sizing-fixed')
      expect(textarea?.className).toContain('field-sizing-content')

      const nav = document.querySelector('[aria-label="Métiers"]')
      expect(nav?.className).toContain('grid-cols-4')
      const door = nav?.querySelector<HTMLElement>('[data-door="repayment"]')
      expect(door?.tagName).toBe('BUTTON')
      expect(door?.className).toContain('home-door')
      expect(door?.className).toContain('text-home-ink')
      expect(door?.className).toContain('min-h-28')
      expect(door?.firstElementChild?.tagName.toLowerCase()).toBe('svg')
      expect(door?.children).toHaveLength(3)
      expect(door?.children[1]?.textContent).toBe('Piloter les impayés')
      expect(doorHint('automations', 'Gustave')).toBe(
        'Définir quand et comment Gustave intervient sur vos dossiers et vos données.'
      )

      const workFeed = document.querySelector<HTMLElement>('[data-work-feed="full"]')
      expect(workFeed).not.toBeNull()
      const leftCard = workFeed?.querySelector<HTMLElement>('section[aria-label="Mon travail"]')
      const rightCard = workFeed?.querySelector<HTMLElement>('section[aria-label="Équipe"]')
      expect(leftCard?.className).toContain('border')
      expect(leftCard?.className).toContain('rounded-md')
      expect(rightCard?.className).toContain('border')
      expect(rightCard?.className).toContain('rounded-md')
      expect(rightCard?.hasAttribute('data-wf-ambient')).toBe(true)

      const tabs = [...(workFeed?.querySelectorAll<HTMLElement>('[role="tab"]') ?? [])]
      expect(tabs.map((tab) => tab.textContent?.trim())).toEqual([
        'Notifications',
        'Todos',
        'Todos déléguées'
      ])
      expect(rightCard?.querySelector('[data-wf-card-title]')?.textContent).toBe('Équipe')
      expect(document.body.textContent).toContain('Tout est à jour.')
      const empties = [...document.querySelectorAll<HTMLElement>('[data-slot="empty"]')]
      expect(empties).toHaveLength(2)
      expect(empties[0]?.querySelector('[data-slot="empty-icon"] svg')).not.toBeNull()
      expect(empties[0]?.querySelector('[data-slot="empty-title"]')?.className).toContain(
        'text-2xl'
      )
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

  test('groups Todos by civil date with Horizon Line for overdue tasks and completes in one click without assigner PersonChip', async () => {
    const completeTask = mock(async () => true)
    const { act, cleanup } = await renderHome({
      feed: feedStub({
        tasksMine: [
          openTask('Relancer le locataire', addDaysIso(-2), 99, {
            content: 'Prévenir @bob lundi.'
          }),
          openTask('Préparer la commission', addDaysIso(2), 100)
        ],
        completeTask
      })
    })
    try {
      const tabs = [...document.querySelectorAll<HTMLElement>('[data-work-feed] [role="tab"]')]
      expect(tabs[1]?.textContent).toContain('Todos')
      expect(tabs[1]?.textContent).not.toContain('en retard')
      await act(async () => tabs[1]?.click())

      expect(document.querySelector('[data-wf-horizon]')?.textContent).toContain('Aujourd’hui')
      expect(document.querySelector('[data-wf-day-label="overdue"]')).not.toBeNull()
      expect(document.body.textContent).not.toContain('j retard')
      expect(document.body.textContent).toContain('Relancer le locataire')
      expect(document.body.textContent).toContain('Préparer la commission')

      // No assigner PersonChip in sentence line ("ma todo c'est ma todo"), only inline @mention inside note
      const sentenceLine = document.querySelector('[data-wf-sentence="todo"]')
      expect(sentenceLine?.querySelector('[data-wf-person]')).toBeNull()
      const noteMention = document.querySelector('[data-wf-note] [data-wf-person="compact"]')
      expect(noteMention?.lastElementChild?.textContent).toBe('Bob')

      const checkbox = document.querySelector<HTMLButtonElement>(
        'button[aria-label="Terminer la tâche"]'
      )
      expect(checkbox).not.toBeNull()
      await act(async () => {
        checkbox?.click()
      })
      expect(completeTask).toHaveBeenCalledWith(99)
      expect(document.body.textContent).toContain('Masquer terminées (1)')
      expect(document.querySelector('[data-wf-check="done"]')).not.toBeNull()
    } finally {
      await cleanup()
    }
  })

  test('filters Todos déléguées by collaborator and hides redundant PersonChip in 1-to-1 view', async () => {
    const { act, cleanup } = await renderHome({
      feed: feedStub({
        tasksDelegated: [
          openTask('Relancer chauffagiste', addDaysIso(-3), 201, {
            author: '@alice',
            details: { assignes: ['@claire'] }
          }),
          openTask('Envoyer courrier', addDaysIso(1), 202, {
            author: '@alice',
            details: { assignes: ['@bob'] }
          })
        ]
      })
    })
    try {
      const tabs = [...document.querySelectorAll<HTMLElement>('[data-work-feed] [role="tab"]')]
      expect(tabs[2]?.textContent).toContain('Todos déléguées')
      expect(tabs[2]?.textContent).not.toContain('en retard')
      await act(async () => tabs[2]?.click())

      const leftCard = document.querySelector<HTMLElement>('section[aria-label="Mon travail"]')!
      expect(leftCard.textContent).toContain('Relancer chauffagiste')
      expect(leftCard.textContent).toContain('Envoyer courrier')
      expect(leftCard.querySelectorAll('[data-wf-sentence="todo"] [data-wf-person]')).toHaveLength(
        2
      )

      const filterButtons = [
        ...leftCard.querySelectorAll<HTMLButtonElement>(
          '[aria-label="Filtrer par collaborateur"] button'
        )
      ]
      expect(filterButtons).toHaveLength(3)
      await act(async () => filterButtons[1]?.click())
      expect(leftCard.textContent).toContain('Relancer chauffagiste')
      expect(leftCard.textContent).not.toContain('Envoyer courrier')
      expect(leftCard.querySelectorAll('[data-wf-sentence="todo"] [data-wf-person]')).toHaveLength(
        0
      )
    } finally {
      await cleanup()
    }
  })

  test('opens an update entry from Notifications and marks it read, and supports per-row ✓ Lu', async () => {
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
      const luButton = document.querySelector<HTMLButtonElement>(
        'button[aria-label="Marquer comme lue"]'
      )
      expect(luButton).not.toBeNull()
      await act(async () => {
        luButton?.click()
      })
      expect(markEntryRead).toHaveBeenCalledWith(updateEntry)
      expect(rail.readerTarget).toBeNull()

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

  test('renders permanent Équipe stream grouped by civil day and actor with en-dash and 1-to-1 filter', async () => {
    const { act, cleanup } = await renderHome({
      feed: feedStub({
        teamEntries: [
          followedActivity(42, '@bob', 'Appel gardien confirmé.'),
          followedActivity(43, '@claire', 'Relance envoyée.')
        ],
        followedActivityAuthors: ['@claire', '@bob']
      })
    })
    try {
      const rightCard = document.querySelector<HTMLElement>('section[aria-label="Équipe"]')!
      expect(rightCard.textContent).toContain('Appel gardien confirmé.')
      expect(rightCard.textContent).toContain('Relance envoyée.')
      const dashes = [...rightCard.querySelectorAll<HTMLElement>('[data-wf-dash]')]
      expect(dashes.map((d) => d.textContent)).toEqual(['\u2013', '\u2013'])
      expect(rightCard.querySelectorAll('[data-wf-person]')).toHaveLength(2)

      // Filter to Claire (1-to-1 hides repeated PersonChip header)
      const filterButtons = [
        ...rightCard.querySelectorAll<HTMLButtonElement>(
          '[aria-label="Filtrer par collaborateur"] button'
        )
      ]
      expect(filterButtons).toHaveLength(3)
      await act(async () => filterButtons[1]?.click())
      expect(rightCard.textContent).toContain('Relance envoyée.')
      expect(rightCard.textContent).not.toContain('Appel gardien confirmé.')
      expect(rightCard.querySelectorAll('[data-wf-person]')).toHaveLength(0)
    } finally {
      await cleanup()
    }
  })

  test('resolves agent/automation authors as Pierre, hides UUID refs, and strips leading @viewer mention', async () => {
    const agentReport: FeedEntry = {
      kind: 'activity',
      row: {
        id: 501,
        threadId: null,
        module: 'automatisations',
        type: 'automatisation',
        targetRef: '01a2a66-e889-740f-b662-782327b5ad9b',
        id_bail: null,
        id_lot: null,
        id_reclamation: null,
        id_client: null,
        occurredAt: '2026-09-17T10:00:00Z',
        updatedAt: null,
        author: 'automatisation',
        updatedBy: null,
        dueOn: null,
        channel: null,
        recipient: null,
        status: null,
        subject: 'Rapport flash de prise d’astreinte',
        content: '<h1>Rapport</h1>',
        details: null,
        mentions: [],
        idempotencyKey: null,
        externalId: null,
        my: null,
        read: false,
        reaction: null,
        reactions: {}
      }
    }
    const mentionedNote: FeedEntry = {
      kind: 'activity',
      row: {
        id: 502,
        threadId: null,
        module: 'relocation',
        type: 'note',
        targetRef: 'LOT-0026',
        id_bail: null,
        id_lot: 'LOT-0026',
        id_reclamation: null,
        id_client: null,
        occurredAt: '2026-09-17T09:00:00Z',
        updatedAt: null,
        author: '@agent',
        updatedBy: null,
        dueOn: null,
        channel: null,
        recipient: null,
        status: null,
        subject: null,
        content: '@alice diagnostic plomb/amiante réceptionné conforme.',
        details: null,
        mentions: [{ actor: '@alice', role: 'mention' }],
        idempotencyKey: null,
        externalId: null,
        my: { actor: '@alice', role: 'mention' },
        read: false,
        reaction: null,
        reactions: {}
      }
    }

    const { cleanup } = await renderHome({
      feed: feedStub({ notificationsFeed: [agentReport, mentionedNote] })
    })
    try {
      const feedText = document.querySelector('[data-work-feed="full"]')?.textContent ?? ''
      expect(feedText).toContain('Rapport flash de prise d’astreinte')
      expect(feedText).toContain('Diagnostic plomb/amiante réceptionné conforme.')
      expect(feedText).toContain('Automatisations')
      expect(feedText).toContain('Pierre')
      expect(feedText).not.toContain('01a2a66-e889')
      expect(feedText).not.toContain('@alice')
      expect(feedText).not.toContain('Bot')
      const personChips = [...document.querySelectorAll<HTMLElement>('[data-wf-person]')]
      expect(personChips.map((chip) => chip.textContent?.trim())).toEqual(['Pierre', 'Pierre'])
      expect(document.querySelectorAll('[data-wf-dossier="solo"]')).toHaveLength(1)
      expect(document.querySelectorAll('[data-wf-item]')).toHaveLength(1)
    } finally {
      await cleanup()
    }
  })
})
