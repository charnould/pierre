import { formatTimelineGutterDate } from './activity-notification-date'
import type { InspectorTimelineEntry } from './inspector-timeline'

const SEVEN_DAYS_MS = 7 * 86_400_000
const FIFTEEN_MINUTES_MS = 15 * 60_000

export type WorkOrderMeta = {
  prestataire?: string
  contexte?: string
  corps_etat?: string[]
}

type DayFlags = {
  showDay: boolean
  newDay: boolean
}

export type TimelineEpisode = (
  | {
      kind: 'attestation_bundle'
      id: string
      date: string
      attestation: InspectorTimelineEntry
      inbound: InspectorTimelineEntry
    }
  | {
      kind: 'thread_bundle'
      id: string
      date: string
      entries: readonly InspectorTimelineEntry[]
      defaultCollapsed: boolean
    }
  | {
      kind: 'mutation_cluster'
      id: string
      date: string
      actor: string
      entries: readonly InspectorTimelineEntry[]
      defaultExpanded: boolean
    }
  | {
      kind: 'entry'
      id: string
      date: string
      entry: InspectorTimelineEntry
    }
) &
  DayFlags

function entryActivityId(entry: InspectorTimelineEntry): number | null {
  if (entry.kind === 'activity') return entry.row.id
  if (entry.kind === 'timeline' && typeof entry.event.id_activite === 'number') {
    return entry.event.id_activite
  }
  return null
}

function entryType(entry: InspectorTimelineEntry): string {
  if (entry.kind === 'activity') return entry.row.type
  if (entry.kind === 'movement') return 'movement'
  return entry.event.type
}

function entryAuthor(entry: InspectorTimelineEntry): string {
  if (entry.kind === 'activity') return entry.row.author
  if (entry.kind === 'movement') return 'erp'
  return entry.event.acteur
}

function entryThreadKey(entry: InspectorTimelineEntry): string | null {
  if (entry.kind === 'activity') {
    return entry.row.threadId != null ? `thread:${entry.row.threadId}` : null
  }
  if (entry.kind === 'timeline' && typeof entry.event.fil === 'string' && entry.event.fil) {
    return `fil:${entry.event.fil}`
  }
  return null
}

function isMessageEntry(entry: InspectorTimelineEntry): boolean {
  const type = entryType(entry)
  return type === 'message_sortant' || type === 'message_entrant'
}

function isInboundMessage(entry: InspectorTimelineEntry): boolean {
  return entryType(entry) === 'message_entrant'
}

function isAttestationEntry(entry: InspectorTimelineEntry): boolean {
  return entryType(entry) === 'attestation_assurance'
}

function isChangeEntry(entry: InspectorTimelineEntry): boolean {
  return entryType(entry) === 'changement'
}

function entryTimestampMs(entry: InspectorTimelineEntry): number | null {
  return formatTimelineGutterDate(entry.date).timestampMs
}

function canWeldAttestationAndInbound(
  attestation: InspectorTimelineEntry,
  inbound: InspectorTimelineEntry
): boolean {
  if (!isAttestationEntry(attestation) || !isInboundMessage(inbound)) return false
  if (attestation.domain !== inbound.domain) return false
  if (attestation.ref && inbound.ref && attestation.ref !== inbound.ref) return false
  const attThread = entryThreadKey(attestation)
  const inThread = entryThreadKey(inbound)
  if (attThread && inThread && attThread === inThread) return true
  const attMs = entryTimestampMs(attestation)
  const inMs = entryTimestampMs(inbound)
  if (attMs == null || inMs == null) return false
  const delta = attMs - inMs
  return delta >= 0 && delta <= SEVEN_DAYS_MS
}

function isAlertingMessage(entry: InspectorTimelineEntry): boolean {
  if (entry.kind === 'activity' && entry.row.type === 'message_sortant') {
    return entry.row.status === 'echoue' || entry.row.status === 'impossible'
  }
  if (entry.kind === 'timeline' && entry.event.type === 'message_sortant') {
    const statut = entry.event['statut']
    return statut === 'echoue' || statut === 'impossible'
  }
  return false
}

/**
 * Indexes `nom_prestataire`, `contexte_intervention` and MARIO `corps_etat` from `bon_travaux.emis` rows
 * so `bon_travaux.demarre` / `termine` / `solde` lines display rich business context.
 */
