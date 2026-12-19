import { TimelineEnvelope, type TimelineTone } from '@/shared/components/timeline/timeline-envelope'
import { cn } from '@/shared/lib/utils'
import type { LedgerMovementRow } from '@/shared/types/ledger'

import { movementCategoryLabel } from '../lib/build-repayment-timeline'
import { formatEuro, formatPeriodeLabel, formatSignedEuro } from '../lib/format-repayment'

type RepaymentTimelineMovementRowProps = {
  row: LedgerMovementRow
  balanceAfter: number
  balanceDelta: number | null
  className?: string
}

/** Private-banking financial band: category & label left, Hero signed delta + running balance right. */
export function RepaymentTimelineMovementRow({
  row,
  balanceAfter,
  balanceDelta,
  className
}: RepaymentTimelineMovementRowProps) {
  const rawAmount = row.variation_dette_ttc_en_euros
  const amount =
    typeof rawAmount === 'number' ? rawAmount : rawAmount != null ? Number(rawAmount) : null
  const delta =
    balanceDelta != null
      ? balanceDelta
      : typeof amount === 'number' && Number.isFinite(amount)
        ? amount
        : null

  const category = movementCategoryLabel(
    typeof row.categorie_ecriture === 'string' ? row.categorie_ecriture : null
  )
  const moisConcerne =
    typeof row.mois_concerne === 'string' && row.mois_concerne.trim()
      ? row.mois_concerne.trim()
      : null
  const libelle =
    typeof row.libelle_ecriture === 'string' && row.libelle_ecriture.trim()
      ? row.libelle_ecriture.trim()
      : null

  const headline = [
    category || 'Écriture comptable',
    moisConcerne ? formatPeriodeLabel(moisConcerne) : null
  ]
    .filter(Boolean)
    .join(' · ')

  const deltaTone: TimelineTone | undefined =
    delta == null ? undefined : delta > 0 ? 'crimson' : delta < 0 ? 'emerald' : undefined

  return (
    <TimelineEnvelope surface="paper" className={cn(className)}>
      <div className="flex min-w-0 items-baseline justify-between gap-3 px-4 py-2.5">
        <div className="flex min-w-0 flex-1 flex-col gap-0.5">
          <span data-timeline-voice="title" className="truncate">
            {headline}
          </span>
          {libelle ? (
            <span data-timeline-ink="meta" className="truncate text-xs leading-4">
              {libelle}
            </span>
          ) : null}
        </div>
        <div className="flex shrink-0 flex-col items-end gap-0.5">
          {delta != null ? (
            <span
              data-timeline-voice="hero"
              data-timeline-accent={deltaTone}
              data-timeline-ink={deltaTone ? undefined : 'primary'}
            >
              {formatSignedEuro(delta)}
            </span>
          ) : null}
          <span data-timeline-ink="whisper" className="text-xs leading-4 tabular-nums">
            {`Solde : ${formatEuro(balanceAfter)}`}
          </span>
        </div>
      </div>
    </TimelineEnvelope>
  )
}
