import type { ReaderTarget } from '@/features/activity/lib/reader-target'
import type { UpdateEntry } from '@/features/updates/types'
import type { ActivityTarget } from '@/shared/lib/navigation-snapshot'
import type {
  Activity,
  ActivityListItem,
  ActivityModule,
  IntakeActivity
} from '@/shared/types/activities'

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

export function activityRowKey(row: Pick<ActivityListItem, 'id' | 'boost'>): number | string {
  return row.boost ? `boost:${row.id}:${row.boost.reactor}` : row.id
}

export function feedEntryKey(entry: FeedEntry): string {
  return entry.kind === 'update'
    ? `update:${entry.entry.slug}`
    : `activity:${activityRowKey(entry.row)}`
}

export function feedEntryDate(entry: FeedEntry): string {
  if (entry.kind === 'update') return `${entry.entry.date}T12:00:00`
  return entry.row.boost?.reactedAt ?? entry.row.occurredAt
}

export function feedEntryIsRead(entry: FeedEntry): boolean {
  return entry.kind === 'update' ? entry.isRead : entry.row.read
}

export function moduleLabel(module: ActivityModule): string {
  switch (module) {
    case 'reclamations':
    case 'a_qualifier':
      return 'Réclamations'
    case 'impayes':
      return 'Impayés'
    case 'bail':
      return 'Bail'
    case 'relocation':
      return 'Relocation'
    case 'assurances':
      return 'Assurances'
    case 'automatisations':
      return 'Automatisations'
    case 'collectes':
      return 'Collectes'
    case 'campagnes':
      return 'Traitements de masse'
  }
}

export function activityToTarget(row: Activity): ActivityTarget | null {
  if (!row.targetRef) return null
  if (row.module === 'reclamations') {
    return { view: 'tickets', id_reclamation: row.targetRef, activityId: row.id }
  }
  if (row.module === 'impayes') {
    return {
      view: 'repayment',
      tenantId: row.targetRef,
      clientId: row.id_client,
      activityId: row.id
    }
  }
  if (row.module === 'assurances') {
    return { view: 'insurance', id_bail: row.id_bail ?? row.targetRef, activityId: row.id }
  }
  if (row.module === 'relocation' && row.id_lot) {
    return {
      view: 'relocation',
      id_lot: row.id_lot,
      rotationId: row.targetRef,
      activityId: row.id
    }
  }
  if (row.module === 'automatisations') {
    return { view: 'automations', automationId: row.targetRef, activityId: row.id }
  }
  return null
}

export function canOpenFeedEntry(entry: FeedEntry): boolean {
  if (entry.kind === 'update') return true
  const { row } = entry
  if (row.type === 'automatisation') return Boolean(row.content.trim())
  if (row.type === 'collecte') return Boolean(row.targetRef)
  const target = activityToTarget(row)
  return (
    target?.view === 'tickets' ||
    target?.view === 'repayment' ||
    target?.view === 'insurance' ||
    target?.view === 'relocation'
  )
}

export function openFeedEntry(
  entry: FeedEntry,
  deps: {
    openReader: (target: ReaderTarget) => void
    openContextTarget: (target: ActivityTarget) => void
    markEntryRead: (entry: FeedEntry) => Promise<void> | void
    closeRail?: () => void
  }
): void {
  if (entry.kind === 'update') {
    deps.openReader({
      kind: 'update',
      slug: entry.entry.slug,
      title: entry.entry.title,
      date: entry.entry.date
    })
    if (!entry.isRead) void deps.markEntryRead(entry)
    return
  }

  const { row } = entry

  if (row.type === 'automatisation') {
    deps.closeRail?.()
    if (row.content.trim()) {
      void window.api?.openAutomationReport({ html: row.content })
    }
    if (!row.read) void deps.markEntryRead(entry)
    return
  }

  if (row.type === 'collecte' && row.targetRef) {
    const content: IntakeReaderContent = {
      title: row.subject || 'Collecte',
      ...(row.content ? { note: row.content } : {}),
      ...(row.details?.id_soumission ? { submissionId: row.details.id_soumission } : {}),
      ...(row.details?.valeurs ? { values: row.details.valeurs } : {}),
      ...(row.details?.fichiers ? { files: row.details.fichiers } : {})
    }
    deps.openReader({
      kind: 'intake',
      intakeId: row.targetRef,
      title: content.title,
      date: row.occurredAt,
      content
    })
    if (!row.read) void deps.markEntryRead(entry)
    return
  }

  const target = activityToTarget(row)
  if (
    target?.view !== 'tickets' &&
    target?.view !== 'repayment' &&
    target?.view !== 'insurance' &&
    target?.view !== 'relocation'
  ) {
    return
  }

  deps.openContextTarget(target)
  if (!row.read) void deps.markEntryRead(entry)
}
