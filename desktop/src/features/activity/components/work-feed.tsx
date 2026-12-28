import { loginFromEmail, type TaskActivity } from '@pierre/shared/activities'
import { Activity, Check, CheckCircle2, ChevronDown, ChevronUp, Inbox, Users } from 'lucide-react'
import {
  type ComponentProps,
  Fragment,
  type KeyboardEvent,
  type PointerEvent,
  type ReactNode,
  useId,
  useRef,
  useState
} from 'react'

import { useAgentIdentity } from '@/contexts/agent-identity-context'
import { ActivityScopeControls } from '@/features/activity/components/activity-scope-controls'
import type { ActivityFeedApi } from '@/features/activity/hooks/use-activity-feed'
import * as fe from '@/features/activity/lib/feed-entry'
import * as wf from '@/features/activity/lib/work-feed-model'
import { ListSentinel } from '@/shared/components/list-sentinel'
import {
  actorDisplayName,
  TimelineActorAvatar
} from '@/shared/components/timeline/timeline-actor-avatar'
import { Button } from '@/shared/components/ui/button'
import { Checkbox } from '@/shared/components/ui/checkbox'
import {
  Empty,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle
} from '@/shared/components/ui/empty'
import { Field, FieldLabel } from '@/shared/components/ui/field'
import { Tabs, TabsList, TabsTrigger } from '@/shared/components/ui/tabs'
import { formatMentionDisplay, splitTextWithMentions } from '@/shared/lib/activities/mentions'
import { localTodayIso } from '@/shared/lib/timeline/activity-notification-date'
import {
  parseActivityAuthor,
  type ParsedActivityAuthor
} from '@/shared/lib/timeline/parse-activity-author'

function stopPtr(e: PointerEvent) {
  return e.stopPropagation()
}
function Btn({ size = 'xs', ...rest }: ComponentProps<typeof Button>) {
  return <Button type="button" variant="ghost" size={size} {...rest} />
}
function Meta({ n }: { n?: number }) {
  return n ? (
    <span data-wf-meta="" className="text-muted-foreground">
      {n}
    </span>
  ) : null
}

function actorName(a: ParsedActivityAuthor, agent: string) {
  return wf.isWorkFeedPierreKind(a.kind)
    ? agent
    : ((a.kind === 'user' || a.kind === 'unknown') && formatMentionDisplay(a.id || a.label)) ||
        actorDisplayName(a)
}

function PersonChip({ actor, compact }: { actor: ParsedActivityAuthor; compact?: boolean }) {
  const full = actorName(actor, useAgentIdentity().name)
  return (
    <span data-wf-person={compact ? 'compact' : ''} title={full}>
      <span aria-hidden className="inline-flex shrink-0">
        <TimelineActorAvatar actor={actor} size="xs" />
      </span>
      <span>{full}</span>
    </span>
  )
}

function DossierChip({ d }: { d: ReturnType<typeof wf.workFeedDossierRef> }) {
  return (
    <span
      data-wf-dossier={d.refCode ? '' : 'solo'}
      data-wf-mod={d.modKey}
      title={[d.moduleLabel, d.refCode].filter(Boolean).join(' · ')}
    >
      <span data-wf-dossier-mod="">{d.moduleLabel}</span>
      {d.refCode ? <span data-wf-dossier-ref="">{d.refCode}</span> : null}
    </span>
  )
}

function HorizonLine() {
  return (
    <div
      data-wf-horizon=""
      aria-label="Aujourd’hui"
      className="flex items-center gap-2 px-1.5 select-none"
    >
      <span className="bg-destructive size-1.5 shrink-0 rounded-full" aria-hidden />
      <span data-wf-horizon-rule="" aria-hidden />
      <span data-wf-horizon-label="">Aujourd’hui</span>
    </div>
  )
}

function FeedEmpty(p: { fit: boolean; icon: ReactNode; title: string; desc: string }) {
  return (
    <div className={p.fit ? undefined : 'flex min-h-0 flex-1 px-6'}>
      <Empty className={p.fit ? 'flex-none' : undefined}>
        <EmptyHeader>
          <EmptyMedia variant="icon">{p.icon}</EmptyMedia>
          <EmptyTitle>{p.title}</EmptyTitle>
          <EmptyDescription>{p.desc}</EmptyDescription>
        </EmptyHeader>
      </Empty>
    </div>
  )
}

