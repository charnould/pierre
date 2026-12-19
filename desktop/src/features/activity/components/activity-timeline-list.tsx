import { Activity } from 'lucide-react'
import { useCallback, useRef } from 'react'

import {
  canOpenFeedEntry,
  type FeedEntry,
  feedEntryKey,
  moduleLabel
} from '@/features/activity/lib/feed-entry'
import { ListSentinel } from '@/shared/components/list-sentinel'
import { ActivityTimelineEvent } from '@/shared/components/timeline/activity-timeline-event'
import { TimelineStream } from '@/shared/components/timeline/timeline-envelope'
import {
  Empty,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle
} from '@/shared/components/ui/empty'
import { formatInspectorTimelineDateline } from '@/shared/lib/timeline/activity-notification-date'
import { parseActivityAuthor } from '@/shared/lib/timeline/parse-activity-author'

export function ActivityTimelineList({
  entries,
  emptyCopy,
  compact = true,
  preview = true,
  register = 'default',
  fit = false,
  onOpen,
  onLoadMore,
  hasMore = false,
  loadMoreEnabled = false
}: {
  entries: FeedEntry[]
  emptyCopy: { title: string; description: string }
  compact?: boolean
  preview?: boolean
  register?: 'default' | 'quiet'
  fit?: boolean
  onOpen: (entry: FeedEntry) => void
  onLoadMore?: () => void
  hasMore?: boolean
  loadMoreEnabled?: boolean
}) {
  const scrollRef = useRef<HTMLDivElement>(null)
  const handleLoadMore = useCallback(() => {
    onLoadMore?.()
  }, [onLoadMore])

  return (
    <div
      ref={scrollRef}
      className={fit ? 'overflow-visible' : 'scroll-fade min-h-0 flex-1 overflow-y-auto'}
    >
      {entries.length === 0 ? (
        <div className={fit ? undefined : 'flex min-h-0 flex-1 px-6'}>
          <Empty className={fit ? 'flex-none' : undefined}>
            <EmptyHeader>
              <EmptyMedia variant="icon">
                <Activity />
              </EmptyMedia>
              <EmptyTitle>{emptyCopy.title}</EmptyTitle>
              <EmptyDescription>{emptyCopy.description}</EmptyDescription>
            </EmptyHeader>
          </Empty>
        </div>
      ) : (
        <>
          <TimelineStream
            compact={compact}
            register={register}
            className={fit ? 'px-0' : 'px-6 pb-4'}
          >
            {entries.map((entry) => {
              if (entry.kind !== 'activity') return null
              const { row } = entry
              const refCode =
                row.id_lot ?? row.id_bail ?? row.id_reclamation ?? (row.targetRef || null)
              return (
                <ActivityTimelineEvent
                  key={feedEntryKey(entry)}
                  row={row}
                  actor={parseActivityAuthor(row.author)}
                  compact={compact}
                  preview={preview}
                  dateTime={row.occurredAt}
                  dateLabel={formatInspectorTimelineDateline(row.occurredAt)}
                  dataTimelineId={feedEntryKey(entry)}
                  dataActivityId={row.id}
                  dossier={{
                    moduleLabel: moduleLabel(row.module),
                    refCode
                  }}
                  onActivate={canOpenFeedEntry(entry) ? () => onOpen(entry) : undefined}
                />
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
      )}
    </div>
  )
}
