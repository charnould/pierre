import { Skeleton } from '@/shared/components/ui/skeleton'
import { cn } from '@/shared/lib/utils'

const PRESENT_COUNTS = { ticket: 4, repayment: 6 } as const

function TimelineRow({ last }: { last?: boolean }) {
  return (
    <li data-timeline-row="" className={cn('pb-5', last && 'pb-0')}>
      <div className="flex flex-col items-end gap-1 pt-0.5">
        <Skeleton className="h-3 w-12" />
        <Skeleton className="h-3 w-9" />
      </div>
      <div className="flex min-w-0 flex-col gap-2">
        <div className="flex items-center gap-2">
          <Skeleton shape="circle" className="size-4" />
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

export function InspectorTimelineSkeleton(p: {
  variant: 'repayment' | 'ticket'
  pane: 'present' | 'history'
}) {
  if (p.pane === 'present') {
    return (
      <div role="status" aria-live="polite" aria-label="Chargement du dossier">
        <div className="flex w-full flex-col gap-1">
          {Array.from({ length: PRESENT_COUNTS[p.variant] }, (_, i) => (
            <Skeleton key={i} className="h-8 w-full" />
          ))}
        </div>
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
