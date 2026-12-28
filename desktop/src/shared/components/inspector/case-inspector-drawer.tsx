import type { Activity } from '@pierre/shared/activities'
import type { RelatedLease, TimelineAlert } from '@pierre/shared/timeline'
import { type ReactNode, useState } from 'react'

import { InspectorDrawerShell } from '@/shared/components/inspector/inspector-drawer-shell'
import { InspectorSplit } from '@/shared/components/inspector/inspector-split'
import {
  InspectorDeleteActivityDialog,
  InspectorTimelineEntryItem,
  InspectorTimelineFilterBar,
  InspectorTimelineList,
  type TimelineRenderMeta
} from '@/shared/components/inspector/inspector-timeline-pane'
import { InspectorTimelineSkeleton } from '@/shared/components/inspector/inspector-timeline-skeleton'
import { OpenActionsCard } from '@/shared/components/inspector/open-actions-card'
import { useInspectorScroll } from '@/shared/hooks/use-inspector-scroll'
import { listOpenActions } from '@/shared/lib/activities/action-activity'
import { replyAuthorMentionSeed } from '@/shared/lib/activities/mentions'
import { formatFrenchDate } from '@/shared/lib/format-fr'
import type {
  InspectorTimelineEntry,
  InspectorTimelineFilter
} from '@/shared/lib/timeline/inspector-timeline'

export type CaseInspectorActions = {
  submitting: unknown
  author: string
  patchAction: (
    id: number,
    patch:
      | { operation: 'completeTask'; result?: string }
      | { operation: 'ignoreTask'; reason?: string }
      | {
          operation: 'updateTask'
          subject: string
          assignees: string[]
          dueOn: string
          content?: string | null
        }
      | {
          operation: 'reopenTask'
          assignees: string[]
          dueOn: string
          content?: string | null
        }
  ) => Promise<boolean>
  deleteActivity: (id: number) => Promise<boolean>
  boostActivity: (id: number, emoji: string | null) => Promise<void>
  reportAiNote: (id: number, reason?: string) => Promise<boolean>
}