function DaySection(p: {
  label: string
  tone?: string
  gap?: string
  action?: ReactNode
  children: ReactNode
}) {
  return (
    <section data-wf-day="" className={p.gap ?? 'flex flex-col gap-0.5'}>
      <div className="flex items-center justify-between gap-2 px-1.5 pb-0.5">
        <span data-wf-day-label={p.tone ?? ''}>{p.label}</span>
        {p.action}
      </div>
      {p.children}
    </section>
  )
}

function FeedRow(p: {
  onClick?: () => void
  note?: string | null
  indent?: 'check' | 'dash'
  clamped?: boolean
  err?: boolean
  read?: boolean
  done?: boolean
  tid?: string
  aid?: number
  children: ReactNode
}) {
  const { name } = useAgentIdentity()
  const lowAgent = name.trim().toLowerCase()
  const onKeyDown = p.onClick
    ? (e: KeyboardEvent<HTMLDivElement>) => {
        if (e.key !== 'Enter' && e.key !== ' ') return
        e.preventDefault()
        p.onClick?.()
      }
    : undefined
  return (
    <div
      data-wf-row=""
      data-interactive={p.onClick ? 'true' : undefined}
      data-with-note={p.note ? 'true' : undefined}
      data-read={p.read ? 'true' : undefined}
      data-done={p.done ? 'true' : undefined}
      data-timeline-id={p.tid}
      data-activity-id={p.aid}
      role={p.onClick ? 'button' : undefined}
      tabIndex={p.onClick ? 0 : undefined}
      onClick={p.onClick}
      onKeyDown={onKeyDown}
    >
      {p.children}
      {p.note ? (
        <div
          data-wf-note=""
          data-indent={p.indent}
          data-clamped={p.clamped ? 'true' : undefined}
          data-err={p.err ? 'true' : undefined}
        >
          {splitTextWithMentions(p.note).map((part, i) => {
            if (part.type !== 'mention') return <span key={i}>{part.value}</span>
            const low = part.value.trim().toLowerCase()
            const a: ParsedActivityAuthor =
              low === 'agent' || low === lowAgent
                ? { kind: 'agent', id: 'agent', label: name }
                : parseActivityAuthor(`@${part.value}`)
            return <PersonChip key={i} actor={a} compact />
          })}
        </div>
      ) : null}
    </div>
  )
}

function EntryRow(p: {
  entry: fe.FeedEntry
  ctx: 'notification' | 'team'
  viewer?: string
  onOpen: (e: fe.FeedEntry) => void
  onMarkRead?: (e: fe.FeedEntry) => void
  onMarkUnread?: (e: fe.FeedEntry) => void
}) {
  const s = wf.buildWorkFeedStatement(p.entry, {
    context: p.ctx,
    viewerLogin: p.viewer
  })
  const isNotif = p.ctx === 'notification'
  const read = isNotif ? fe.feedEntryIsRead(p.entry) : false
  const toggle = isNotif ? (read ? p.onMarkUnread : p.onMarkRead) : undefined
  const onClick = fe.canOpenFeedEntry(p.entry) ? () => p.onOpen(p.entry) : undefined
  const aid = p.entry.kind === 'activity' ? p.entry.row.id : undefined
  const cls = isNotif
    ? 'flex min-h-5 items-start justify-between gap-2'
    : 'flex min-h-5 items-start gap-1.5'
  function onBtn(e: React.MouseEvent) {
    e.stopPropagation()
    toggle?.(p.entry)
  }
  function partEl(pt: wf.WorkFeedPhrasePart, i: number) {
    return pt.kind === 'item' ? (
      <span key={i} data-wf-item={pt.error || s.isError ? 'err' : pt.strike ? 'strike' : ''}>
        {pt.label}
      </span>
    ) : pt.kind === 'person' ? (
      <PersonChip key={i} actor={pt.actor} />
    ) : pt.kind === 'emoji' ? (
      <span key={i} className="leading-none">
        {pt.emoji}
      </span>
    ) : (
      <span key={i} data-wf-serif="" data-err={s.isError ? 'true' : undefined}>
        {pt.text}
      </span>
    )
  }
  return (
    <FeedRow
      onClick={onClick}
      note={s.note}
      indent={isNotif ? undefined : 'dash'}
      clamped
      err={s.isError}
      read={isNotif ? read : undefined}
      tid={fe.feedEntryKey(p.entry)}
      aid={aid}
    >
      <div className={cls}>
        {!isNotif ? (
          <span data-wf-dash={s.isError ? 'err' : ''} aria-hidden>
            {'\u2013'}
          </span>
        ) : null}
        <div data-wf-sentence="">
          {isNotif ? <PersonChip actor={s.actor} /> : null}
          {s.parts.map(partEl)}
          <DossierChip d={s.dossier} />
        </div>
        {toggle ? (
          <Btn
            className="shrink-0"
            data-wf-read-btn=""
            aria-label={read ? 'Marquer comme non lue' : 'Marquer comme lue'}
            onPointerDown={stopPtr}
            onClick={onBtn}
          >
            {!read ? <Check data-icon="inline-start" aria-hidden /> : null}
            {read ? 'Non lu' : 'Lu'}
          </Btn>
        ) : null}
      </div>
    </FeedRow>
  )
}

