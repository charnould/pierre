import type { ActivityModule } from '@pierre/shared/activities'
import type { TimelineEvent } from '@pierre/shared/timeline'

import type { Activity } from '@/shared/types/activities'
import type { LedgerMovementRow } from '@/shared/types/ledger'

export const TIMELINE_DOMAINS = [
  'assurances',
  'relocation',
  'reclamations',
  'comptes',
  'baux',
  'travaux',
  'candidatures',
  'autres'
] as const

export type TimelineDomain = (typeof TIMELINE_DOMAINS)[number]

export const TIMELINE_DOMAIN_LABELS: Record<TimelineDomain, string> = {
  assurances: 'Assurances',
  relocation: 'Relocation',
  reclamations: 'Réclamations',
  comptes: 'Comptes',
  baux: 'Baux',
  travaux: 'Travaux',
  candidatures: 'Candidatures',
  autres: 'Autres'
}

export type InspectorTimelineEntry =
  | {
      kind: 'activity'
      id: string
      date: string
      domain: TimelineDomain
      ref: string
      isCurrentCase: boolean
      provenance?: string
      row: Activity
    }
  | {
      kind: 'movement'
      id: string
      date: string
      domain: 'comptes'
      ref: string
      isCurrentCase: boolean
      provenance?: string
      row: LedgerMovementRow
      balanceAfter: number
      balanceDelta: number | null
    }
  | {
      kind: 'timeline'
      id: string
      date: string
      domain: TimelineDomain
      ref: string
      isCurrentCase: boolean
      provenance?: string
      event: TimelineEvent
    }

export type InspectorTimelineFilter =
  { mode: 'all' } | { mode: 'case' } | { mode: 'domains'; domains: ReadonlySet<TimelineDomain> }

function domainForActivityModule(
  module: ActivityModule | (string & {}) | undefined
): TimelineDomain {
  if (module === 'assurances') return 'assurances'
  if (module === 'relocation') return 'relocation'
  if (module === 'reclamations') return 'reclamations'
  if (module === 'impayes') return 'comptes'
  if (module === 'bail') return 'baux'
  return 'autres'
}

export function domainForTimelineEvent(event: TimelineEvent): TimelineDomain {
  if (event.type === 'attestation_assurance') return 'assurances'
  if (event.type.startsWith('reclamation.')) return 'reclamations'
  if (event.type.startsWith('bail.')) return 'baux'
  if (event.type.startsWith('bon_travaux.')) return 'travaux'
  if (event.type.startsWith('compte.')) return 'comptes'
  if (event.type.startsWith('candidature.')) return 'candidatures'
  if (event.module) return domainForActivityModule(event.module)
  if (event.type.startsWith('dossier_impayes')) return 'comptes'
  return 'autres'
}

function provenanceForTimelineEvent(event: TimelineEvent): string {
  const domain = domainForTimelineEvent(event)
  const label = TIMELINE_DOMAIN_LABELS[domain]
  if (event.type === 'attestation_assurance') return 'Assurances'
  if (event.type.startsWith('reclamation.') && event.ref) return `Réclamation · ${event.ref}`
  if (event.type.startsWith('bon_travaux.') && event.ref) return `Travaux · ${event.ref}`
  if (event.type.startsWith('candidature.') && event.ref) return `Candidature · ${event.ref}`
  if (event.type.startsWith('bail.')) return 'Bail'
  if (event.type.startsWith('compte.')) return 'Compte'
  if (event.module === 'assurances') return 'Assurances'
  if (event.module === 'relocation') return 'Relocation'
  if (event.module === 'reclamations' && event.ref) return `Réclamation · ${event.ref}`
  if (event.module === 'impayes') return 'Impayés'
  if (event.module === 'collectes') return 'Collecte'
  if (event.module === 'campagnes') return 'Campagne'
  if (event.module === 'automatisations') return 'Automatisation'
  return label
}

function provenanceForActivity(row: Activity): string {
  if (row.module === 'assurances') return 'Assurances'
  if (row.module === 'relocation') return 'Relocation'
  if (row.module === 'reclamations' && row.targetRef) return `Réclamation · ${row.targetRef}`
  if (row.module === 'impayes') return 'Impayés'
  if (row.module === 'collectes') return 'Collecte'
  if (row.module === 'campagnes') return 'Campagne'
  if (row.module === 'automatisations') return 'Automatisation'
  return 'Suivi'
}

type MergeOptions = {
  currentRef: string
  currentModule: 'reclamations' | 'impayes' | 'relocation' | 'assurances'
  currentRotationRefs?: ReadonlySet<string>
  caseActivities: ReadonlyArray<{
    id: string
    date: string
    row: Activity
  }>
  fallbackActivity?: {
    id: string
    date: string
    row: Activity
  } | null
  movements?: ReadonlyArray<{
    id: string
    date: string
    row: LedgerMovementRow
    balanceAfter: number
    balanceDelta: number | null
  }>
  timelineEvents?: readonly TimelineEvent[]
}

