import type { Activity, ActivityModule } from '@pierre/shared/activities'
import type { LedgerMovementRow } from '@pierre/shared/ledger'
import type { TimelineEvent } from '@pierre/shared/timeline'

export const TIMELINE_DOMAIN_LABELS = {
  assurances: 'Assurances',
  relocation: 'Relocation',
  reclamations: 'Réclamations',
  comptes: 'Comptes',
  baux: 'Baux',
  travaux: 'Travaux',
  candidatures: 'Candidatures',
  autres: 'Autres'
} as const

export type TimelineDomain = keyof typeof TIMELINE_DOMAIN_LABELS
export const TIMELINE_DOMAINS = Object.keys(TIMELINE_DOMAIN_LABELS) as TimelineDomain[]

type BaseEntry = {
  id: string
  date: string
  domain: TimelineDomain
  ref: string
  isCurrentCase: boolean
  provenance?: string
}

export type InspectorTimelineEntry =
  | (BaseEntry & { kind: 'activity'; row: Activity })
  | (BaseEntry & {
      kind: 'movement'
      domain: 'comptes'
      row: LedgerMovementRow
      balanceAfter: number
      balanceDelta: number | null
    })
  | (BaseEntry & { kind: 'timeline'; event: TimelineEvent })

export type InspectorTimelineFilter =
  { mode: 'all' } | { mode: 'case' } | { mode: 'domains'; domains: ReadonlySet<TimelineDomain> }

const MOD_DOMAINS: Record<string, TimelineDomain> = {
  assurances: 'assurances',
  relocation: 'relocation',
  reclamations: 'reclamations',
  impayes: 'comptes',
  bail: 'baux'
}

const PREFIX_META: ReadonlyArray<readonly [string, TimelineDomain, string, boolean?]> = [
  ['reclamation.', 'reclamations', 'Réclamation', true],
  ['bail.', 'baux', 'Bail'],
  ['commande.', 'travaux', 'Travaux', true],
  ['compte.', 'comptes', 'Compte'],
  ['candidature.', 'candidatures', 'Candidature', true]
]

const MOD_PROV: Record<string, string> = {
  assurances: 'Assurances',
  relocation: 'Relocation',
  impayes: 'Impayés',
  collectes: 'Formulaire',
  campagnes: 'Campagne',
  automatisations: 'Rapport'
}

function modDomain(m: ActivityModule | (string & {}) | undefined): TimelineDomain {
  return (m ? MOD_DOMAINS[m] : undefined) ?? 'autres'
}

export function domainForTimelineEvent(ev: TimelineEvent): TimelineDomain {
  if (ev.type === 'attestation_assurance') return 'assurances'
  const hit = PREFIX_META.find(([p]) => ev.type.startsWith(p))
  if (hit) return hit[1]
  return ev.module
    ? modDomain(ev.module)
    : ev.type.startsWith('dossier_impayes')
      ? 'comptes'
      : 'autres'
}

function modProv(m: string | undefined, ref: string, fallback: string) {
  return m === 'reclamations' && ref
    ? `Réclamation · ${ref}`
    : ((m ? MOD_PROV[m] : undefined) ?? fallback)
}

function eventProv(ev: TimelineEvent): string {
  if (ev.type === 'attestation_assurance') return 'Assurances'
  const hit = PREFIX_META.find(([p]) => ev.type.startsWith(p))
  if (hit && (!hit[3] || ev.ref)) return hit[3] ? `${hit[2]} · ${ev.ref}` : hit[2]
  return modProv(ev.module, ev.ref, TIMELINE_DOMAIN_LABELS[domainForTimelineEvent(ev)])
}

type MergeOptions = {
  /** Absents : aucun événement n’est « ce dossier ». */
  currentRef?: string
  currentModule?: 'reclamations' | 'impayes' | 'relocation' | 'assurances'
  currentRotationRefs?: ReadonlySet<string>
  caseActivities: ReadonlyArray<{ id: string; date: string; row: Activity }>
  fallbackActivity?: { id: string; date: string; row: Activity } | null
  movements?: ReadonlyArray<{
    id: string
    date: string
    row: LedgerMovementRow
    balanceAfter: number
    balanceDelta: number | null
  }>
  timelineEvents?: readonly TimelineEvent[]
}

