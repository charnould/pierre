import {
  classifyApplication,
  classifyWorkOrder,
  isApplicationVisited,
  type RelocationApplication,
  type RelocationWorkOrder
} from '@pierre/shared/relocation'
import {
  CircleAlert,
  CircleCheck,
  CircleDashed,
  CircleX,
  Clock,
  type LucideIcon
} from 'lucide-react'

import { SignedMetricPill } from '@/shared/components/table/signed-metric-pill'
import { cn } from '@/shared/lib/utils'

import { type VacancyMetricParts } from '../lib/relocation-format'

type CapsuleTone = 'crimson' | 'amber' | 'cobalt' | 'emerald' | 'stone'

export type ItemStatusSlot = {
  key: string
  tone?: CapsuleTone
  icon: LucideIcon
}

export function VacancyMetricPill({
  value,
  parts,
  thresholds
}: {
  value: number
  parts: VacancyMetricParts
  thresholds: { warning: number; critical: number }
}) {
  return <SignedMetricPill value={value} parts={parts} thresholds={thresholds} />
}

export function applicationStatusSlot(
  cand: RelocationApplication,
  today: string,
  incomingLeaseCandidatureId: string | null
): ItemStatusSlot {
  const kind = classifyApplication(cand, today, incomingLeaseCandidatureId)
  if (kind === 'attribuee') {
    return { key: cand.id_candidature, tone: 'emerald', icon: CircleCheck }
  }
  if (kind === 'close') {
    return { key: cand.id_candidature, tone: 'stone', icon: CircleX }
  }
  if (isApplicationVisited(cand)) {
    return { key: cand.id_candidature, tone: 'cobalt', icon: Clock }
  }
  return { key: cand.id_candidature, icon: CircleDashed }
}

export function workOrderStatusSlot(wo: RelocationWorkOrder, today: string): ItemStatusSlot {
  const kind = classifyWorkOrder(wo, today)
  if (kind === 'termine') {
    return { key: wo.id_bon_travaux, tone: 'emerald', icon: CircleCheck }
  }
  if (kind === 'en_retard') {
    return { key: wo.id_bon_travaux, tone: 'crimson', icon: CircleAlert }
  }
  if (kind === 'en_cours') {
    return { key: wo.id_bon_travaux, tone: 'cobalt', icon: Clock }
  }
  return { key: wo.id_bon_travaux, icon: CircleDashed }
}

export function ItemStatusStrip({
  slots,
  ariaLabel
}: {
  slots: readonly ItemStatusSlot[]
  ariaLabel: string
}) {
  const singleColored = slots.length === 1 && slots[0]?.tone !== undefined
  const singlePending = slots.length === 1 && slots[0]?.tone === undefined

  return (
    <span
      className={cn(
        'divide-border/60 inline-flex h-5 w-fit shrink-0 items-center divide-x overflow-hidden rounded-full border',
        singleColored
          ? 'border-transparent'
          : singlePending
            ? 'border-border border-dashed'
            : 'border-border'
      )}
      aria-label={ariaLabel}
    >
      {slots.map(({ key, tone, icon: Icon }) => (
        <span
          key={key}
          data-pill-tone={tone}
          className={cn(
            'inline-flex size-5 shrink-0 items-center justify-center',
            !tone && 'text-muted-foreground'
          )}
        >
          <Icon className="size-3 shrink-0" aria-hidden />
        </span>
      ))}
    </span>
  )
}