export function mergeInspectorTimeline(options: MergeOptions): InspectorTimelineEntry[] {
  const entries: InspectorTimelineEntry[] = []
  const seenActivityIds = new Set<number>()
  const seenMovementIds = new Set<string>()
  let hasTimelineClaimCreatedForCurrent = false

  for (const item of options.caseActivities) {
    seenActivityIds.add(item.row.id)
    const domain = domainForActivityModule(item.row.module)
    const isCurrentCase =
      options.currentModule === 'reclamations'
        ? item.row.module === 'reclamations' && item.row.targetRef === options.currentRef
        : options.currentModule === 'relocation'
          ? item.row.module === 'relocation' && item.row.targetRef === options.currentRef
          : options.currentModule === 'assurances'
            ? item.row.module === 'assurances' && item.row.targetRef === options.currentRef
            : item.row.module === 'impayes'
    entries.push({
      kind: 'activity',
      id: item.id,
      date: item.date,
      domain,
      ref: item.row.targetRef,
      isCurrentCase,
      provenance: isCurrentCase ? undefined : provenanceForActivity(item.row),
      row: item.row
    })
  }

  for (const movement of options.movements ?? []) {
    const rawId =
      typeof movement.row.id_ecriture === 'string' ? movement.row.id_ecriture.trim() : ''
    if (rawId) seenMovementIds.add(rawId)
    entries.push({
      kind: 'movement',
      id: movement.id,
      date: movement.date,
      domain: 'comptes',
      ref: rawId,
      isCurrentCase: options.currentModule === 'impayes',
      provenance: options.currentModule === 'impayes' ? undefined : 'Compte',
      row: movement.row,
      balanceAfter: movement.balanceAfter,
      balanceDelta: movement.balanceDelta
    })
  }

  for (let index = 0; index < (options.timelineEvents?.length ?? 0); index += 1) {
    const event = options.timelineEvents![index]
    if (event.id_activite != null && seenActivityIds.has(event.id_activite)) continue
    if (event.type.startsWith('compte.') && event.ref && seenMovementIds.has(event.ref)) continue

    if (
      options.currentModule === 'reclamations' &&
      event.type === 'reclamation.creee' &&
      event.ref === options.currentRef
    ) {
      hasTimelineClaimCreatedForCurrent = true
    }

    const domain = domainForTimelineEvent(event)
    const isCurrentCase =
      options.currentModule === 'reclamations'
        ? (event.type.startsWith('reclamation.') && event.ref === options.currentRef) ||
          (event.module === 'reclamations' && event.ref === options.currentRef)
        : options.currentModule === 'relocation'
          ? (event.module === 'relocation' && event.ref === options.currentRef) ||
            Boolean(options.currentRotationRefs?.has(event.ref))
          : options.currentModule === 'assurances'
            ? event.module === 'assurances' && event.ref === options.currentRef
            : (event.type.startsWith('compte.') && options.currentModule === 'impayes') ||
              event.module === 'impayes'

    entries.push({
      kind: 'timeline',
      id:
        event.id_activite != null
          ? `timeline-activity:${event.id_activite}`
          : `timeline:${event.type}:${event.ref}:${event.date}:${index}`,
      date: event.date,
      domain,
      ref: event.ref,
      isCurrentCase,
      provenance: isCurrentCase ? undefined : provenanceForTimelineEvent(event),
      event
    })
  }

  if (options.fallbackActivity && !hasTimelineClaimCreatedForCurrent) {
    entries.push({
      kind: 'activity',
      id: options.fallbackActivity.id,
      date: options.fallbackActivity.date,
      domain: 'reclamations',
      ref: options.currentRef,
      isCurrentCase: true,
      row: options.fallbackActivity.row
    })
  }

  return entries.sort((a, b) => {
    const dateCmp = b.date.localeCompare(a.date)
    if (dateCmp !== 0) return dateCmp
    return b.id.localeCompare(a.id)
  })
}

export function countTimelineDomains(
  entries: readonly InspectorTimelineEntry[]
): Record<TimelineDomain, number> {
  const counts: Record<TimelineDomain, number> = {
    assurances: 0,
    relocation: 0,
    reclamations: 0,
    comptes: 0,
    baux: 0,
    travaux: 0,
    candidatures: 0,
    autres: 0
  }
  for (const entry of entries) {
    counts[entry.domain] += 1
  }
  return counts
}

export function filterInspectorTimeline(
  entries: readonly InspectorTimelineEntry[],
  filter: InspectorTimelineFilter
): InspectorTimelineEntry[] {
  if (filter.mode === 'all') return [...entries]
  if (filter.mode === 'case') return entries.filter((entry) => entry.isCurrentCase)
  if (filter.domains.size === 0) return [...entries]
  return entries.filter((entry) => filter.domains.has(entry.domain))
}

export function toggleTimelineDomainFilter(
  current: InspectorTimelineFilter,
  domain: TimelineDomain
): InspectorTimelineFilter {
  const next = new Set<TimelineDomain>(current.mode === 'domains' ? current.domains : [])
  if (next.has(domain)) next.delete(domain)
  else next.add(domain)
  return next.size === 0 ? { mode: 'all' } : { mode: 'domains', domains: next }
}
