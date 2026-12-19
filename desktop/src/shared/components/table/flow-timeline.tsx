import { ArrowRight } from 'lucide-react'
import { Fragment, type ReactNode } from 'react'

import { cn } from '@/shared/lib/utils'

export type StepPillTone = 'emerald' | 'cobalt' | 'amber' | 'crimson' | 'stone'

export function EmptyCell() {
  return <span className="text-muted-foreground">—</span>
}

export function FlowTimeline({ items }: { items: readonly { key: string; node: ReactNode }[] }) {
  return (
    <span className="inline-flex h-5 items-center gap-1">
      {items.map((item, index) => (
        <Fragment key={item.key}>
          {index > 0 ? (
            <ArrowRight
              data-timeline-arrow=""
              className="text-muted-foreground/45 size-2.5 shrink-0"
              aria-hidden
            />
          ) : null}
          {item.node}
        </Fragment>
      ))}
    </span>
  )
}

export function StepPill({
  label,
  dateLabel,
  tone,
  dashed = false,
  ariaLabel,
  milestoneCode,
  availabilityKind,
  signedLease
}: {
  label: string
  dateLabel?: string | null
  tone?: StepPillTone
  dashed?: boolean
  ariaLabel?: string
  milestoneCode?: string
  availabilityKind?: 'theoretical' | 'manual'
  signedLease?: boolean
}) {
  return (
    <span
      data-pill-tone={tone}
      data-step-pill=""
      data-milestone-code={milestoneCode}
      data-availability-kind={availabilityKind}
      data-signed-lease={signedLease ? '' : undefined}
      aria-label={ariaLabel}
      className={cn(
        'inline-flex h-5 w-fit shrink-0 items-center rounded-full border px-2 font-medium tabular-nums',
        tone
          ? 'border-transparent'
          : dashed
            ? 'border-border text-muted-foreground border-dashed'
            : 'border-border text-foreground'
      )}
    >
      {label}
      {dateLabel ? (
        <span data-step-pill-date="" className="font-normal opacity-75">
          &nbsp;{dateLabel}
        </span>
      ) : null}
    </span>
  )
}
