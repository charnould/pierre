import { Activity, Inbox, XIcon } from 'lucide-react'
import type { MouseEvent } from 'react'
import { lazy, Suspense, useCallback } from 'react'

import {
  ActivityFollowList,
  ActivityScopeControls,
  followedPeopleCount
} from '@/features/activity/components/activity-scope-controls'
import { PersonalStream } from '@/features/activity/components/personal-stream'
import type { ActivityFeedApi } from '@/features/activity/hooks/use-activity-feed'
import {
  type ActivityRailTab,
  useActivityRailActions,
  useActivityRailContextTarget,
  useActivityRailPanel
} from '@/features/activity/lib/activity-rail-context'
import { activityToTarget, type FeedEntry, openFeedEntry } from '@/features/activity/lib/feed-entry'
import { InspectorSplit } from '@/shared/components/inspector/inspector-split'
import { InspectorTimelineSkeleton } from '@/shared/components/inspector/inspector-timeline-skeleton'
import { Button } from '@/shared/components/ui/button'
import { Drawer, DrawerContent, DrawerHeader, DrawerTitle } from '@/shared/components/ui/drawer'
import { FieldDescription, FieldLegend, FieldSet } from '@/shared/components/ui/field'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/shared/components/ui/tabs'
import type { TaskActivity } from '@/shared/types/activities'

const ActivityInspectorContent = lazy(() =>
  import('@/features/activity/components/activity-inspector-content').then((module) => ({
    default: module.ActivityInspectorContent
  }))
)
const ActivityTimelineList = lazy(() =>
  import('@/features/activity/components/activity-timeline-list').then((module) => ({
    default: module.ActivityTimelineList
  }))
)

type ActivityPanelProps = {
  feed: ActivityFeedApi
  url: string | undefined
  userLogin: string
}

function ActivityFollowEmpty({ feed, url, userLogin }: ActivityPanelProps) {
  return (
    <div className="scroll-fade min-h-0 flex-1 overflow-y-auto px-6 pb-4">
      <FieldSet>
        <FieldLegend>Qui suivre</FieldLegend>
        <FieldDescription>Leurs actions apparaissent ici.</FieldDescription>
        <ActivityFollowList feed={feed} url={url} userLogin={userLogin} />
      </FieldSet>
    </div>
  )
}

export function ActivityPanel({ feed, url, userLogin }: ActivityPanelProps) {
  const {
    markEntryRead,
    markEntryUnread,
    showRead,
    loadMoreNotifications,
    loadMoreActivities,
    hasMoreNotifications,
    hasMoreActivities
  } = feed
  const { setOpen, setRailTab, closeContextTarget, openContextTarget, openReader } =
    useActivityRailActions()
  const { contextTarget } = useActivityRailContextTarget()
  const { open, railTab } = useActivityRailPanel()
  const contextOpen = contextTarget != null
  const hasFollowedAnyone = followedPeopleCount(feed, userLogin) > 0

  const closePanel = useCallback(() => {
    setOpen(false)
  }, [setOpen])

  const handleCloseButton = useCallback(
    (event: MouseEvent<HTMLButtonElement>) => {
      event.stopPropagation()
      closePanel()
    },
    [closePanel]
  )

  const handleContextOpenChange = useCallback(
    (nextOpen: boolean) => {
      if (!nextOpen) closeContextTarget()
    },
    [closeContextTarget]
  )

  const handleOpenEntry = useCallback(
    (entry: FeedEntry) => {
      openFeedEntry(entry, {
        openReader,
        openContextTarget,
        markEntryRead,
        closeRail: closePanel
      })
    },
    [closePanel, markEntryRead, openContextTarget, openReader]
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

  const handleMarkUnread = useCallback(
    (entry: FeedEntry) => {
      void markEntryUnread(entry)
    },
    [markEntryUnread]
  )

  return (
    <>
      <Drawer open={open} onOpenChange={setOpen} swipeDirection="left">
        <DrawerContent variant="activity">
          <Tabs
            value={railTab}
            onValueChange={(value) => setRailTab(value as ActivityRailTab)}
            className="min-h-0 min-w-0 flex-1 gap-0"
          >
            <DrawerHeader onPointerDown={(event) => event.stopPropagation()}>
              <DrawerTitle className="sr-only">Mon fil et équipe</DrawerTitle>
              <TabsList aria-label="Mon fil et équipe" className="flex-1">
                <TabsTrigger value="personal">
                  <Inbox />
                  Mon fil
                </TabsTrigger>
                <TabsTrigger value="team">
                  <Activity />
                  Équipe
                </TabsTrigger>
              </TabsList>
              <Button
                type="button"
                variant="ghost"
                size="icon-sm"
                className="ms-auto"
                aria-label="Fermer le fil d’activité"
                onPointerDown={(event) => event.stopPropagation()}
                onClick={handleCloseButton}
              >
                <XIcon aria-hidden />
              </Button>
            </DrawerHeader>

            {railTab === 'team' && hasFollowedAnyone ? (
              <div
                className="no-drag flex shrink-0 items-center gap-1 px-6 pb-4"
                onPointerDown={(event) => event.stopPropagation()}
              >
                <ActivityScopeControls feed={feed} url={url} userLogin={userLogin} />
              </div>
            ) : null}

            <TabsContent value="personal" className="flex min-h-0 flex-col overflow-hidden">
              <PersonalStream
                feed={feed}
                userLogin={userLogin}
                compact
                preview
                includeRead={showRead}
                showReadToggle
                onOpenEntry={handleOpenEntry}
                onOpenTask={handleOpenTask}
                onMarkUnread={handleMarkUnread}
                onLoadMore={loadMoreNotifications}
                hasMore={hasMoreNotifications}
                loadMoreEnabled={open && railTab === 'personal'}
              />
            </TabsContent>

            <TabsContent value="team" className="flex min-h-0 flex-col overflow-hidden">
              {hasFollowedAnyone ? (
                <Suspense fallback={null}>
                  <ActivityTimelineList
                    entries={feed.teamEntries}
                    emptyCopy={{
                      title: 'Aucune activité',
                      description: 'Aucune activité récente pour les personnes suivies.'
                    }}
                    compact
                    preview
                    onOpen={handleOpenEntry}
                    onLoadMore={loadMoreActivities}
                    hasMore={hasMoreActivities}
                    loadMoreEnabled={open && railTab === 'team'}
                  />
                </Suspense>
              ) : (
                <ActivityFollowEmpty feed={feed} url={url} userLogin={userLogin} />
              )}
            </TabsContent>
          </Tabs>
        </DrawerContent>
      </Drawer>

      <Drawer
        open={contextOpen}
        onOpenChange={handleContextOpenChange}
        modal={!open}
        swipeDirection="right"
      >
        <DrawerContent variant="inspector">
          {contextOpen ? (
            <Suspense
              fallback={
                <InspectorSplit
                  left={
                    <InspectorTimelineSkeleton
                      variant={contextTarget?.view === 'repayment' ? 'repayment' : 'ticket'}
                      pane="present"
                    />
                  }
                  right={
                    <InspectorTimelineSkeleton
                      variant={contextTarget?.view === 'repayment' ? 'repayment' : 'ticket'}
                      pane="history"
                    />
                  }
                />
              }
            >
              <ActivityInspectorContent
                url={url}
                userLogin={userLogin}
                notifications={feed.notifications}
              />
            </Suspense>
          ) : null}
        </DrawerContent>
      </Drawer>
    </>
  )
}
