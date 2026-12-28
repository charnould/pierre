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

type CapsuleTone = 'crimson' | 'amber' | 'cobalt' | 'emerald' | 'stone'
export type ItemStatusSlot = {
  key: string
  tone?: CapsuleTone
  icon: LucideIcon
}

export const VacancyMetricPill = SignedMetricPill

export function applicationStatusSlot(
  cand: RelocationApplication,
  today: string,
  incomingLeaseCandidatureId: string | null
): ItemStatusSlot {
  const kind = classifyApplication(cand, today, incomingLeaseCandidatureId)
  const key = cand.id_candidature
  if (kind === 'attribuee') return { key, tone: 'emerald', icon: CircleCheck }
  if (kind === 'close') return { key, tone: 'stone', icon: CircleX }
  return isApplicationVisited(cand)
    ? { key, tone: 'cobalt', icon: Clock }
    : { key, icon: CircleDashed }
}

const WO_SLOTS = {
  termine: { tone: 'emerald', icon: CircleCheck },
  en_retard: { tone: 'crimson', icon: CircleAlert },
  en_cours: { tone: 'cobalt', icon: Clock }
} as const

export function workOrderStatusSlot(wo: RelocationWorkOrder, today: string): ItemStatusSlot {
  const kind = classifyWorkOrder(wo, today)
  const key = wo.id_commande
  return kind in WO_SLOTS
    ? { key, ...WO_SLOTS[kind as keyof typeof WO_SLOTS] }
    : { key, icon: CircleDashed }
}

export function ItemStatusStrip({
  slots,
  ariaLabel
}: {
  slots: readonly ItemStatusSlot[]
  ariaLabel: string
}) {
  const border =
    slots.length === 1
      ? slots[0]?.tone !== undefined
        ? 'border-transparent'
        : 'border-border border-dashed'
      : 'border-border'
  return (
    <span
      className={cn(
        'divide-border/60 inline-flex h-5 w-fit shrink-0 items-center divide-x overflow-hidden rounded-full border',
        border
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