function TodoRow(p: {
  mode: 'mine' | 'delegated' | 'done'
  task: TaskActivity
  viewer?: string
  hideAssignees?: boolean
  saving?: boolean
  onComplete?: () => void
  onActivate?: () => void
  tid?: string
}) {
  const note = p.mode === 'done' ? null : wf.cleanWorkFeedNote(p.task.content, p.viewer)
  const assignees = p.mode === 'delegated' && !p.hideAssignees ? p.task.details.assignes : []
  function onDone(e: React.MouseEvent) {
    e.stopPropagation()
    p.onComplete?.()
  }
  return (
    <FeedRow
      onClick={p.onActivate}
      note={note}
      indent="check"
      done={p.mode === 'done'}
      tid={p.tid}
      aid={p.task.id}
    >
      <div data-wf-sentence="todo" className="min-h-5">
        {p.mode === 'mine' ? (
          <Btn
            size="icon-xs"
            data-wf-check="open"
            disabled={p.saving || !p.onComplete}
            aria-label="Terminer la tâche"
            onPointerDown={stopPtr}
            onClick={onDone}
          >
            <span className="sr-only">Terminer</span>
          </Btn>
        ) : p.mode === 'done' ? (
          <span data-wf-check="done" aria-label="Tâche terminée">
            <Check className="size-3" strokeWidth={2.5} aria-hidden />
          </span>
        ) : (
          <span data-wf-check="muted" aria-hidden />
        )}
        <span data-wf-todo-title="">{p.task.subject}</span>
        <DossierChip d={wf.workFeedDossierRef(p.task)} />
        {assignees.map((r) => (
          <PersonChip key={r} actor={parseActivityAuthor(r)} />
        ))}
      </div>
    </FeedRow>
  )
}

function FilterBar(p: {
  items: readonly wf.WorkFeedCollaboratorSummary[]
  selected: string | null
  onSelect: (k: string | null) => void
  allCount?: number
  counts?: boolean
}) {
  const { name } = useAgentIdentity()
  if (p.items.length < 2) return null
  return (
    <div
      role="group"
      aria-label="Filtrer par collaborateur"
      className="flex flex-wrap items-center gap-1 px-1"
    >
      <Btn
        size="sm"
        data-wf-filter="all"
        data-active={p.selected === null ? 'true' : undefined}
        className="shrink-0"
        onClick={() => p.onSelect(null)}
      >
        <span>Tous</span>
        {p.counts ? <Meta n={p.allCount} /> : null}
      </Btn>
      {p.items.map((it) => {
        const active = p.selected === it.key
        const full = actorName(it.actor, name)
        const short =
          it.actor.kind === 'user' || it.actor.kind === 'unknown'
            ? full.split(/\s+/)[0] || full
            : full
        return (
          <Btn
            key={it.key}
            size="sm"
            data-wf-filter=""
            data-active={active ? 'true' : undefined}
            className="shrink-0"
            onClick={() => p.onSelect(active ? null : it.key)}
          >
            <span aria-hidden className="inline-flex shrink-0">
              <TimelineActorAvatar actor={it.actor} size="xs" />
            </span>
            <span>{short}</span>
            {p.counts ? <Meta n={it.totalCount} /> : null}
            {p.counts && (it.overdueCount ?? 0) > 0 ? (
              <span
                aria-label={`${it.overdueCount} en retard`}
                className="bg-destructive size-1.5 shrink-0 rounded-full"
              />
            ) : null}
          </Btn>
        )
      })}
    </div>
  )
}

