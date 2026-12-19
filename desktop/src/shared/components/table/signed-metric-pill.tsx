import { TableCellValue } from '@/shared/components/table/table-cell-value'
import { Badge } from '@/shared/components/ui/badge'
import { cn } from '@/shared/lib/utils'

export type SignedMetricSeverity = 'normal' | 'warning' | 'critical'

export type SignedMetricParts = {
  number: string
  unit: string
}

export type SignedMetricThresholds = {
  warning: number
  critical: number
}

const SEVERITY_BADGE_STYLES: Record<
  Exclude<SignedMetricSeverity, 'normal'>,
  { background: string; color: string }
> = {
  warning: { background: '#FDE5A8', color: '#78350F' },
  critical: { background: '#FCD2D2', color: '#8F1818' }
}

export function formatSignedDaysParts(days: number): SignedMetricParts {
  if (days < 0) return { number: `\u2212${Math.abs(days)}`, unit: 'j' }
  if (days > 0) return { number: `+${days}`, unit: 'j' }
  return { number: '0', unit: 'j' }
}

export function signedMetricSeverity(
  value: number,
  thresholds: SignedMetricThresholds
): SignedMetricSeverity {
  if (value >= thresholds.critical) return 'critical'
  if (value >= thresholds.warning) return 'warning'
  return 'normal'
}

export function SignedMetricPill({
  value,
  parts,
  thresholds
}: {
  value: number
  parts: SignedMetricParts
  thresholds: SignedMetricThresholds
}) {
  const severity = signedMetricSeverity(value, thresholds)
  const badgeStyle = severity === 'normal' ? undefined : SEVERITY_BADGE_STYLES[severity]
  const content = (
    <>
      {parts.number}
      <span className="font-normal opacity-70"> {parts.unit}</span>
    </>
  )

  if (!badgeStyle) {
    return (
      <Badge variant="outline" className="max-w-full min-w-0">
        <span className={cn('truncate tabular-nums', value < 0 && 'text-muted-foreground')}>
          {content}
        </span>
      </Badge>
    )
  }

  return (
    <TableCellValue display={{ text: `${parts.number} ${parts.unit}`, badgeStyle }} numeric>
      {content}
    </TableCellValue>
  )
}
