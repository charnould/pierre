import type * as Bulk from '@pierre/shared/bulk-operations'

import { formatBulkOperationDate, MEDIUM_LABELS } from '@/features/bulk/lib/labels'
import type { TableCellDisplay } from '@/shared/components/table/table-cell-value'
import { COLUMN_VALUE_COLOR_GROUPS } from '@/shared/lib/ui-settings/column-value-palette'
import {
  columnValueStyleToBadge,
  resolveColumnValueBadgeDefaults
} from '@/shared/lib/ui-settings/tickets-table'

export const BULK_MODE_LABELS: Record<Bulk.BulkExecutionMode, string> = {
  send: 'Avec envoi',
  apply_without_send: 'Sans envoi'
}
export const BULK_RUN_STATUS_LABELS: Record<Bulk.BulkRunReportStatus, string> = {
  in_progress: 'En cours',
  ok: 'Réussi',
  ko: 'Échoué',
  partial: 'Partiel'
}
export const BULK_ITEM_STATUS_LABELS: Record<Bulk.BulkItemReportStatus, string> = {
  in_progress: 'En cours',
  ok: 'Réussi',
  ko: 'Échoué'
}

const BADGE_DEFAULTS = resolveColumnValueBadgeDefaults()
const PALETTE: Record<Bulk.BulkItemReportStatus, 'emerald' | 'crimson' | 'amber'> = {
  ok: 'emerald',
  ko: 'crimson',
  in_progress: 'amber'
}
const OUTCOMES: Record<string, string> = {
  accepted: 'Accepté',
  applied: 'Appliqué',
  completed: 'Parcours terminé',
  delivered: 'Distribué',
  delivery_timeout: 'Livraison non confirmée',
  final_failure: 'Échec définitif',
  no_usable_route: 'Sans route exploitable',
  reply_timeout: 'Sans réponse dans le délai',
  send_failed: 'Envoi refusé'
}

export function reportItemStatusDisplay(status: Bulk.BulkItemReportStatus): TableCellDisplay {
  const style = COLUMN_VALUE_COLOR_GROUPS.find((g) => g.id === PALETTE[status])?.variants[0]
  return {
    text: BULK_ITEM_STATUS_LABELS[status],
    badgeStyle: style ? columnValueStyleToBadge(style, BADGE_DEFAULTS) : undefined
  }
}

export function bulkReportRunMeta({ actor, mode, counts: c }: Bulk.BulkReportSummary): string[] {
  return [
    actor,
    BULK_MODE_LABELS[mode],
    String(c.total),
    `${c.ok} réussi${c.ok === 1 ? '' : 's'}`,
    `${c.ko} échoué${c.ko === 1 ? '' : 's'}`,
    ...(c.inProgress > 0 ? [`${c.inProgress} en cours`] : [])
  ]
}

export function formatBulkReportRunSummary(r: Bulk.BulkReportSummary) {
  return [formatBulkOperationDate(r.confirmedAt), ...bulkReportRunMeta(r)].join(' · ')
}

export function reportItemChannel(item: Bulk.BulkReportItem): string {
  if (item.mode === 'apply_without_send') return BULK_MODE_LABELS[item.mode]
  if (item.payload.kind === 'rich_rcs') return MEDIUM_LABELS.rcs
  const m = item.payload.row.route?.medium
  return m && m in MEDIUM_LABELS ? MEDIUM_LABELS[m] : BULK_MODE_LABELS[item.mode]
}

export function reportItemOutcome(item: Bulk.BulkReportItem): string {
  if (
    item.reportStatus === 'in_progress' &&
    item.payload.kind === 'rich_rcs' &&
    item.payload.stage === 'rich_wait_reply'
  ) {
    return 'En attente d’une réponse'
  }
  const code = item.outcome?.code
  return typeof code === 'string'
    ? (OUTCOMES[code] ?? code)
    : item.reportStatus === 'in_progress'
      ? 'En attente'
      : '—'
}

export function reportItemDetail(item: Bulk.BulkReportItem): string {
  if (item.lastError) return item.lastError
  if (item.payload.kind === 'rich_rcs') {
    const last = item.payload.responseHistory.at(-1)
    const choice = last?.label ?? last?.postback
    return choice ? `A choisi « ${choice} »` : `Message ${item.payload.nodeId}`
  }
  const skipped = item.outcome && 'skippedSteps' in item.outcome ? item.outcome.skippedSteps : []
  if (skipped.length > 0)
    return `${skipped.length} ${skipped.length === 1 ? 'canal écarté' : 'canaux écartés'}`
  return item.attempts > 0 ? `${item.attempts} tentative${item.attempts === 1 ? '' : 's'}` : '—'
}
