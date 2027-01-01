import { TableCellValue } from '@/shared/components/table/table-cell-value'
import { Badge } from '@/shared/components/ui/badge'
import { cn } from '@/shared/lib/utils'

export type SignedMetricSeverity = 'normal' | 'warning' | 'critical'
export type SignedMetricParts = { number: string; unit: string }
export type SignedMetricThresholds = { warning: number; critical: number }

const SEVERITY_BADGE_STYLES = {
  warning: { background: '#FDE5A8', color: '#78350F' },
  critical: { background: '#FCD2D2', color: '#8F1818' }
} as const

export function formatSignedDaysParts(days: number): SignedMetricParts {
  return {
    number: days < 0 ? `\u2212${Math.abs(days)}` : days > 0 ? `+${days}` : '0',
    unit: 'j'
  }
}

export function signedMetricSeverity(
  value: number,
  thresholds: SignedMetricThresholds
): SignedMetricSeverity {
  return value >= thresholds.critical
    ? 'critical'
    : value >= thresholds.warning
      ? 'warning'
      : 'normal'
}

export function SignedMetricPill(p: {
  value: number
  parts: SignedMetricParts
  thresholds: SignedMetricThresholds
}) {
  const severity = signedMetricSeverity(p.value, p.thresholds)
  const content = (
    <>
      {p.parts.number}
      <span className="font-normal opacity-70"> {p.parts.unit}</span>
    </>
  )
  if (severity === 'normal') {
    return (
      <Badge variant="outline" className="max-w-full min-w-0">
        <span className={cn('truncate tabular-nums', p.value < 0 && 'text-muted-foreground')}>
          {content}
        </span>
      </Badge>
    )
  }
  return (
    <TableCellValue
      display={{
        text: `${p.parts.number} ${p.parts.unit}`,
        badgeStyle: SEVERITY_BADGE_STYLES[severity]
      }}
      numeric
    >
      {content}
    </TableCellValue>
  )
}
