import type { Activity } from '@pierre/shared/activities'
import type { AutomationRecord } from '@pierre/shared/automations'

import { instanceTimezone } from '@/shared/lib/instance-customization'

function formatRunDate(iso: string) {
  return new Intl.DateTimeFormat('fr-FR', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    timeZone: instanceTimezone()
  }).format(new Date(iso))
}

export function buildAutomationRunEntries(
  a: AutomationRecord,
  rows: Activity[],
  limit = a.config.maxReports
) {
  return [...rows]
    .toSorted((x, y) => Date.parse(y.occurredAt) - Date.parse(x.occurredAt))
    .slice(0, limit)
    .map((r) => ({
      id: r.id,
      date: r.occurredAt,
      label: formatRunDate(r.occurredAt),
      subtitle: 'Rapport',
      target: {
        kind: 'automation' as const,
        activityId: r.id,
        automationId: a.id,
        title: r.subject || a.name,
        content: r.content || undefined,
        date: r.occurredAt
      }
    }))
}
