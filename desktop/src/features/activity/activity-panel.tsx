import type { TaskActivity } from '@pierre/shared/activities'
import { Activity, Inbox, XIcon } from 'lucide-react'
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
import { InspectorSplit } from '@/shared/components/inspector/inspector-split'
import { InspectorTimelineSkeleton } from '@/shared/components/inspector/inspector-timeline-skeleton'
import { Button } from '@/shared/components/ui/button'
import { Drawer, DrawerContent, DrawerHeader, DrawerTitle } from '@/shared/components/ui/drawer'
import { FieldDescription, FieldLegend, FieldSet } from '@/shared/components/ui/field'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/shared/components/ui/tabs'

const ActivityInspectorContent = lazy(() =>
  import('@/features/activity/components/activity-inspector-content').then((m) => ({
    default: m.ActivityInspectorContent
  }))
)
function stopPtr(e: PointerEvent) {
  return e.stopPropagation()
}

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
            className="min-h-0 min-w-0 flex-1"
          >
            <DrawerHeader onPointerDown={stopPtr}>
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
            <TabsContent value="personal" className="flex min-h-0 flex-col overflow-hidden">
              <WorkFeed
                feed={p.feed}
                userLogin={p.userLogin}
                onOpenEntry={onOpenEntry}
                onOpenTask={onOpenTask}
                loadMoreEnabled={open && railTab === 'personal'}
              />
            </TabsContent>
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