export function mergeInspectorTimeline(opt: MergeOptions): InspectorTimelineEntry[] {
  const { currentRef: ref, currentModule: mod, currentRotationRefs: rot } = opt
  const entries: InspectorTimelineEntry[] = []
  const seenAct = new Set<number>()
  const seenMov = new Set<string>()
  let hasClaim = false

  for (const { id, date, row } of opt.caseActivities) {
    seenAct.add(row.id)
    const isCurrent =
      mod === 'impayes' ? row.module === 'impayes' : row.module === mod && row.targetRef === ref
    entries.push({
      kind: 'activity',
      id,
      date,
      domain: modDomain(row.module),
      ref: row.targetRef,
      isCurrentCase: isCurrent,
      provenance: isCurrent ? undefined : modProv(row.module, row.targetRef, 'Suivi'),
      row
    })
  }

  for (const m of opt.movements ?? []) {
    const movRef = typeof m.row['id_ecriture'] === 'string' ? m.row['id_ecriture'].trim() : ''
    if (movRef) seenMov.add(movRef)
    entries.push({
      kind: 'movement',
      ...m,
      domain: 'comptes',
      ref: movRef,
      isCurrentCase: mod === 'impayes',
      provenance: mod === 'impayes' ? undefined : 'Compte'
    })
  }

  for (const [i, ev] of (opt.timelineEvents ?? []).entries()) {
    if (
      (ev.id_activite != null && seenAct.has(ev.id_activite)) ||
      (ev.type.startsWith('compte.') && ev.ref && seenMov.has(ev.ref))
    ) {
      continue
    }
    if (mod === 'reclamations' && ev.type === 'reclamation.creee' && ev.ref === ref) hasClaim = true
    const isCurrent =
      mod === 'impayes'
        ? ev.type.startsWith('compte.') || ev.module === 'impayes'
        : mod === 'reclamations'
          ? (ev.type.startsWith('reclamation.') || ev.module === 'reclamations') && ev.ref === ref
          : mod === 'relocation'
            ? (ev.module === 'relocation' && ev.ref === ref) || Boolean(rot?.has(ev.ref))
            : ev.module === 'assurances' && ev.ref === ref
    entries.push({
      kind: 'timeline',
      id:
        ev.id_activite != null
          ? `timeline-activity:${ev.id_activite}`
          : `timeline:${ev.type}:${ev.ref}:${ev.date}:${i}`,
      date: ev.date,
      domain: domainForTimelineEvent(ev),
      ref: ev.ref,
      isCurrentCase: isCurrent,
      provenance: isCurrent ? undefined : eventProv(ev),
      event: ev
    })
  }

  if (opt.fallbackActivity && !hasClaim) {
    entries.push({
      kind: 'activity',
      ...opt.fallbackActivity,
      domain: 'reclamations',
      ref: ref ?? '',
      isCurrentCase: true
    })
  }

  return entries.toSorted((a, b) => b.date.localeCompare(a.date) || b.id.localeCompare(a.id))
}

export function countTimelineDomains(
  entries: readonly InspectorTimelineEntry[]
): Record<TimelineDomain, number> {
  const counts = Object.fromEntries(TIMELINE_DOMAINS.map((d) => [d, 0])) as Record<
    TimelineDomain,
    number
  >
  for (const e of entries) counts[e.domain] += 1
  return counts
}

export function filterInspectorTimeline(
  entries: readonly InspectorTimelineEntry[],
  filter: InspectorTimelineFilter
) {
  return filter.mode === 'all'
    ? [...entries]
    : filter.mode === 'case'
      ? entries.filter((e) => e.isCurrentCase)
      : filter.domains.size === 0
        ? [...entries]
        : entries.filter((e) => filter.domains.has(e.domain))
}

export function toggleTimelineDomainFilter(
  cur: InspectorTimelineFilter,
  domain: TimelineDomain
): InspectorTimelineFilter {
  const next = new Set<TimelineDomain>(cur.mode === 'domains' ? cur.domains : [])
  if (next.has(domain)) next.delete(domain)
  else next.add(domain)
  return next.size === 0 ? { mode: 'all' } : { mode: 'domains', domains: next }
}
