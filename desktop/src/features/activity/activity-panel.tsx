import type { TaskActivity } from '@pierre/shared/activities'
import { XIcon } from 'lucide-react'
import { lazy, type PointerEvent, Suspense } from 'react'

import {
  ActivityFollowList,
  ActivityScopeControls,
  followedPeopleCount
} from '@/features/activity/components/activity-scope-controls'
import { WorkFeed, WorkFeedTeamList } from '@/features/activity/components/work-feed'
import type { ActivityFeedApi } from '@/features/activity/hooks/use-activity-feed'
import {
  type ActivityRailTab,
  useActivityRailActions,
  useActivityRailContextTarget,
  useActivityRailPanel
} from '@/features/activity/lib/activity-rail-context'
import { activityToTarget, type FeedEntry, openFeedEntry } from '@/features/activity/lib/feed-entry'
import { buildWorkFeedData } from '@/features/activity/lib/work-feed-model'
import { InspectorSplit } from '@/shared/components/inspector/inspector-split'
import { InspectorTimelineSkeleton } from '@/shared/components/inspector/inspector-timeline-skeleton'
import { Button } from '@/shared/components/ui/button'
import { Drawer, DrawerContent, DrawerHeader, DrawerTitle } from '@/shared/components/ui/drawer'
import { FieldDescription, FieldLegend, FieldSet } from '@/shared/components/ui/field'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/shared/components/ui/tabs'
import { localTodayIso } from '@/shared/lib/timeline/activity-notification-date'

const ActivityInspectorContent = lazy(() =>
  import('@/features/activity/components/activity-inspector-content').then((m) => ({
    default: m.ActivityInspectorContent
  }))
)
function stopPtr(e: PointerEvent) {
  return e.stopPropagation()
}
function TabCount({ n }: { n: number }) {
  return n ? (
    <span data-wf-meta="" className="text-muted-foreground">
      {n}
    </span>
  ) : null
}

const DRAWER_TABS: Array<[ActivityRailTab, string]> = [
  ['notifications', 'Notifications'],
  ['mine', 'Todos'],
  ['delegated', 'Todos déléguées'],
  ['team', 'Équipe']
]

export function ActivityPanel(p: {
  feed: ActivityFeedApi
  url: string | undefined
  userLogin: string
}) {
  const { setOpen, setRailTab, closeContextTarget, openContextTarget, openReader } =
    useActivityRailActions()
  const { contextTarget } = useActivityRailContextTarget()
  const { open, railTab } = useActivityRailPanel()
  const contextOpen = contextTarget != null
  const hasFollowed = followedPeopleCount(p.feed, p.userLogin) > 0
  const skel = contextTarget?.view === 'repayment' ? 'repayment' : 'ticket'
  const data = buildWorkFeedData({
    notifications: p.feed.notificationsFeed,
    tasksMine: p.feed.tasksMine,
    tasksDelegated: p.feed.tasksDelegated,
    todayIso: localTodayIso(),
    includeRead: p.feed.showRead
  })
  const counts: Partial<Record<ActivityRailTab, number>> = {
    notifications: data.unreadNotificationCount,
    mine: data.mine.totalCount,
    delegated: data.delegatedItems.length
  }

  function onOpenEntry(entry: FeedEntry) {
    return openFeedEntry(entry, {
      openReader,
      openContextTarget,
      markEntryRead: p.feed.markEntryRead,
      closeRail: () => setOpen(false)
    })
  }

  function onOpenTask(task: TaskActivity, unread: FeedEntry | null) {
    const target = activityToTarget(task)
    if (!target) return
    openContextTarget(target)
    if (unread) void p.feed.markEntryRead(unread)
  }

  return (
    <>
      <Drawer open={open} onOpenChange={setOpen} swipeDirection="left">
        <DrawerContent variant="activity">
          <Tabs
            value={railTab}
            onValueChange={(v) => setRailTab(v as ActivityRailTab)}
            flush
            data-work-feed="compact"
            className="min-h-0 min-w-0 flex-1"
          >
            <DrawerHeader onPointerDown={stopPtr}>
              <DrawerTitle className="sr-only">Notifications, todos et équipe</DrawerTitle>
              <TabsList aria-label="Notifications, todos et équipe" className="flex-1">
                {DRAWER_TABS.map(([value, label]) => (
                  <TabsTrigger key={value} value={value}>
                    <span>{label}</span>
                    <TabCount n={counts[value] ?? 0} />
                  </TabsTrigger>
                ))}
              </TabsList>
              <Button
                type="button"
                variant="ghost"
                size="icon-sm"
                className="ms-auto"
                aria-label="Fermer le fil d’activité"
                onPointerDown={stopPtr}
                onClick={(e) => {
                  e.stopPropagation()
                  setOpen(false)
                }}
              >
                <XIcon aria-hidden />
              </Button>
            </DrawerHeader>
            {railTab === 'team' && hasFollowed ? (
              <div
                className="no-drag flex shrink-0 items-center gap-1 px-6 pb-4"
                onPointerDown={stopPtr}
              >
                <ActivityScopeControls {...p} />
              </div>
            ) : null}
            {railTab === 'team' ? (
              <TabsContent value="team" className="flex min-h-0 flex-col overflow-hidden">
                {hasFollowed ? (
                  <WorkFeedTeamList
                    feed={p.feed}
                    userLogin={p.userLogin}
                    compact
                    onOpen={onOpenEntry}
                    loadMoreEnabled={open && railTab === 'team'}
                  />
                ) : (
                  <div className="scroll-fade min-h-0 flex-1 overflow-y-auto px-6 pb-4">
                    <FieldSet>
                      <FieldLegend>Qui suivre</FieldLegend>
                      <FieldDescription>Leurs actions apparaissent ici.</FieldDescription>
                      <ActivityFollowList {...p} />
                    </FieldSet>
                  </div>
                )}
              </TabsContent>
            ) : (
              <div className="flex min-h-0 flex-1 flex-col overflow-hidden">
                <WorkFeed
                  feed={p.feed}
                  userLogin={p.userLogin}
                  tab={railTab}
                  onOpenEntry={onOpenEntry}
                  onOpenTask={onOpenTask}
                  loadMoreEnabled={open && railTab === 'notifications'}
                />
              </div>
            )}
          </Tabs>
        </DrawerContent>
      </Drawer>
      <Drawer
        open={contextOpen}
        onOpenChange={(next) => !next && closeContextTarget()}
        modal={!open}
        swipeDirection="right"
      >
        <DrawerContent variant="inspector">
          {contextOpen ? (
            <Suspense
              fallback={
                <InspectorSplit
                  left={<InspectorTimelineSkeleton variant={skel} pane="present" />}
                  right={<InspectorTimelineSkeleton variant={skel} pane="history" />}
                />
              }
            >
              <ActivityInspectorContent
                url={p.url}
                userLogin={p.userLogin}
                notifications={p.feed.notifications}
              />
            </Suspense>
          ) : null}
        </DrawerContent>
      </Drawer>
    </>
  )
}
