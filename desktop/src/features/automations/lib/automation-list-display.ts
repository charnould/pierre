import type { AutomationRecord } from '@pierre/shared/automations'

import { formatShortDateTime } from '@/shared/lib/format-fr'
import { COLUMN_VALUE_COLOR_GROUPS } from '@/shared/lib/ui-settings/column-value-palette'
import {
  columnValueStyleToBadge,
  resolveColumnValueBadgeDefaults,
  type TicketValueDisplay
} from '@/shared/lib/ui-settings/tickets-table'

const BADGE_DEFAULTS = resolveColumnValueBadgeDefaults()

export function formatGenerationDate(iso: string | null | undefined): string {
  return !iso || Number.isNaN(Date.parse(iso)) ? '—' : formatShortDateTime(iso)
}

export function lastGenerationStatusLabel(a: AutomationRecord): string {
  return a.lastRunStatus === 'success' ? 'Succès' : a.lastRunStatus === 'error' ? 'En échec' : '—'
}

export function runOutcomeDisplay(automation: AutomationRecord): TicketValueDisplay | null {
  const text = lastGenerationStatusLabel(automation)
  if (text === '—') return null
  const id = automation.lastRunStatus === 'error' ? 'crimson' : 'emerald'
  const style = COLUMN_VALUE_COLOR_GROUPS.find((g) => g.id === id)?.variants[0]
  return style ? { text, badgeStyle: columnValueStyleToBadge(style, BADGE_DEFAULTS) } : { text }
}
