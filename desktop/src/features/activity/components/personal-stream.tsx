import { Inbox } from 'lucide-react'
import { Fragment, useCallback, useId, useMemo, useRef, useState } from 'react'

import type { ActivityFeedApi } from '@/features/activity/hooks/use-activity-feed'
import { canOpenFeedEntry, type FeedEntry, moduleLabel } from '@/features/activity/lib/feed-entry'
import { buildPersonalStream, type PersonalStreamFilter } from '@/features/home/home-stream'
import { ListSentinel } from '@/shared/components/list-sentinel'
import { ActivityTimelineEvent } from '@/shared/components/timeline/activity-timeline-event'
import {
  TimelineActorHeader,
  TimelineEnvelope,
  TimelineStream,
  TimelineSwissRow
} from '@/shared/components/timeline/timeline-envelope'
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
import { Separator } from '@/shared/components/ui/separator'
import { Tabs, TabsList, TabsTrigger } from '@/shared/components/ui/tabs'
import {
  formatInspectorTimelineDateline,
  localTodayIso
} from '@/shared/lib/timeline/activity-notification-date'
import {
  parseActivityAuthor,
  type ParsedActivityAuthor
} from '@/shared/lib/timeline/parse-activity-author'
import { cn } from '@/shared/lib/utils'
import { type ActivityListItem, loginFromEmail, type TaskActivity } from '@/shared/types/activities'

type PersonalStreamProps = {
  feed: ActivityFeedApi
  userLogin: string
  compact?: boolean
  preview?: boolean
  includeRead: boolean
  showHeader?: boolean
  showReadToggle?: boolean
  onOpenEntry: (entry: FeedEntry) => void
  onOpenTask: (task: TaskActivity, unreadEntry: FeedEntry | null) => void
  onMarkUnread: (entry: FeedEntry) => void
  onLoadMore?: () => void
  hasMore?: boolean
  loadMoreEnabled?: boolean
}

function activityDossierRef(
  row: Pick<ActivityListItem, 'id_lot' | 'id_bail' | 'id_reclamation' | 'targetRef'>
): string | null {
  return row.id_lot ?? row.id_bail ?? row.id_reclamation ?? (row.targetRef || null)
}

function notificationRecipient(
  row: ActivityListItem,
  userLogin: string
): ParsedActivityAuthor | undefined {
  const login = loginFromEmail(userLogin)
  if (row.boost && login) return parseActivityAuthor(`@${login}`)
  if (row.type === 'message_entrant' && login) return parseActivityAuthor(`@${login}`)
  if (row.my?.actor) return parseActivityAuthor(row.my.actor)
  return undefined
}

const PERSONAL_STREAM_EMPTY_COPY: Record<
  PersonalStreamFilter,
  { title: string; description: string }
> = {
  all: {
    title: 'Tout est à jour.',
    description: 'Aucune tâche ouverte ni notification en attente.'
  },
  mine: {
    title: 'Aucune tâche à faire',
    description: 'Vous n’avez aucune tâche ouverte assignée.'
  },
  delegated: {
    title: 'Aucune tâche déléguée',
    description: 'Aucune tâche ouverte confiée à un collaborateur.'
  },
  unread: {
    title: 'Aucune notification non lue',
    description: 'Toutes vos notifications ont été lues.'
  }
}

