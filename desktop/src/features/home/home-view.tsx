import type { ChatBoot } from '@pierre/shared/chat'
import type { UserPrincipal } from '@pierre/shared/users'
import { useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react'

import { HomeWorkColumns } from '@/features/activity/components/work-feed'
import type { ActivityFeedApi } from '@/features/activity/hooks/use-activity-feed'
import { useActivityRailActions } from '@/features/activity/lib/activity-rail-context'
import { activityToTarget, openFeedEntry } from '@/features/activity/lib/feed-entry'
import { ChatComposer, DESKTOP_CHAT_PLACEHOLDER } from '@/features/chat/components/chat-composer'
import { ProfileSelector } from '@/features/chat/components/profile-selector'
import { HomeDoor } from '@/features/home/home-door'
import {
  instanceTimezone,
  moduleReady,
  subscribeCustomization
} from '@/shared/lib/instance-customization'
import { warnRenderer } from '@/shared/lib/renderer-log'
import { isPanelTabVisible, type Tab, TAB_REGISTRY } from '@/shared/lib/tab-registry'

const MOMENTS = ['aujourd’hui', 'à présent', 'maintenant', 'à cet instant', 'en ce moment'] as const
const DATE_OPTS = { weekday: 'long', day: 'numeric', month: 'long' } as const
function pick<T>(a: readonly T[]): T {
  return a[Math.floor(Math.random() * a.length)]!
}
function preload() {
  return void import('@/features/chat/chat-window')
}
function noop() {}
const EMPTY: never[] = []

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

function useFitText(text: string, min: number, max: number) {
  const ref = useRef<HTMLParagraphElement>(null)
  const [size, setSize] = useState<number | null>(null)
  useLayoutEffect(() => {
    const el = ref.current
    if (!el) return
    const target = el
    let live = true
    function fit() {
      if (!live || target.clientWidth <= 0) return
      const prev = target.style.fontSize
      target.style.fontSize = `${max}px`
      let n = max
      if (target.scrollWidth > target.clientWidth) {
        n = Math.max(min, Math.floor((max * target.clientWidth) / target.scrollWidth))
        target.style.fontSize = `${n}px`
        while (n > min && target.scrollWidth > target.clientWidth)
          target.style.fontSize = `${--n}px`
      }
      target.style.fontSize = prev
      setSize((c) => (c === n ? c : n))
    }
    fit()
    const obs = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(fit) : null
    obs?.observe(el)
    void document.fonts?.ready?.then(fit)
    return () => ((live = false), obs?.disconnect())
  }, [max, min, text])
  return [ref, size] as const
}

export function HomeView(p: {
  hidden: boolean
  onNavigate: (tab: Tab) => void
  onSubmitPrompt: (text: string) => void
  url?: string
  chatOpen?: boolean
  configId: string | null
  onConfigId: (id: string) => void
  agentName: string
  user: UserPrincipal
  feed: ActivityFeedApi
}) {
  const { openContextTarget, openReader } = useActivityRailActions()
  const [boot, setBoot] = useState<ChatBoot | null>(null)
  const ready = useSyncExternalStore(subscribeCustomization, () => moduleReady('chatbot'))
  const accessSignature = `${p.user.isAdministrator ? '1' : '0'}:${p.user.profileId ?? ''}:${p.user.moduleIds.join(',')}`
  useEffect(() => {
    if (p.hidden || !p.url || !window.api?.getChatBoot) return
    let live = true
    void window.api.getChatBoot({ url: p.url }).then(
      (d) => live && setBoot(d ?? null),
      (e) => live && warnRenderer('HomePromptComposer.boot', e)
    )
    return () => void (live = false)
  }, [accessSignature, ready, p.hidden, p.url])
  const [greeting, prompt] = useMemo(
    () => [
      pick(homeGreetings(p.agentName, p.user.preferredName)),
      `Que souhaitez-vous faire ${pick(MOMENTS)} ?`
    ],
    [p.agentName, p.user.preferredName]
  )
  const [greetingRef, greetingSize] = useFitText(greeting, 24, 48)
  const [promptRef, promptSize] = useFitText(prompt, 18, 32)
  const tiles = TAB_REGISTRY.flatMap((e) =>
    e.navGroup === 'panel' && isPanelTabVisible(e.id) && p.user.moduleIds.includes(e.moduleId)
      ? [e.id]
      : []
  )
  const { markEntryRead } = p.feed
  return (
    <div
      data-tab-panel
      data-hidden={p.hidden ? '' : undefined}
      aria-label="Accueil"
      className={
        p.hidden
          ? 'bg-background absolute inset-0 hidden'
          : 'bg-background absolute inset-0 flex min-h-0 flex-col overflow-y-auto px-8 py-6 xl:px-12'
      }
    >
      {!p.hidden && (
        <div className="mx-auto flex w-full max-w-7xl flex-col gap-6">
          <section className="grid grid-cols-4 items-stretch gap-3">
            <header className="col-span-2 flex min-w-0 flex-col gap-3 py-0.5 pe-4 xl:pe-6">
              <span className="text-muted-foreground text-xs leading-4 font-semibold tracking-wider uppercase">
                {new Date()
                  .toLocaleDateString('fr-FR', { ...DATE_OPTS, timeZone: instanceTimezone() })
                  .replace(/^./, (c) => c.toUpperCase())}
              </span>
              <div className="flex min-w-0 flex-col">
                <p
                  ref={greetingRef}
                  style={greetingSize ? { fontSize: greetingSize } : undefined}
                  className="overflow-hidden font-serif text-4xl leading-none tracking-tight whitespace-nowrap xl:text-5xl"
                >
                  {greeting}
                </p>
                <p
                  ref={promptRef}
                  style={promptSize ? { fontSize: promptSize } : undefined}
                  className="text-muted-foreground overflow-hidden font-serif text-2xl leading-tight tracking-tight whitespace-nowrap xl:text-3xl"
                >
                  {prompt}
                </p>
              </div>
            </header>
            <div
              data-slot="home-composer"
              aria-hidden={p.chatOpen || undefined}
              className={
                p.chatOpen
                  ? 'pointer-events-none invisible relative col-span-2 min-w-0'
                  : 'relative col-span-2 min-w-0'
              }
              onPointerEnter={preload}
              onFocusCapture={preload}
            >
              <div className="absolute inset-x-0 top-0 z-10 flex min-h-full flex-col">
                <ChatComposer
                  appearance="form"
                  className="flex-1"
                  status="ready"
                  files={EMPTY}
                  previewUrls={EMPTY}
                  fileErrors={EMPTY}
                  dropActive={false}
                  placeholder={DESKTOP_CHAT_PLACEHOLDER}
                  composerAccessory={
                    boot && (
                      <ProfileSelector
                        configs={boot.displayableConfigs}
                        activeId={p.configId ?? boot.configId ?? ''}
                        agentName={p.agentName}
                        onSelect={p.onConfigId}
                      />
                    )
                  }
                  onSend={(text) => p.onSubmitPrompt(text)}
                  onRemoveFile={noop}
                  onFilesSent={noop}
                  onStop={noop}
                />
              </div>
            </div>
          </section>
          <nav className="grid grid-cols-4 gap-3" aria-label="Métiers">
            {tiles.map((e) => (
              <HomeDoor key={e} entry={e} agentName={p.agentName} onOpen={() => p.onNavigate(e)} />
            ))}
          </nav>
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