function TodoStream(p: {
  list: wf.WorkFeedTaskDayList
  viewer: string
  hideAssignees?: boolean
  completingId: number | null
  onOpenTask: (t: TaskActivity, u: fe.FeedEntry | null) => void
  onComplete?: (t: TaskActivity) => void
}) {
  const split = p.list.hasOverdue ? p.list.days.findIndex((g) => !g.isOverdue) : -1
  return (
    <div className="flex flex-col gap-4">
      {p.list.days.map((g, i) => (
        <Fragment key={g.dayKey}>
          {p.list.hasOverdue && i === split ? <HorizonLine /> : null}
          <DaySection label={g.label} tone={g.isOverdue ? 'overdue' : g.isToday ? 'today' : ''}>
            {g.items.map((it) => (
              <TodoRow
                key={it.key}
                mode={it.isDelegated ? 'delegated' : 'mine'}
                task={it.row}
                viewer={p.viewer}
                hideAssignees={p.hideAssignees}
                saving={p.completingId === it.row.id}
                tid={it.key}
                onComplete={
                  !it.isDelegated && p.onComplete ? () => p.onComplete?.(it.row) : undefined
                }
                onActivate={() => p.onOpenTask(it.row, it.unreadEntry)}
              />
            ))}
          </DaySection>
        </Fragment>
      ))}
      {p.list.hasOverdue && split === -1 ? <HorizonLine /> : null}
    </div>
  )
}

export function WorkFeedTeamList(p: {
  feed: ActivityFeedApi
  userLogin: string
  compact?: boolean
  fit?: boolean
  onOpen: (e: fe.FeedEntry) => void
  loadMoreEnabled?: boolean
}) {
  const [selected, setSelected] = useState<string | null>(null)
  const scrollRef = useRef<HTMLDivElement>(null)
  const viewer = loginFromEmail(p.userLogin)
  const team = wf.buildTeamFeedData({
    entries: p.feed.teamEntries,
    todayIso: localTodayIso(),
    followedAuthors: p.feed.followedActivityAuthors,
    ownAuthor: p.feed.showOwnActivity && viewer ? `@${viewer}` : null,
    selectedActorKey: selected
  })
  const active = team.filterActors.some((i) => i.key === selected) ? selected : null
  function rows(list: readonly fe.FeedEntry[]) {
    return (
      <div className="flex flex-col gap-0.5">
        {list.map((e) => (
          <EntryRow
            key={fe.feedEntryKey(e)}
            entry={e}
            ctx="team"
            viewer={viewer}
            onOpen={p.onOpen}
          />
        ))}
      </div>
    )
  }
  const cls = p.fit ? 'overflow-visible' : 'scroll-fade min-h-0 flex-1 overflow-y-auto'
  return (
    <div
      ref={scrollRef}
      data-work-feed={p.fit ? undefined : p.compact ? 'compact' : 'full'}
      className={cls}
    >
      {!p.feed.teamEntries.length ? (
        <FeedEmpty
          fit={Boolean(p.fit)}
          icon={<Activity />}
          title="Aucune activité"
          desc="Aucune activité récente pour les personnes suivies."
        />
      ) : (
        <div className="flex flex-col gap-4 px-2.5 pt-3 pb-4">
          <FilterBar items={team.filterActors} selected={active} onSelect={setSelected} />
          {team.days.map((day) => (
            <DaySection
              key={day.dayKey}
              label={day.label}
              gap={active ? 'flex flex-col gap-0.5' : 'flex flex-col gap-1.5'}
            >
              {active ? (
                rows(day.items)
              ) : (
                <div className="flex flex-col gap-3">
                  {day.blocks.map((b) => (
                    <div key={b.actorKey} className="flex flex-col gap-0.5">
                      <div className="flex items-center px-1.5 pb-0.5">
                        <PersonChip actor={b.actor} />
                      </div>
                      {rows(b.items)}
                    </div>
                  ))}
                </div>
              )}
            </DaySection>
          ))}
          {!p.fit ? (
            <ListSentinel
              enabled={Boolean(p.loadMoreEnabled && p.feed.hasMoreActivities)}
              onVisible={p.feed.loadMoreActivities}
              rootRef={scrollRef}
            />
          ) : null}
        </div>
      )}
    </div>
  )
}

const EMPTY_BY_TAB: Record<wf.WorkFeedTab, [typeof Inbox, string, string]> = {
  notifications: [Inbox, 'Tout est à jour.', 'Aucune notification en attente.'],
  mine: [CheckCircle2, 'Aucune todo en cours', 'Vous n’avez aucune tâche ouverte assignée.'],
  delegated: [Users, 'Aucune todo déléguée', 'Aucune tâche ouverte confiée à un collaborateur.']
}

