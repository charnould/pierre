import { lazy, Suspense, useCallback, useEffect, useRef, useState } from 'react'

import { ActivityScopeControls } from '@/features/activity/components/activity-scope-controls'
import { PersonalStream } from '@/features/activity/components/personal-stream'
import type { ActivityFeedApi } from '@/features/activity/hooks/use-activity-feed'
import { useActivityRailActions } from '@/features/activity/lib/activity-rail-context'
import { activityToTarget, type FeedEntry, openFeedEntry } from '@/features/activity/lib/feed-entry'
import { HomeDoor, type HomeDoorId } from '@/features/home/home-door'
import { HomePromptComposer } from '@/features/home/home-prompt-composer'
import { useFitTextSize } from '@/features/home/hooks/use-fit-text-size'
import { isPanelTabVisible, moduleIdForTab } from '@/shared/lib/tab-registry'
import type { Tab } from '@/shared/lib/tab-registry'
import type { TaskActivity } from '@/shared/types/activities'
import type { UserPrincipal } from '@/shared/types/users'

const ActivityTimelineList = lazy(() =>
  import('@/features/activity/components/activity-timeline-list').then((module) => ({
    default: module.ActivityTimelineList
  }))
)

const HOME_TILES = [
  'tickets',
  'repayment',
  'relocation',
  'insurance',
  'about',
  'bulk',
  'intake',
  'automations',
  'attributions',
  'ventes'
] as const satisfies readonly HomeDoorId[]

const HOME_GREETINGS = [
  'Bonjour,',
  'Ravi de vous voir,',
  'Content de vous revoir,',
  'Ravi de vous retrouver,',
  'Prêt à vous aider,',
  'À votre service,',
  'Hello,'
] as const

export function homeGreetings(agentName: string, preferredName: string | null = null): string[] {
  return [
    ...HOME_GREETINGS,
    `${agentName} est prêt à vous aider,`,
    `${agentName}, à votre service,`,
    `C’est ${agentName},`,
    `Ici ${agentName},`,
    ...(preferredName
      ? [
          `Bonjour ${preferredName},`,
          `Ravi de vous revoir, ${preferredName}.`,
          `À votre service, ${preferredName}.`
        ]
      : [])
  ]
}

const HOME_MOMENTS = [
  'aujourd’hui',
  'à présent',
  'maintenant',
  'à cet instant',
  'en ce moment'
] as const

const FOLIO_DATE_FORMATTER = new Intl.DateTimeFormat('fr-FR', {
  weekday: 'long',
  day: 'numeric',
  month: 'long'
})

function formatFolioDate(now = new Date()): string {
  const formatted = FOLIO_DATE_FORMATTER.format(now)
  return formatted.charAt(0).toUpperCase() + formatted.slice(1)
}

function pickOne<T>(items: readonly T[]): T {
  return items[Math.floor(Math.random() * items.length)]
}

type HomeViewProps = {
  hidden: boolean
  onNavigate: (tab: Tab) => void
  onSubmitPrompt: (text: string) => void
  url?: string
  chatOpen?: boolean
  configId: string | null
  onConfigId: (configId: string) => void
  agentName: string
  user: UserPrincipal
  feed: ActivityFeedApi
}