export function indexWorkOrderMeta(
  entries: readonly InspectorTimelineEntry[]
): ReadonlyMap<string, WorkOrderMeta> {
  const map = new Map<string, WorkOrderMeta>()
  for (const entry of entries) {
    if (entry.kind !== 'timeline' || !entry.event.type.startsWith('bon_travaux.')) continue
    const ref = entry.event.ref
    if (!ref) continue
    const prestataire =
      typeof entry.event['nom_prestataire'] === 'string'
        ? entry.event['nom_prestataire'].trim()
        : ''
    const contexte =
      typeof entry.event['contexte_intervention'] === 'string'
        ? entry.event['contexte_intervention'].trim()
        : ''
    const rawCorps = entry.event['corps_etat']
    const corps_etat = Array.isArray(rawCorps)
      ? rawCorps.map((item) => (typeof item === 'string' ? item.trim() : '')).filter(Boolean)
      : []
    if (!prestataire && !contexte && corps_etat.length === 0) continue
    const prev = map.get(ref)
    map.set(ref, {
      prestataire: prestataire || prev?.prestataire,
      contexte: contexte || prev?.contexte,
      corps_etat: corps_etat.length > 0 ? corps_etat : prev?.corps_etat
    })
  }
  return map
}

/**
 * Pure causal episode & day-deduplication projection for all PIERRE Inspector timelines.
 * Zero horizontal dividers, zero per-card auto-collapse, date shown once per calendar day.
 */
export function groupTimelineEpisodes(
  entries: readonly InspectorTimelineEntry[],
  options: { highlightActivityId?: number } = {}
): TimelineEpisode[] {
  const { highlightActivityId } = options
  if (entries.length === 0) return []

  const output: TimelineEpisode[] = []
  let prevDayKey: string | null = null

  const pushWithDayFlags = (
    episode:
      | Omit<Extract<TimelineEpisode, { kind: 'attestation_bundle' }>, keyof DayFlags>
      | Omit<Extract<TimelineEpisode, { kind: 'thread_bundle' }>, keyof DayFlags>
      | Omit<Extract<TimelineEpisode, { kind: 'mutation_cluster' }>, keyof DayFlags>
      | Omit<Extract<TimelineEpisode, { kind: 'entry' }>, keyof DayFlags>
  ) => {
    const dayKey = formatTimelineGutterDate(episode.date).dayKey
    const showDay = !dayKey || dayKey !== prevDayKey
    const newDay = prevDayKey !== null && showDay
    if (dayKey) prevDayKey = dayKey
    output.push({ ...episode, showDay, newDay })
  }

  let index = 0
  while (index < entries.length) {
    const current = entries[index]
    const next = entries[index + 1]

    // 1. Attestation + triggering inbound tenant email -> single welded Liasse
    if (next && canWeldAttestationAndInbound(current, next)) {
      pushWithDayFlags({
        kind: 'attestation_bundle',
        id: `bundle:${current.id}:${next.id}`,
        date: current.date,
        attestation: current,
        inbound: next
      })
      index += 2
      continue
    }

    // 2. Consecutive messages sharing the same threadId / fil -> thread bundle
    const threadKey = isMessageEntry(current) ? entryThreadKey(current) : null
    if (threadKey) {
      const group: InspectorTimelineEntry[] = [current]
      let cursor = index + 1
      while (cursor < entries.length) {
        const candidate = entries[cursor]
        if (!isMessageEntry(candidate) || entryThreadKey(candidate) !== threadKey) break
        group.push(candidate)
        cursor += 1
      }
      if (group.length >= 2) {
        const containsHighlight =
          highlightActivityId != null &&
          group.some((item) => entryActivityId(item) === highlightActivityId)
        const latest = group[0]
        const needsAttention = isInboundMessage(latest) || isAlertingMessage(latest)
        pushWithDayFlags({
          kind: 'thread_bundle',
          id: `thread:${threadKey}:${latest.id}`,
          date: latest.date,
          entries: group,
          defaultCollapsed: !containsHighlight && !needsAttention && output.length >= 1
        })
        index = cursor
        continue
      }
    }

    // 3. Consecutive changes by the same actor within 15 minutes -> condensed mutation cluster
    if (isChangeEntry(current)) {
      const actor = entryAuthor(current)
      const group: InspectorTimelineEntry[] = [current]
      let prevMs = entryTimestampMs(current)
      let cursor = index + 1
      while (cursor < entries.length) {
        const candidate = entries[cursor]
        if (!isChangeEntry(candidate) || entryAuthor(candidate) !== actor) break
        const candMs = entryTimestampMs(candidate)
        if (prevMs != null && candMs != null && Math.abs(prevMs - candMs) > FIFTEEN_MINUTES_MS) {
          break
        }
        group.push(candidate)
        prevMs = candMs
        cursor += 1
      }
      if (group.length >= 2) {
        const containsHighlight =
          highlightActivityId != null &&
          group.some((item) => entryActivityId(item) === highlightActivityId)
        pushWithDayFlags({
          kind: 'mutation_cluster',
          id: `cluster:${current.id}:${group.length}`,
          date: current.date,
          actor,
          entries: group,
          defaultExpanded: containsHighlight
        })
        index = cursor
        continue
      }
    }

    // 4. Standalone entry (never auto-collapsed)
    pushWithDayFlags({
      kind: 'entry',
      id: current.id,
      date: current.date,
      entry: current
    })
    index += 1
  }

  return output
}