export function WorkFeed(p: {
  feed: ActivityFeedApi
  userLogin: string
  card?: boolean
  tab?: wf.WorkFeedTab
  onOpenEntry: (e: fe.FeedEntry) => void
  onOpenTask: (t: TaskActivity, u: fe.FeedEntry | null) => void
  loadMoreEnabled?: boolean
}) {
  const [innerTab, setInnerTab] = useState<wf.WorkFeedTab>('notifications')
  const tab = p.tab ?? innerTab
  const [collab, setCollab] = useState<string | null>(null)
  const [done, setDone] = useState<TaskActivity[]>([])
  const [showDone, setShowDone] = useState(true)
  const [completingId, setCompletingId] = useState<number | null>(null)
  const showReadId = useId()
  const scrollRef = useRef<HTMLDivElement>(null)
  const todayIso = localTodayIso()
  const viewer = loginFromEmail(p.userLogin)
  const fit = Boolean(p.card)
  const data = wf.buildWorkFeedData({
    notifications: p.feed.notificationsFeed,
    tasksMine: p.feed.tasksMine,
    tasksDelegated: p.feed.tasksDelegated,
    todayIso,
    includeRead: fit ? false : p.feed.showRead
  })
  const activeCollab = data.delegatedCollaborators.some((c) => c.key === collab) ? collab : null

  async function complete(task: TaskActivity) {
    setCompletingId(task.id)
    try {
      if (await p.feed.completeTask(task.id)) {
        setDone((prev) => (prev.some((e) => e.id === task.id) ? prev : [task, ...prev]))
        setShowDone(true)
      }
    } finally {
      setCompletingId((cur) => (cur === task.id ? null : cur))
    }
  }

  const tabs: Array<[wf.WorkFeedTab, string, number]> = [
    ['notifications', 'Notifications', data.unreadNotificationCount],
    ['mine', 'Todos', data.mine.totalCount],
    ['delegated', 'Todos déléguées', data.delegatedItems.length]
  ]
  const tabsEl = (
    <Tabs
      value={tab}
      onValueChange={(v) => setInnerTab(v as wf.WorkFeedTab)}
      className={fit ? 'w-fit' : 'w-full'}
    >
      <TabsList
        variant="default"
        aria-label={fit ? 'Mon travail' : 'Mon fil'}
        className={fit ? undefined : 'w-full'}
      >
        {tabs.map(([val, lbl, n]) => (
          <TabsTrigger key={val} value={val}>
            <span>{lbl}</span>
            <Meta n={n} />
          </TabsTrigger>
        ))}
      </TabsList>
    </Tabs>
  )

  let content: ReactNode = null
  if (tab === 'notifications' && data.notificationDays.length) {
    const onUnread = fit ? undefined : (x: fe.FeedEntry) => void p.feed.markEntryUnread(x)
    content = (
      <>
        <div className="flex flex-col gap-4">
          {data.notificationDays.map((g) => (
            <DaySection
              key={g.dayKey}
              label={g.label}
              action={
                g.unreadItems.length ? (
                  <Btn
                    data-wf-day-read=""
                    aria-label={`Marquer ${g.label} comme lu`}
                    onClick={() => g.unreadItems.forEach((e) => void p.feed.markEntryRead(e))}
                  >
                    Tout lu
                  </Btn>
                ) : null
              }
            >
              {g.items.map((e) => (
                <EntryRow
                  key={fe.feedEntryKey(e)}
                  entry={e}
                  ctx="notification"
                  viewer={viewer}
                  onOpen={p.onOpenEntry}
                  onMarkRead={(x) => void p.feed.markEntryRead(x)}
                  onMarkUnread={onUnread}
                />
              ))}
            </DaySection>
          ))}
        </div>
        {!fit ? (
          <ListSentinel
            enabled={Boolean(p.loadMoreEnabled && p.feed.hasMoreNotifications)}
            onVisible={p.feed.loadMoreNotifications}
            rootRef={scrollRef}
          />
        ) : null}
      </>
    )
  } else if (tab === 'mine' && (data.mine.totalCount || done.length)) {
    const DoneIcon = showDone ? ChevronUp : ChevronDown
    content = (
      <>
        <TodoStream
          list={data.mine}
          viewer={viewer}
          completingId={completingId}
          onOpenTask={p.onOpenTask}
          onComplete={(t) => void complete(t)}
        />
        {done.length ? (
          <section aria-label="Terminées" className="flex flex-col gap-0.5">
            <Btn data-wf-done-toggle="" className="w-fit" onClick={() => setShowDone((v) => !v)}>
              <DoneIcon data-icon="inline-start" aria-hidden />
              {`${showDone ? 'Masquer' : 'Afficher'} terminées (${done.length})`}
            </Btn>
            {showDone
              ? done.map((t) => (
                  <TodoRow
                    key={`done:${t.id}`}
                    mode="done"
                    task={t}
                    tid={`task:done:${t.id}`}
                    onActivate={() => p.onOpenTask(t, null)}
                  />
                ))
              : null}
          </section>
        ) : null}
      </>
    )
  } else if (tab === 'delegated' && data.delegatedItems.length) {
    content = (
      <>
        <FilterBar
          items={data.delegatedCollaborators}
          selected={activeCollab}
          onSelect={setCollab}
          allCount={data.delegatedItems.length}
          counts
        />
        <TodoStream
          list={wf.filterDelegatedTasksByCollaborator(data.delegatedItems, activeCollab, todayIso)}
          viewer={viewer}
          hideAssignees={activeCollab !== null}
          completingId={null}
          onOpenTask={p.onOpenTask}
        />
      </>
    )
  }

  const [EmptyIcon, eTitle, eDesc] = EMPTY_BY_TAB[tab]
  const body = content ? (
    <div className="flex flex-col gap-4 px-2.5 pt-3 pb-4">{content}</div>
  ) : (
    <FeedEmpty fit={fit} icon={<EmptyIcon />} title={eTitle} desc={eDesc} />
  )
  const showAll =
    tab === 'notifications' &&
    (fit ? data.unreadNotificationCount > 0 || p.feed.unreadCount > 0 : p.feed.unreadCount > 0)
  const markAll = showAll ? (
    <Btn
      size="sm"
      className={fit ? 'shrink-0' : 'ms-auto shrink-0'}
      onClick={() => void p.feed.markAllRead()}
    >
      Tout lu
    </Btn>
  ) : null

  return fit ? (
    <section
      aria-label="Mon travail"
      className="bg-background border-border flex min-w-0 flex-col overflow-hidden rounded-md border"
    >
      <div className="border-border flex h-11 items-center justify-between gap-2 border-b px-3">
        {tabsEl}
        {markAll}
      </div>
      {body}
    </section>
  ) : (
    <div data-work-feed="compact" className="flex min-h-0 flex-1 flex-col overflow-hidden">
      {!p.tab || tab === 'notifications' ? (
        <div className="no-drag flex shrink-0 flex-col gap-2.5 px-6 pb-3" onPointerDown={stopPtr}>
          {p.tab ? null : tabsEl}
          {tab === 'notifications' ? (
            <div className="flex items-center gap-2">
              <Field orientation="horizontal" className="w-fit">
                <Checkbox
                  id={showReadId}
                  checked={p.feed.showRead}
                  onCheckedChange={(c) => p.feed.setShowRead(c)}
                />
                <FieldLabel htmlFor={showReadId}>Afficher les lues</FieldLabel>
              </Field>
              {markAll}
            </div>
          ) : null}
        </div>
      ) : null}
      <div ref={scrollRef} className="scroll-fade min-h-0 flex-1 overflow-y-auto">
        {body}
      </div>
    </div>
  )
}

export function HomeWorkColumns(p: {
  feed: ActivityFeedApi
  url?: string
  userLogin: string
  onOpenEntry: (e: fe.FeedEntry) => void
  onOpenTask: (t: TaskActivity, u: fe.FeedEntry | null) => void
}) {
  return (
    <div data-work-feed="full" className="grid grid-cols-1 items-start gap-4 lg:grid-cols-2">
      <WorkFeed
        feed={p.feed}
        userLogin={p.userLogin}
        card
        onOpenEntry={p.onOpenEntry}
        onOpenTask={p.onOpenTask}
      />
      <section
        aria-label="Équipe"
        data-wf-ambient=""
        className="bg-background border-border flex min-w-0 flex-col overflow-hidden rounded-md border"
      >
        <div className="border-border flex h-11 items-center justify-between gap-2 border-b px-3">
          <span data-wf-card-title="" className="ps-1">
            Équipe
          </span>
          <ActivityScopeControls feed={p.feed} url={p.url} userLogin={p.userLogin} />
        </div>
        <WorkFeedTeamList feed={p.feed} userLogin={p.userLogin} fit onOpen={p.onOpenEntry} />
      </section>
    </div>
  )
}