export function HomeView({
  hidden,
  onNavigate,
  onSubmitPrompt,
  url,
  chatOpen = false,
  configId,
  onConfigId,
  agentName,
  user,
  feed
}: HomeViewProps) {
  const { openContextTarget, openReader } = useActivityRailActions()
  const greetingRef = useRef<HTMLParagraphElement>(null)
  const promptLineRef = useRef<HTMLParagraphElement>(null)
  const greetingIdentity = useRef({ agentName, preferredName: user.preferredName })
  const [invite, setInvite] = useState(() => ({
    greeting: pickOne(homeGreetings(agentName, user.preferredName)),
    moment: pickOne(HOME_MOMENTS)
  }))
  const promptLine = `Que souhaitez-vous faire ${invite.moment} ?`
  const greetingSize = useFitTextSize(greetingRef, invite.greeting, { minPx: 24, maxPx: 48 })
  const promptLineSize = useFitTextSize(promptLineRef, promptLine, { minPx: 18, maxPx: 32 })

  const visibleTiles = HOME_TILES.filter((entry) => {
    if (!isPanelTabVisible(entry)) return false
    const moduleId = moduleIdForTab(entry)
    return moduleId === null || user.moduleIds.includes(moduleId)
  })

  useEffect(() => {
    const previous = greetingIdentity.current
    if (previous.agentName === agentName && previous.preferredName === user.preferredName) return
    greetingIdentity.current = { agentName, preferredName: user.preferredName }
    setInvite({
      greeting: pickOne(homeGreetings(agentName, user.preferredName)),
      moment: pickOne(HOME_MOMENTS)
    })
  }, [agentName, user.preferredName])

  const { markEntryRead, markEntryUnread } = feed

  const handleOpenEntry = useCallback(
    (entry: FeedEntry) => {
      openFeedEntry(entry, {
        openReader,
        openContextTarget,
        markEntryRead
      })
    },
    [markEntryRead, openContextTarget, openReader]
  )

  const handleOpenTask = useCallback(
    (task: TaskActivity, unreadEntry: FeedEntry | null) => {
      const target = activityToTarget(task)
      if (!target) return
      openContextTarget(target)
      if (unreadEntry) void markEntryRead(unreadEntry)
    },
    [markEntryRead, openContextTarget]
  )

  if (hidden) {
    return (
      <div
        data-tab-panel
        data-hidden=""
        aria-label="Accueil"
        className="bg-background absolute inset-0 hidden"
      />
    )
  }

  return (
    <div
      data-tab-panel
      aria-label="Accueil"
      className="bg-background absolute inset-0 flex min-h-0 flex-col overflow-y-auto px-8 py-6 xl:px-12"
    >
      <div className="mx-auto flex w-full max-w-6xl flex-col gap-6">
        <section className="grid grid-cols-4 items-stretch gap-3">
          <header className="col-span-2 flex min-w-0 flex-col gap-3 py-0.5 pe-4 xl:pe-6">
            <span className="text-muted-foreground text-xs leading-4 font-semibold tracking-wider uppercase">
              {formatFolioDate()}
            </span>
            <div className="flex min-w-0 flex-col">
              <p
                ref={greetingRef}
                style={greetingSize ? { fontSize: greetingSize } : undefined}
                className="overflow-hidden font-serif text-4xl leading-none tracking-tight whitespace-nowrap xl:text-5xl"
              >
                {invite.greeting}
              </p>
              <p
                ref={promptLineRef}
                style={promptLineSize ? { fontSize: promptLineSize } : undefined}
                className="text-muted-foreground overflow-hidden font-serif text-2xl leading-tight tracking-tight whitespace-nowrap xl:text-3xl"
              >
                {promptLine}
              </p>
            </div>
          </header>

          <HomePromptComposer
            url={url}
            concealed={chatOpen}
            agentName={agentName}
            chatbotIds={user.chatbotIds}
            configId={configId}
            onConfigId={onConfigId}
            onSubmitPrompt={onSubmitPrompt}
          />
        </section>

        <nav className="grid grid-cols-4 gap-3" aria-label="Métiers">
          {visibleTiles.map((entry) => (
            <HomeDoor
              key={entry}
              entry={entry}
              agentName={agentName}
              onOpen={() => onNavigate(entry)}
            />
          ))}
        </nav>

        <section className="flex items-start gap-6" aria-label="Travail personnel">
          <div className="min-w-0 flex-1">
            <PersonalStream
              feed={feed}
              userLogin={user.email}
              preview
              includeRead={false}
              showHeader
              onOpenEntry={handleOpenEntry}
              onOpenTask={handleOpenTask}
              onMarkUnread={(entry) => void markEntryUnread(entry)}
            />
          </div>

          <aside className="flex w-80 shrink-0 flex-col gap-3.5 xl:w-96" aria-label="Équipe">
            <div className="border-border flex h-10 items-center justify-between gap-3 border-b pb-2.5">
              <h2 className="font-serif text-2xl leading-7 font-normal tracking-tight">Équipe</h2>
              <ActivityScopeControls feed={feed} url={url} userLogin={user.email} />
            </div>
            <Suspense fallback={null}>
              <ActivityTimelineList
                entries={feed.teamEntries}
                emptyCopy={{
                  title: 'Aucune activité',
                  description: 'Aucune activité récente pour les personnes suivies.'
                }}
                compact
                preview
                register="quiet"
                fit
                onOpen={handleOpenEntry}
              />
            </Suspense>
          </aside>
        </section>
      </div>
    </div>
  )
}