export function CaseInspectorDrawer({
  open,
  onOpenChange,
  onOpenChangeComplete,
  embedded = false,
  title,
  entityKey,
  url,
  userLogin,
  highlightActivityId,
  activities,
  entries,
  loading,
  agentBusy = false,
  caseLabel = 'Ce dossier',
  activeLeaseId,
  relatedLeases,
  onSelectLease,
  actions,
  onReplyNote,
  onEditNote,
  onEditCaseFile,
  onOpenDocument,
  allowReplyToPlan = false,
  allowDeleteTodo = false,
  snapshot,
  compose,
  rightHeader,
  rightPane,
  rightCanvas = true,
  rightClassName,
  alerts,
  renderCustomEntry,
  extraDialogs
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  onOpenChangeComplete?: (open: boolean) => void
  embedded?: boolean
  title: string
  entityKey: string | null
  url: string | undefined
  userLogin: string
  highlightActivityId?: number
  activities: readonly Activity[]
  entries: readonly InspectorTimelineEntry[]
  loading: boolean
  agentBusy?: boolean
  caseLabel?: string
  activeLeaseId?: string | null
  relatedLeases?: readonly RelatedLease[]
  onSelectLease?: (leaseId: string) => void
  actions: CaseInspectorActions
  onReplyNote: (seed: string) => void
  onEditNote: (activity: Activity) => void
  onEditCaseFile?: (activity: Activity) => void
  onOpenDocument?: (pieceId: string) => void
  allowReplyToPlan?: boolean
  allowDeleteTodo?: boolean
  snapshot: ReactNode
  compose: ReactNode
  rightHeader?: ReactNode
  rightPane?: ReactNode
  rightCanvas?: boolean
  rightClassName?: string
  alerts?: readonly TimelineAlert[]
  renderCustomEntry?: (
    entry: InspectorTimelineEntry,
    index: number,
    meta?: TimelineRenderMeta
  ) => ReactNode
  extraDialogs?: ReactNode
}) {
  const [timelineFilter, setTimelineFilter] = useState<InspectorTimelineFilter>({ mode: 'all' })
  const [deleteId, setDeleteId] = useState<number | null>(null)
  const [prevEntityKey, setPrevEntityKey] = useState(entityKey)
  if (prevEntityKey !== entityKey) {
    setPrevEntityKey(entityKey)
    setTimelineFilter({ mode: 'all' })
    setDeleteId(null)
  }

  const { leftRef, rightRef, historyScrollElRef } = useInspectorScroll({
    open,
    resetKey: entityKey,
    highlightActivityId,
    historyLoading: loading,
    entryCount: entries.length
  })

  if (!entityKey) return null

  const openActions = listOpenActions(activities)
  const saving = actions.submitting !== null

  const defaultRightHeader = (
    <InspectorTimelineFilterBar
      entries={entries}
      filter={timelineFilter}
      onFilterChange={setTimelineFilter}
      caseLabel={caseLabel}
      activeLeaseId={activeLeaseId}
      relatedLeases={relatedLeases}
      onSelectLease={onSelectLease}
    />
  )

  const defaultRightBody = loading ? (
    <InspectorTimelineSkeleton variant="ticket" pane="history" />
  ) : (
    <InspectorTimelineList
      entries={entries}
      filter={timelineFilter}
      scrollRootRef={historyScrollElRef}
      highlightActivityId={highlightActivityId}
      agentBusy={agentBusy}
      alerts={alerts}
      renderEntry={(entry, index, meta) => {
        const custom = renderCustomEntry?.(entry, index, meta)
        if (custom !== undefined && custom !== null) return custom
        return (
          <InspectorTimelineEntryItem
            entry={entry}
            index={index}
            userLogin={userLogin}
            highlightActivityId={highlightActivityId}
            savingAction={saving}
            showDay={meta?.showDay}
            newDay={meta?.newDay}
            weldedInbound={meta?.weldedInbound}
            workOrderMeta={meta?.workOrderMeta}
            allowReplyToPlan={allowReplyToPlan}
            allowDeleteTodo={allowDeleteTodo}
            onBoost={(id, emoji) => actions.boostActivity(id, emoji)}
            onReply={(activity) => {
              const seed = replyAuthorMentionSeed(activity.author, userLogin)
              onReplyNote(seed ? `${seed} ` : '')
            }}
            onEditNote={onEditNote}
            onDeleteActivity={(id) => setDeleteId(id)}
            onReportAiNote={(id, reason) => actions.reportAiNote(id, reason)}
            onEditCaseFile={onEditCaseFile}
            onOpenDocument={onOpenDocument}
            onReopenAction={(id, assignee, dueOn) =>
              void actions.patchAction(id, {
                operation: 'reopenTask',
                assignees: assignee ? [assignee] : actions.author ? [actions.author] : [],
                dueOn
              })
            }
          />
        )
      }}
    />
  )

  return (
    <InspectorDrawerShell
      title={title}
      open={open}
      embedded={embedded}
      onOpenChange={onOpenChange}
      onOpenChangeComplete={onOpenChangeComplete}
      body={
        <InspectorSplit
          leftRef={leftRef}
          rightRef={rightRef}
          rightHeader={rightHeader ?? defaultRightHeader}
          rightCanvas={rightCanvas}
          rightClassName={rightClassName}
          left={
            <div className="flex flex-col gap-4">
              {snapshot}
              {openActions.length > 0 ? (
                <OpenActionsCard
                  actions={openActions}
                  saving={saving}
                  userLogin={userLogin}
                  url={url}
                  formatDate={formatFrenchDate}
                  onComplete={(id) => void actions.patchAction(id, { operation: 'completeTask' })}
                  onIgnore={(id, reason) =>
                    void actions.patchAction(id, {
                      operation: 'ignoreTask',
                      ...(reason.trim() ? { reason: reason.trim() } : {})
                    })
                  }
                  onEdit={(id, values) =>
                    void actions.patchAction(id, {
                      operation: 'updateTask',
                      subject: values.action,
                      assignees: [values.assignee],
                      dueOn: values.dueOn,
                      content: values.note.trim() || null
                    })
                  }
                  onDelete={(id) => setDeleteId(id)}
                />
              ) : null}
              {compose}
            </div>
          }
          right={rightPane ?? defaultRightBody}
        />
      }
      dialogs={
        <>
          <InspectorDeleteActivityDialog
            open={deleteId !== null}
            onCancel={() => setDeleteId(null)}
            onConfirm={() => {
              if (deleteId === null) return
              void actions.deleteActivity(deleteId).then((ok) => {
                if (ok) setDeleteId(null)
              })
            }}
          />
          {extraDialogs}
        </>
      }
    />
  )
}
