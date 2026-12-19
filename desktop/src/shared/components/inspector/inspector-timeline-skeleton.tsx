import { Skeleton } from '@/shared/components/ui/skeleton'
import { cn } from '@/shared/lib/utils'

type InspectorTimelineSkeletonProps = {
  variant: 'repayment' | 'ticket'
  pane: 'present' | 'history'
}

const presentCounts = {
  ticket: 4,
  repayment: 6
} as const satisfies Record<InspectorTimelineSkeletonProps['variant'], number>

function TimelineRow({ last = false }: { last?: boolean }) {
  return (
    <li data-timeline-row="" className={cn('pb-5', last && 'pb-0')}>
      <div className="flex flex-col items-end gap-1 pt-0.5">
        <Skeleton className="h-3 w-12" />
        <Skeleton className="h-3 w-9" />
      </div>
      <div className="flex min-w-0 flex-col gap-2">
        <div className="flex items-center gap-2">
          <Skeleton className="size-4 rounded-full" />
          <Skeleton className="h-3.5 w-44" />
        </div>
        <div data-timeline-surface="paper" className="flex flex-col gap-2 px-4 py-3">
          <Skeleton className="h-4 w-48" />
          <Skeleton className="h-3.5 w-full" />
          <Skeleton className="h-3.5 w-2/3" />
        </div>
      </div>
    </li>
  )
}

function PresentVerbs({ variant }: { variant: InspectorTimelineSkeletonProps['variant'] }) {
  return (
    <div className="flex w-full flex-col gap-1">
      {Array.from({ length: presentCounts[variant] }, (_, index) => (
        <Skeleton key={index} className="h-8 w-full" />
      ))}
    </div>
  )
}

export function InspectorTimelineSkeleton({ variant, pane }: InspectorTimelineSkeletonProps) {
  if (pane === 'present') {
    return (
      <div role="status" aria-live="polite" aria-label="Chargement du dossier">
        <PresentVerbs variant={variant} />
      </div>
    )
  }

  return (
    <ol
      data-timeline-stream="full"
      className="m-0 flex list-none flex-col p-0"
      role="status"
      aria-live="polite"
      aria-label="Chargement du dossier"
    >
      <TimelineRow />
      <TimelineRow last />
    </ol>
  )
}