export function PersonalStream({
  feed,
  userLogin,
  compact = false,
  preview = true,
  includeRead,
  showHeader = false,
  showReadToggle = false,
  onOpenEntry,
  onOpenTask,
  onMarkUnread,
  onLoadMore,
  hasMore = false,
  loadMoreEnabled = false
}: PersonalStreamProps) {
  const [filter, setFilter] = useState<PersonalStreamFilter>('all')
  const showReadId = useId()
  const scrollRef = useRef<HTMLDivElement>(null)
  const todayIso = localTodayIso()

  const stream = useMemo(
    () =>
      buildPersonalStream({
        notifications: feed.notificationsFeed,
        tasksMine: feed.tasksMine,
        tasksDelegated: feed.tasksDelegated,
        todayIso,
        filter,
        includeRead
      }),
    [feed.notificationsFeed, feed.tasksDelegated, feed.tasksMine, filter, includeRead, todayIso]
  )

  const handleLoadMore = useCallback(() => {
    onLoadMore?.()
  }, [onLoadMore])

  const filterControl = (
    <Tabs
      value={filter}
      onValueChange={(value) => setFilter(value as PersonalStreamFilter)}
      className="w-fit"
    >
      <TabsList aria-label="Filtrer mon fil">
        <TabsTrigger value="all">
          <span>Tout</span>
          <span className="text-muted-foreground text-xs tabular-nums">{stream.counts.all}</span>
        </TabsTrigger>
        <TabsTrigger value="mine">
          <span>À faire</span>
          <span className="text-muted-foreground text-xs tabular-nums">{stream.counts.mine}</span>
        </TabsTrigger>
        <TabsTrigger value="delegated">
          <span>Déléguées</span>
          <span className="text-muted-foreground text-xs tabular-nums">
            {stream.counts.delegated}
          </span>
        </TabsTrigger>
        <TabsTrigger value="unread">
          <span>Non lues</span>
          <span className="text-muted-foreground text-xs tabular-nums">{stream.counts.unread}</span>
        </TabsTrigger>
      </TabsList>
    </Tabs>
  )

  const markAllReadButton =
    feed.unreadCount > 0 ? (
      <Button
        type="button"
        variant="outline"
        size="sm"
        className="ms-auto shrink-0"
        onClick={() => void feed.markAllRead()}
      >
        Tout lu
      </Button>
    ) : null

  const emptyCopy = PERSONAL_STREAM_EMPTY_COPY[filter]

  const body =
    stream.items.length === 0 ? (
      <div className={compact ? 'flex min-h-0 flex-1 px-6' : undefined}>
        <Empty className={compact ? undefined : 'flex-none'}>
          <EmptyHeader>
            <EmptyMedia variant="icon">
              <Inbox />
            </EmptyMedia>
            <EmptyTitle>{emptyCopy.title}</EmptyTitle>
            <EmptyDescription>{emptyCopy.description}</EmptyDescription>
          </EmptyHeader>
        </Empty>
      </div>
    ) : (
      <>
        <TimelineStream compact={compact} className={compact ? 'px-6 pb-4' : undefined}>
          {stream.items.map((item, index) => {
            const divider =
              index === stream.upcomingDividerIndex ? (
                <div className={cn('flex items-center gap-2.5 pt-1 pb-2.5', !compact && 'ps-20')}>
                  <span data-timeline-voice="kicker">À venir</span>
                  <Separator className="flex-1" />
                </div>
              ) : null

            if (item.kind === 'task') {
              const { row } = item
              return (
                <Fragment key={item.key}>
                  {divider}
                  <ActivityTimelineEvent
                    row={row}
                    actor={parseActivityAuthor(row.author)}
                    currentUserLogin={userLogin}
                    dateTime={item.dateTime}
                    dateLabel={formatInspectorTimelineDateline(item.dateTime)}
                    gutterDayLabel={item.isToday ? 'Auj.' : undefined}
                    gutterTone={
                      item.overdueDays > 0 ? 'overdue' : item.isToday ? 'today' : 'default'
                    }
                    showDay={item.showDay}
                    newDay={item.newDay}
                    compact={compact}
                    preview={preview}
                    isDelegated={item.isDelegated}
                    overdueDays={item.overdueDays}
                    completeEnabled={!item.isDelegated}
                    onComplete={() => void feed.completeTask(row.id)}
                    dossier={{
                      moduleLabel: moduleLabel(row.module),
                      refCode: activityDossierRef(row),
                      hoverAction: !compact
                    }}
                    dataTimelineId={item.key}
                    dataActivityId={row.id}
                    onActivate={() => onOpenTask(row, item.unreadEntry)}
                  />
                </Fragment>
              )
            }

            if (item.entry.kind === 'update') {
              const { entry, isRead } = item.entry
              return (
                <Fragment key={item.key}>
                  {divider}
                  <TimelineSwissRow
                    dateTime={item.dateTime}
                    dateLabel={formatInspectorTimelineDateline(item.dateTime)}
                    gutterDayLabel={item.isToday ? 'Auj.' : undefined}
                    gutterTone={item.isToday ? 'today' : 'default'}
                    weight="voice"
                    showDay={item.showDay}
                    newDay={item.newDay}
                    compact={compact}
                    dataTimelineId={item.key}
                    onActivate={() => onOpenEntry(item.entry)}
                  >
                    <TimelineActorHeader
                      actor={{ kind: 'system', id: entry.slug, label: 'Pierre' }}
                      verb="a publié une mise à jour"
                      unread={!isRead}
                      onMarkUnread={isRead ? () => onMarkUnread(item.entry) : undefined}
                      dossier={{ moduleLabel: 'Mises à jour' }}
                      inlineDate={
                        compact ? formatInspectorTimelineDateline(item.dateTime) : undefined
                      }
                    />
                    <TimelineEnvelope surface="note" className="mt-1.5 px-3.5 py-2.5">
                      <p data-timeline-voice="prose" className="m-0">
                        {entry.title}
                      </p>
                    </TimelineEnvelope>
                  </TimelineSwissRow>
                </Fragment>
              )
            }

            const { row } = item.entry
            const actor = parseActivityAuthor(row.boost ? row.boost.reactor : row.author)
            return (
              <Fragment key={item.key}>
                {divider}
                <ActivityTimelineEvent
                  row={row}
                  actor={actor}
                  to={notificationRecipient(row, userLogin)}
                  currentUserLogin={userLogin}
                  dateTime={item.dateTime}
                  dateLabel={formatInspectorTimelineDateline(item.dateTime)}
                  gutterDayLabel={item.isToday ? 'Auj.' : undefined}
                  gutterTone={item.isToday ? 'today' : 'default'}
                  showDay={item.showDay}
                  newDay={item.newDay}
                  compact={compact}
                  preview={preview}
                  unread={!row.read}
                  onMarkUnread={row.read ? () => onMarkUnread(item.entry) : undefined}
                  dossier={{
                    moduleLabel: moduleLabel(row.module),
                    refCode: activityDossierRef(row),
                    hoverAction: !compact
                  }}
                  dataTimelineId={item.key}
                  dataActivityId={row.id}
                  onActivate={
                    canOpenFeedEntry(item.entry) ? () => onOpenEntry(item.entry) : undefined
                  }
                />
              </Fragment>
            )
          })}
        </TimelineStream>
        {onLoadMore ? (
          <ListSentinel
            enabled={loadMoreEnabled && hasMore}
            onVisible={handleLoadMore}
            rootRef={scrollRef}
          />
        ) : null}
      </>
    )

  if (compact) {
    return (
      <div className="flex min-h-0 flex-1 flex-col overflow-hidden">
        <div
          className="no-drag flex shrink-0 flex-col gap-2.5 px-6 pb-3"
          onPointerDown={(event) => event.stopPropagation()}
        >
          <div className="overflow-x-auto">{filterControl}</div>
          {showReadToggle || feed.unreadCount > 0 ? (
            <div className="flex items-center gap-2">
              {showReadToggle ? (
                <Field orientation="horizontal" className="w-fit">
                  <Checkbox
                    id={showReadId}
                    checked={feed.showRead}
                    onCheckedChange={(checked) => feed.setShowRead(checked === true)}
                  />
                  <FieldLabel htmlFor={showReadId}>Afficher les lues</FieldLabel>
                </Field>
              ) : null}
              {markAllReadButton}
            </div>
          ) : null}
        </div>
        <div ref={scrollRef} className="scroll-fade min-h-0 flex-1 overflow-y-auto">
          {body}
        </div>
      </div>
    )
  }

  return (
    <div className="flex min-w-0 flex-col gap-3.5">
      {showHeader ? (
        <div className="border-border flex h-10 items-center justify-between gap-3 border-b pb-2.5">
          <div className="flex min-w-0 items-center gap-3.5">
            <h2 className="font-serif text-2xl leading-7 font-normal tracking-tight">Mon fil</h2>
            {filterControl}
          </div>
          {markAllReadButton}
        </div>
      ) : null}
      {body}
    </div>
  )
}
