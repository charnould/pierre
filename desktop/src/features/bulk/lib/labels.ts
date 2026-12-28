import type { BulkMedium, PreviewRow, PreviewStepReason } from '@pierre/shared/bulk-operations'

import { formatDateTime } from '@/shared/lib/format-fr'

export const MEDIUM_LABELS: Record<BulkMedium, string> = {
  rcs: 'RCS',
  sms: 'SMS',
  email: 'Courriel',
  courrier: 'Lettre postale simple',
  lrar: 'Lettre avec accusé de réception',
  lre: 'Lettre recommandée électronique (LRE)'
}

export const PREVIEW_STATUS_LABELS = {
  eligible: 'Éligible',
  no_usable_route: 'Sans route exploitable'
} as const

const REASON_TEXT = {
  missing_destination: 'coordonnée absente',
  unverified_contact: 'coordonnée non vérifiée',
  invalid_contact: 'coordonnée invalide',
  missing_content: 'contenu absent',
  missing_file: 'fichier Word absent'
} as const

export function previewStepReasonLabel(r: PreviewStepReason): string {
  return r.code === 'incompatible_contact'
    ? `coordonnée incompatible (${r.status})`
    : r.code === 'missing_placeholders'
      ? `données manquantes : ${r.placeholders.join(', ')}`
      : REASON_TEXT[r.code]
}

export function previewChannelTotals(rows: PreviewRow[]): Partial<Record<BulkMedium, number>> {
  const totals: Partial<Record<BulkMedium, number>> = {}
  for (const row of rows) {
    if (row.route) totals[row.route.medium] = (totals[row.route.medium] ?? 0) + 1
  }
  return totals
}

export function formatPreviewChannelTotals(channels: Partial<Record<BulkMedium, number>>) {
  return Object.entries(channels)
    .map(([m, total]) => `${MEDIUM_LABELS[m as BulkMedium]} : ${total}`)
    .join(' · ')
}

export function formatBulkOperationDate(iso?: string | null) {
  return iso && !Number.isNaN(Date.parse(iso)) ? formatDateTime(iso) : '—'
}
