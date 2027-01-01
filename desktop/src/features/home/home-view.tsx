import type { UserPrincipal } from '@pierre/shared/users'
import { useMemo } from 'react'

import { HomeWorkColumns } from '@/features/activity/components/work-feed'
import type { ActivityFeedApi } from '@/features/activity/hooks/use-activity-feed'
import { useActivityRailActions } from '@/features/activity/lib/activity-rail-context'
import { activityToTarget, openFeedEntry } from '@/features/activity/lib/feed-entry'
import { HOME_DOORS, HomeDoor } from '@/features/home/home-door'
import { canAccessTab, type Tab } from '@/shared/lib/tab-registry'

const MOMENTS = ['aujourd’hui', 'à présent', 'maintenant', 'à cet instant', 'en ce moment'] as const
function pick<T>(a: readonly T[]): T {
  return a[Math.floor(Math.random() * a.length)]!
}

export function homeGreetings(name: string, pref: string | null = null): string[] {
  return [
    ...'Bonjour,|Ravi de vous voir,|Content de vous revoir,|Ravi de vous retrouver,|Prêt à vous aider,|À votre service,|Hello,'.split(
      '|'
    ),
    `${name} est prêt à vous aider,`,
    `${name}, à votre service,`,
    `C’est ${name},`,
    `Ici ${name},`,
    ...(pref
      ? [`Bonjour ${pref},`, `Ravi de vous revoir, ${pref}.`, `À votre service, ${pref}.`]
      : [])
  ]
}

export function HomeView(p: {
  hidden: boolean
  onNavigate: (tab: Tab) => void
  url?: string
  agentName: string
  user: UserPrincipal
  feed: ActivityFeedApi
}) {
  const { openContextTarget, openReader } = useActivityRailActions()
  const [greeting, prompt] = useMemo(
    () => [
      pick(homeGreetings(p.agentName, p.user.preferredName)),
      `Que souhaitez-vous faire ${pick(MOMENTS)} ?`
    ],
    [p.agentName, p.user.preferredName]
  )
  const doors = HOME_DOORS.filter((id) => canAccessTab(id, p.user))
  const { markEntryRead } = p.feed
  return (
    <div
      data-tab-panel
      aria-label="Accueil"
      className={
        p.hidden
          ? 'bg-background absolute inset-0 hidden'
          : 'bg-background absolute inset-0 flex min-h-0 flex-col overflow-y-auto px-8 py-6 xl:px-12'
      }
    >
      {!p.hidden && (
        <div className="mx-auto flex w-full max-w-7xl flex-col gap-6 pb-24">
          <header className="font-serif tracking-tight">
            <p className="truncate text-5xl leading-tight">{greeting}</p>
            <p className="text-muted-foreground truncate text-3xl leading-tight">{prompt}</p>
          </header>
          {doors.length > 0 && (
            <nav className="grid grid-cols-4 gap-3" aria-label="Métiers">
              {doors.map((id) => (
                <HomeDoor
                  key={id}
                  entry={id}
                  agentName={p.agentName}
                  onOpen={() => p.onNavigate(id)}
                />
              ))}
            </nav>
          )}
          <section aria-label="Espace de travail">
            <HomeWorkColumns
              feed={p.feed}
              url={p.url}
              userLogin={p.user.email}
              onOpenEntry={(e) =>
                openFeedEntry(e, {
                  openReader,
                  openContextTarget,
                  markEntryRead
                })
              }
              onOpenTask={(t, u) => {
                const target = activityToTarget(t)
                if (target) {
                  openContextTarget(target)
                  if (u) void markEntryRead(u)
                }
              }}
            />
          </section>
        </div>
      )}
    </div>
  )
}
