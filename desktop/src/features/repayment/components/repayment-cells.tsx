import { Tag } from 'lucide-react'
import type { ReactNode } from 'react'

import { CaseBucketBadge } from '@/shared/components/inspector/case-bucket-badge'
import { CollaboratorChip } from '@/shared/components/inspector/collaborator-chip'
import { TableCellValue } from '@/shared/components/table/table-cell-value'
import { Badge } from '@/shared/components/ui/badge'
import {
  type ColumnValuesConfig,
  columnValueStyleToBadge,
  findColumnValueStyle,
  normalizeColumnValueKey,
  resolveColumnValueBadgeDefaults,
  resolveTicketValueDisplay
} from '@/shared/lib/ui-settings/tickets-table'
import { cn } from '@/shared/lib/utils'

import { formatDebtRentRatioMonths, formatEuro } from '../lib/format-repayment'
import { getRepaymentActionMeta, type RepaymentActionId } from '../lib/repayment-action'
import { getRepaymentBucketMeta, type RepaymentBucketId } from '../lib/repayment-bucket'
import { getRepaymentTagMeta } from '../lib/repayment-tags'

export function DebtAmountCell({ amount, className }: { amount: number; className?: string }) {
  return (
    <span className={cn('truncate tabular-nums', className)}>
      {amount > 0 ? formatEuro(amount) : '—'}
    </span>
  )
}

export function DebtRentRatioCell({
  ratio,
  columnValues
}: {
  ratio: number | null | undefined
  columnValues?: ColumnValuesConfig
}) {
  if (ratio == null || ratio <= 0) {
    return <span className="text-muted-foreground truncate tabular-nums">—</span>
  }
  const display = resolveTicketValueDisplay(
    'ratio_dette_loyer',
    formatDebtRentRatioMonths(ratio),
    columnValues
  )
  return <TableCellValue display={display} numeric />
}

export function RepaymentActionBadge({
  action,
  columnValues,
  className
}: {
  action: RepaymentActionId
  columnValues?: ColumnValuesConfig
  className?: string
}) {
  const meta = getRepaymentActionMeta(action)
  const columnStyle = findColumnValueStyle(
    columnValues,
    'derniere_action_realisee',
    normalizeColumnValueKey(meta.label)
  )
  if (columnStyle) {
    return (
      <TableCellValue
        display={{
          text: meta.label,
          badgeStyle: columnValueStyleToBadge(columnStyle, resolveColumnValueBadgeDefaults())
        }}
        className={className}
      />
    )
  }
  return (
    <Badge variant="outline" className={cn('max-w-full min-w-0', className)}>
      <span className="truncate">{meta.label}</span>
    </Badge>
  )
}

export function RepaymentActionCell({
  action,
  columnValues
}: {
  action: RepaymentActionId
  columnValues?: ColumnValuesConfig
}) {
  return <RepaymentActionBadge action={action} columnValues={columnValues} className="max-w-full" />
}

export function RepaymentBucketBadge({
  bucket,
  columnValues,
  icon,
  className
}: {
  bucket: RepaymentBucketId
  columnValues?: ColumnValuesConfig
  icon?: ReactNode
  className?: string
}) {
  const meta = getRepaymentBucketMeta(bucket)
  return (
    <CaseBucketBadge bucket={meta} columnValues={columnValues} icon={icon} className={className} />
  )
}

export function RepaymentBucketCell({
  value,
  columnValues
}: {
  value: RepaymentBucketId
  columnValues?: ColumnValuesConfig
}) {
  const { label } = getRepaymentBucketMeta(value)
  const hasStyle = Boolean(
    findColumnValueStyle(columnValues, 'bucket', normalizeColumnValueKey(label))
  )
  return (
    <div data-repayment-status-cell className="min-w-0">
      {hasStyle ? (
        <Badge variant="secondary" className="max-w-full min-w-0">
          <span className="truncate">{label}</span>
        </Badge>
      ) : (
        <span className="truncate">{label}</span>
      )}
    </div>
  )
}

export function RepaymentCellValue({
  column,
  value,
  columnValues,
  numeric,
  className
}: {
  column: string
  value: unknown
  columnValues?: ColumnValuesConfig
  numeric?: boolean
  className?: string
}) {
  const display = resolveTicketValueDisplay(column, value, columnValues)
  return <TableCellValue display={display} numeric={numeric} className={className} />
}

export function RepaymentGestionnaireCell({ identity }: { identity: string }) {
  if (!identity) return <span>—</span>
  return (
    <CollaboratorChip
      identity={identity}
      title={identity.includes('@') ? identity : undefined}
      className="max-w-full"
    />
  )
}

export function RepaymentTagBadge({ tag, className }: { tag: string; className?: string }) {
  const meta = getRepaymentTagMeta(tag)
  return (
    <Badge variant="secondary" className={cn('max-w-full min-w-0', className)}>
      <Tag data-icon="inline-start" aria-hidden />
      <span className="truncate">{meta.label}</span>
    </Badge>
  )
}
