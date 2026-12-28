import type {
  Activity,
  ActivityListItem,
  ActivityModule,
  IntakeActivity
} from '@pierre/shared/activities'

import type { ActivityTarget } from '@/features/activity/lib/activity-rail-context'
import type { ReaderTarget } from '@/features/activity/lib/reader-target'
import type { UpdateEntry } from '@/features/updates/types'

export type IntakeReaderContent = {
  title: string
  note?: string
  submissionId?: string
  values?: NonNullable<IntakeActivity['details']>['valeurs']
  files?: NonNullable<IntakeActivity['details']>['fichiers']
}
export type FeedEntry =
  | { kind: 'activity'; row: ActivityListItem }
  | { kind: 'update'; entry: UpdateEntry; isRead: boolean }

const MOD_META: Record<ActivityModule, [string, string]> = {
  reclamations: ['Réclamations', 'tickets'],
  a_qualifier: ['Réclamations', 'tickets'],
  impayes: ['Impayés', 'repayment'],
  bail: ['Bail', 'bail'],
  relocation: ['Relocation', 'relocation'],
  assurances: ['Assurances', 'insurance'],
  automatisations: ['Automatisations', 'automations'],
  collectes: ['Collectes', 'intake'],
  campagnes: ['Traitements de masse', 'bulk']
}
const INSPECTOR_VIEWS = new Set<ActivityTarget['view']>([
  'tickets',
  'repayment',
  'insurance',
  'relocation'
])

export function activityRowKey(r: Pick<ActivityListItem, 'id' | 'boost'>): number | string {
  return r.boost ? `boost:${r.id}:${r.boost.reactor}` : r.id
}
export function feedEntryKey(e: FeedEntry) {
  return e.kind === 'update' ? `update:${e.entry.slug}` : `activity:${activityRowKey(e.row)}`
}
export function feedEntryDate(e: FeedEntry) {
  return e.kind === 'update'
    ? `${e.entry.date}T12:00:00`
    : (e.row.boost?.reactedAt ?? e.row.occurredAt)
}
export function feedEntryIsRead(e: FeedEntry) {
  return e.kind === 'update' ? e.isRead : e.row.read
}
export function compareFeedEntriesDesc(a: FeedEntry, b: FeedEntry) {
  return (
    new Date(feedEntryDate(b)).getTime() - new Date(feedEntryDate(a)).getTime() ||
    feedEntryKey(b).localeCompare(feedEntryKey(a))
  )
}
export function moduleLabel(m: ActivityModule) {
  return MOD_META[m][0]
}
export function moduleKey(m: ActivityModule) {
  return MOD_META[m][1]
}

export function activityToTarget(r: Activity): ActivityTarget | null {
  const ref = r.targetRef
  if (!ref) return null
  if (r.module === 'reclamations') return { view: 'tickets', id_reclamation: ref, activityId: r.id }
  if (r.module === 'impayes')
    return {
      view: 'repayment',
      tenantId: ref,
      clientId: r.id_client,
      activityId: r.id
    }
  if (r.module === 'assurances')
    return { view: 'insurance', id_bail: r.id_bail ?? ref, activityId: r.id }
  if (r.module === 'relocation' && r.id_lot)
    return {
      view: 'relocation',
      id_lot: r.id_lot,
      rotationId: ref,
      activityId: r.id
    }
  if (r.module === 'automatisations')
    return { view: 'automations', automationId: ref, activityId: r.id }
  return null
}

function resolveAction(entry: FeedEntry) {
  if (entry.kind === 'update') {
    const { slug, title, date } = entry.entry
    return {
      kind: 'reader' as const,
      target: { kind: 'update' as const, slug, title, date }
    }
  }
  const r = entry.row
  if (r.type === 'automatisation')
    return r.content.trim() ? { kind: 'report' as const, html: r.content } : null
  if (r.type === 'collecte' && r.targetRef) {
    const d = r.details
    const content: IntakeReaderContent = {
      title: r.subject || 'Collecte',
      ...(r.content ? { note: r.content } : {}),
      ...(d?.id_soumission ? { submissionId: d.id_soumission } : {}),
      ...(d?.valeurs ? { values: d.valeurs } : {}),
      ...(d?.fichiers ? { files: d.fichiers } : {})
    }
    const target: ReaderTarget = {
      kind: 'intake',
      intakeId: r.targetRef,
      title: content.title,
      date: r.occurredAt,
      content
    }
    return { kind: 'reader' as const, target }
  }
  const target = activityToTarget(r)
  return target && INSPECTOR_VIEWS.has(target.view) ? { kind: 'context' as const, target } : null
}

export function canOpenFeedEntry(entry: FeedEntry) {
  return resolveAction(entry) !== null
}

export function openFeedEntry(
  entry: FeedEntry,
  deps: {
    openReader: (t: ReaderTarget) => void
    openContextTarget: (t: ActivityTarget) => void
    markEntryRead: (e: FeedEntry) => Promise<void> | void
    closeRail?: () => void
  }
) {
  const action = resolveAction(entry)
  if (!action) return
  if (action.kind === 'reader') deps.openReader(action.target)
  else if (action.kind === 'report') {
    deps.closeRail?.()
    void window.api?.openAutomationReport({ html: action.html })
  } else deps.openContextTarget(action.target)
  if (!feedEntryIsRead(entry)) void deps.markEntryRead(entry)
}
