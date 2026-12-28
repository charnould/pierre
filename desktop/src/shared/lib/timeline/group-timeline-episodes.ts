import { formatTimelineGutterDate } from './activity-notification-date'
import type { InspectorTimelineEntry } from './inspector-timeline'

const SEVEN_DAYS_MS = 7 * 86_400_000
const FIFTEEN_MINUTES_MS = 15 * 60_000

export type WorkOrderMeta = {
  prestataire?: string
  contexte?: string
  metiers?: string[]
}

type EpisodeBody =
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
  | { kind: 'entry'; id: string; date: string; entry: InspectorTimelineEntry }

export type TimelineEpisode = EpisodeBody & {
  showDay: boolean
  newDay: boolean
}

function actId(e: InspectorTimelineEntry) {
  return e.kind === 'activity'
    ? e.row.id
    : e.kind === 'timeline' && typeof e.event.id_activite === 'number'
      ? e.event.id_activite
      : null
}
function typeOf(e: InspectorTimelineEntry) {
  return e.kind === 'activity' ? e.row.type : e.kind === 'movement' ? 'movement' : e.event.type
}
function authorOf(e: InspectorTimelineEntry) {
  return e.kind === 'activity' ? e.row.author : e.kind === 'movement' ? 'erp' : e.event.acteur
}
function threadOf(e: InspectorTimelineEntry) {
  return e.kind === 'activity'
    ? e.row.threadId != null
      ? `thread:${e.row.threadId}`
      : null
    : e.kind === 'timeline' && typeof e.event.fil === 'string' && e.event.fil
      ? `fil:${e.event.fil}`
      : null
}
function isMsg(e: InspectorTimelineEntry) {
  const t = typeOf(e)
  return t === 'message_sortant' || t === 'message_entrant'
}
function isAlert(e: InspectorTimelineEntry) {
  const s =
    e.kind === 'activity' && e.row.type === 'message_sortant'
      ? e.row.status
      : e.kind === 'timeline' && e.event.type === 'message_sortant'
        ? e.event['statut']
        : null
  return s === 'echoue' || s === 'impossible'
}

function canWeld(att: InspectorTimelineEntry, inbound: InspectorTimelineEntry): boolean {
  if (
    typeOf(att) !== 'attestation_assurance' ||
    typeOf(inbound) !== 'message_entrant' ||
    att.domain !== inbound.domain ||
    (att.ref && inbound.ref && att.ref !== inbound.ref)
  ) {
    return false
  }
  const t1 = threadOf(att)
  const t2 = threadOf(inbound)
  if (t1 && t2 && t1 === t2) return true
  const m1 = formatTimelineGutterDate(att.date).timestampMs
  const m2 = formatTimelineGutterDate(inbound.date).timestampMs
  return m1 != null && m2 != null && m1 - m2 >= 0 && m1 - m2 <= SEVEN_DAYS_MS
}

export function indexWorkOrderMeta(
  entries: readonly InspectorTimelineEntry[]
): ReadonlyMap<string, WorkOrderMeta> {
  const map = new Map<string, WorkOrderMeta>()
  for (const e of entries) {
    if (e.kind !== 'timeline' || !e.event.type.startsWith('commande.') || !e.event.ref) continue
    const ev = e.event
    const prestataire =
      typeof ev['nom_prestataire'] === 'string' ? ev['nom_prestataire'].trim() : ''
    const contexte =
      typeof ev['contexte_intervention'] === 'string' ? ev['contexte_intervention'].trim() : ''
    const trades = Array.isArray(ev['metiers'])
      ? ev['metiers'].map((v) => (typeof v === 'string' ? v.trim() : '')).filter(Boolean)
      : []
    if (!prestataire && !contexte && !trades.length) continue
    const prev = map.get(ev.ref)
    map.set(ev.ref, {
      prestataire: prestataire || prev?.prestataire,
      contexte: contexte || prev?.contexte,
      metiers: trades.length ? trades : prev?.metiers
    })
  }
  return map
}

export function groupTimelineEpisodes(
  entries: readonly InspectorTimelineEntry[],
  options: { highlightActivityId?: number } = {}
): TimelineEpisode[] {
  const { highlightActivityId } = options
  const output: TimelineEpisode[] = []
  let prevDayKey: string | null = null
  function hasHi(g: readonly InspectorTimelineEntry[]) {
    return highlightActivityId != null && g.some((e) => actId(e) === highlightActivityId)
  }
  function push(ep: EpisodeBody) {
    const dayKey = formatTimelineGutterDate(ep.date).dayKey
    const showDay = !dayKey || dayKey !== prevDayKey
    const newDay = prevDayKey !== null && showDay
    if (dayKey) prevDayKey = dayKey
    output.push({ ...ep, showDay, newDay })
  }

  for (let i = 0; i < entries.length;) {
    const cur = entries[i]
    if (!cur) break
    const next = entries[i + 1]
    if (next && canWeld(cur, next)) {
      push({
        kind: 'attestation_bundle',
        id: `bundle:${cur.id}:${next.id}`,
        date: cur.date,
        attestation: cur,
        inbound: next
      })
      i += 2
      continue
    }

    const threadKey = isMsg(cur) ? threadOf(cur) : null
    if (threadKey) {
      let end = i + 1
      while (end < entries.length) {
        const candidate = entries[end]
        if (!candidate || !isMsg(candidate) || threadOf(candidate) !== threadKey) break
        end += 1
      }
      if (end - i >= 2) {
        const group = entries.slice(i, end)
        const urgent = typeOf(cur) === 'message_entrant' || isAlert(cur)
        push({
          kind: 'thread_bundle',
          id: `thread:${threadKey}:${cur.id}`,
          date: cur.date,
          entries: group,
          defaultCollapsed: !hasHi(group) && !urgent && output.length >= 1
        })
        i = end
        continue
      }
    }

    if (typeOf(cur) === 'changement') {
      const actor = authorOf(cur)
      let prevMs = formatTimelineGutterDate(cur.date).timestampMs
      let end = i + 1
      while (end < entries.length) {
        const candidate = entries[end]
        if (!candidate || typeOf(candidate) !== 'changement' || authorOf(candidate) !== actor) break
        const ms = formatTimelineGutterDate(candidate.date).timestampMs
        if (prevMs != null && ms != null && Math.abs(prevMs - ms) > FIFTEEN_MINUTES_MS) break
        prevMs = ms
        end += 1
      }
      if (end - i >= 2) {
        const group = entries.slice(i, end)
        push({
          kind: 'mutation_cluster',
          id: `cluster:${cur.id}:${group.length}`,
          date: cur.date,
          actor,
          entries: group,
          defaultExpanded: hasHi(group)
        })
        i = end
        continue
      }
    }

    push({ kind: 'entry', id: cur.id, date: cur.date, entry: cur })
    i += 1
  }

  return output
}
