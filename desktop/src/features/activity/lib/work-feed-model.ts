import {
  type Activity,
  type ActivityListItem,
  type ActivityModule,
  type CommunicationChannel,
  loginFromEmail,
  type TaskActivity
} from '@pierre/shared/activities'
import { zonedDateParts } from '@pierre/shared/zoned-date'

import * as fe from '@/features/activity/lib/feed-entry'
import { instanceTimezone } from '@/shared/lib/instance-customization'
import { localTodayIso, overdueDays } from '@/shared/lib/timeline/activity-notification-date'
import {
  parseActivityAuthor,
  type ParsedActivityAuthor,
  type TimelineActorKind
} from '@/shared/lib/timeline/parse-activity-author'
import {
  displayTimelineCommunicationBody,
  parseTimelineCommunication
} from '@/shared/lib/timeline/timeline-communication'
import { timelineActivityVerb } from '@/shared/lib/timeline/timeline-verb'

export type WorkFeedTab = 'notifications' | 'mine' | 'delegated'
export type WorkFeedPhrasePart =
  | { kind: 'text'; text: string }
  | { kind: 'item'; label: string; strike?: boolean; error?: boolean }
  | { kind: 'person'; actor: ParsedActivityAuthor }
  | { kind: 'emoji'; emoji: string }
export type WorkFeedCollaboratorSummary = {
  key: string
  actor: ParsedActivityAuthor
  totalCount?: number
  overdueCount?: number
}
export type WorkFeedTaskDayList = ReturnType<typeof groupTasksByDay>

const OPAQUE_RE = /^(?:[0-9a-f]{6,}(?:-[0-9a-f]{4,}){2,}|[0-9a-f]{24,})$/i
const SOLO_MODS = new Set<ActivityModule>(['automatisations', 'collectes', 'campagnes'])
const CIVIL_OPTS = { weekday: 'long', day: 'numeric', month: 'long' } as const
const CIVIL_DATE = /^(\d{4})-(\d{2})-(\d{2})$/
const FLOATING = /^(\d{4})-(\d{2})-(\d{2})[T ](\d{2}):(\d{2})(?::(\d{2})(?:\.\d+)?)?$/
const CHANNEL_NOUN: Record<CommunicationChannel, string> = {
  rcs: 'un RCS',
  sms: 'un SMS',
  email: 'un courriel',
  courrier_simple: 'un courrier postal',
  lettre_recommandee_avec_accuse_de_reception: 'une LRAR',
  envoi_recommande_electronique: 'un ERE',
  lettre_recommandee_electronique: 'une LRE',
  erp: 'un message ERP'
}
const BOOST_TARGET: Record<Activity['type'], string> = {
  note: 'à votre note',
  tache: 'à votre todo',
  message_sortant: 'à votre message',
  message_entrant: 'à ce message',
  changement: 'à cette mise à jour',
  dossier_impayes: 'à votre plan d’apurement',
  campagne: 'à votre traitement de masse',
  automatisation: 'à ce rapport',
  collecte: 'à cette réponse',
  brouillon_ia: 'à votre document',
  attestation_assurance: 'à cette attestation'
}
const UNKNOWN_DAY = { dayKey: '__unknown__', label: 'Récemment' }

export function isWorkFeedPierreKind(k: TimelineActorKind) {
  return k === 'agent' || k === 'automation' || k === 'intake' || k === 'system'
}
function actorKey(a: ParsedActivityAuthor) {
  return isWorkFeedPierreKind(a.kind)
    ? '__pierre__'
    : a.kind === 'user' || a.kind === 'unknown'
      ? `user:${loginFromEmail(a.id || a.label) || a.id.toLowerCase()}`
      : `ext:${a.kind}:${a.id.toLowerCase()}`
}
function cap(s: string) {
  return s ? `${s.charAt(0).toLocaleUpperCase('fr-FR')}${s.slice(1)}` : s
}
function formatUtcCivil(
  year: number,
  month: number,
  day: number,
  options: Intl.DateTimeFormatOptions
) {
  return new Intl.DateTimeFormat('fr-FR', { ...options, timeZone: 'UTC' }).format(
    new Date(Date.UTC(year, month - 1, day, 12))
  )
}
function formatZoned(date: Date, options: Intl.DateTimeFormatOptions) {
  return new Intl.DateTimeFormat('fr-FR', {
    ...options,
    timeZone: instanceTimezone()
  }).format(date)
}
function civilParts(iso: string | null | undefined) {
  const s = iso?.trim()
  if (!s) return null
  const civil = CIVIL_DATE.exec(s)
  if (civil) {
    return {
      year: Number(civil[1]),
      month: Number(civil[2]),
      day: Number(civil[3]),
      dayKey: `${civil[1]}-${civil[2]}-${civil[3]}`,
      instant: null as Date | null
    }
  }
  const floating = FLOATING.exec(s)
  if (floating) {
    return {
      year: Number(floating[1]),
      month: Number(floating[2]),
      day: Number(floating[3]),
      dayKey: `${floating[1]}-${floating[2]}-${floating[3]}`,
      instant: null as Date | null
    }
  }
  const instant = new Date(s)
  if (Number.isNaN(instant.getTime())) return null
  const parts = zonedDateParts(instant, instanceTimezone())
  return {
    year: parts.year,
    month: parts.month,
    day: parts.day,
    dayKey: localTodayIso(instant),
    instant
  }
}
export function formatWorkFeedCivilDate(iso: string | null | undefined, todayIso: string) {
  const parts = civilParts(iso)
  if (!parts) return null
  const yr = Number(todayIso.slice(0, 4)) || zonedDateParts(new Date(), instanceTimezone()).year
  const options = parts.year === yr ? CIVIL_OPTS : { ...CIVIL_OPTS, year: 'numeric' as const }
  const label = parts.instant
    ? formatZoned(parts.instant, options)
    : formatUtcCivil(parts.year, parts.month, parts.day, options)
  return { dayKey: parts.dayKey, label: cap(label) }
}
function shortDate(v: unknown) {
  const parts = typeof v === 'string' ? civilParts(v) : null
  if (!parts) return null
  const options = { day: 'numeric', month: 'short' } as const
  return parts.instant
    ? formatZoned(parts.instant, options)
    : formatUtcCivil(parts.year, parts.month, parts.day, options)
}
export function workFeedDossierRef(
  r: Pick<ActivityListItem, 'module' | 'id_lot' | 'id_bail' | 'id_reclamation' | 'targetRef'>
) {
  const modKey = fe.moduleKey(r.module)
  const label = fe.moduleLabel(r.module)
  const explicit = r.id_lot ?? r.id_bail ?? r.id_reclamation
  if (SOLO_MODS.has(r.module) && !explicit) return { modKey, moduleLabel: label, refCode: null }
  const raw = r.targetRef?.trim()
  const sep = raw ? raw.indexOf('::') : -1
  const cand = explicit ?? (raw ? (sep > 0 ? raw.slice(0, sep).trim() : raw) : null)
  const refCode = cand && !OPAQUE_RE.test(cand.trim()) ? cand : null
  return { modKey, moduleLabel: label, refCode }
}
function stripMd(s: string) {
  return s
    .replace(/\r?\n+/g, ' ')
    .replace(/\*\*(.+?)\*\*/g, '$1')
    .replace(/`([^`]+)`/g, '$1')
    .replace(/^#+\s*/g, '')
}
function cleanLabel(s: string | null | undefined) {
  return s ? stripMd(s).replace(/\s+/g, ' ').trim() : ''
}
export function cleanWorkFeedNote(raw: string | null | undefined, viewerLogin?: string) {
  if (!raw) return null
  let text = stripMd(raw)
    .replace(/:\s*-\s+/g, ' : ')
    .replace(/\s+-\s+/g, ' · ')
    .replace(/\s+/g, ' ')
    .trim()
  const viewer = viewerLogin ? loginFromEmail(viewerLogin) : ''
  if (viewer) {
    const esc = viewer.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
    text = text.replace(new RegExp(`^@${esc}(?:\\b[,:\\s—–-]*)`, 'i'), '').trim()
  }
  return !text ? null : text.startsWith('@') ? text : cap(text)
}
function strList(v: unknown) {
  return Array.isArray(v)
    ? v.map((x) => String(x).trim()).filter(Boolean)
    : typeof v === 'string' && v.trim()
      ? [v.trim()]
      : []
}
function item(label: string, opts?: { strike?: boolean; error?: boolean }): WorkFeedPhrasePart {
  return {
    kind: 'item',
    label,
    ...opts
  }
}
function person(raw: string): WorkFeedPhrasePart {
  return {
    kind: 'person',
    actor: parseActivityAuthor(raw)
  }
}
function phrase(
  xs: readonly (string | WorkFeedPhrasePart | null | undefined)[],
  note: string | null = null,
  isError = false
) {
  const parts: WorkFeedPhrasePart[] = []
  for (const x of xs) if (x) parts.push(typeof x === 'string' ? { kind: 'text', text: x } : x)
  const last = parts.at(-1)
  if (last?.kind === 'text') last.text = `${last.text} dans`
  else parts.push({ kind: 'text', text: 'dans' })
  return { parts, note, isError }
}
function say(t: string, note: string | null = null, err = false) {
  return phrase([t], note, err)
}
function resolveActor(entry: fe.FeedEntry): ParsedActivityAuthor {
  if (entry.kind === 'update') return { kind: 'system', id: entry.entry.slug, label: 'Pierre' }
  const r = entry.row
  const raw =
    r.boost?.reactor ??
    (r.type === 'note' && r.status === 'signale' ? r.report?.by : undefined) ??
    (r.type === 'message_entrant' ? r.details?.importe_par : undefined) ??
    (r.type === 'brouillon_ia' && r.details.evaluation?.note != null
      ? r.details.evaluation.par
      : undefined) ??
    r.author
  return parseActivityAuthor(raw)
}

function buildParts(
  r: ActivityListItem,
  actor: ParsedActivityAuthor,
  ctx: 'notification' | 'team',
  viewerLogin?: string
) {
  function n(raw: string | null | undefined) {
    return cleanWorkFeedNote(raw, viewerLogin)
  }
  if (r.boost) {
    const emoji = r.boost.emoji.trim()
    const tgt = BOOST_TARGET[r.type] ?? 'à votre action'
    const parts = emoji ? ['a réagi', { kind: 'emoji' as const, emoji }, tgt] : [`a réagi ${tgt}`]
    return phrase(parts, r.type === 'note' ? n(r.content) : null)
  }
  const isNotif = ctx === 'notification'
  switch (r.type) {
    case 'note': {
      if (r.status === 'signale') return say('a signalé une réponse IA', n(r.report?.reason), true)
      const v =
        isNotif && r.my?.role === 'mention'
          ? 'vous a mentionné'
          : isWorkFeedPierreKind(actor.kind)
            ? isNotif
              ? 'a rédigé une synthèse'
              : 'a publié une synthèse'
            : timelineActivityVerb(r)
      return say(v, n(r.content))
    }
    case 'tache': {
      const sub = cleanLabel(r.subject) || 'Tâche'
      const d = r.details
      if (r.status === 'termine') return phrase(['a terminé', item(sub)], n(d.resultat))
      if (r.status === 'ignore')
        return phrase(['a ignoré', item(sub, { strike: true })], n(d.motif))
      const note = n(r.content)
      const v = viewerLogin ? loginFromEmail(viewerLogin) : ''
      const mine =
        r.my?.role === 'assignation' ||
        (v !== '' && d.assignes.some((a) => loginFromEmail(a) === v))
      if (isNotif && mine) return phrase(['vous a affecté', item(sub)], note)
      const first = d.assignes[0]
      const assigned = first && loginFromEmail(first) !== loginFromEmail(r.author)
      return phrase(
        assigned ? ['a affecté', item(sub), 'à', person(first)] : ['a créé', item(sub)],
        note
      )
    }
    case 'message_sortant': {
      const noun = r.channel ? CHANNEL_NOUN[r.channel] : 'un message'
      const err = n(r.details.motif_echec)
      if (r.status === 'impossible') return say('n’a trouvé aucun canal joignable', err, true)
      if (r.status === 'echoue') return say(`n’a pas pu envoyer ${noun}`, err, true)
      if (r.status === 'importe') return say(timelineActivityVerb(r))
      if (r.status === 'hors_envoi') {
        const logged = r.channel === 'courrier_simple' || !r.channel ? 'un courrier' : noun
        return say(`a consigné ${logged}`)
      }
      const del = r.status === 'lu' ? ' (lu)' : r.status === 'distribue' ? ' (livré)' : ''
      return say(`a envoyé ${noun}${del}`)
    }
    case 'message_entrant': {
      if (r.details?.est_reponse_automatique) return say('a envoyé une réponse automatique')
      const p = parseTimelineCommunication(r)
      const body = n(p ? displayTimelineCommunicationBody(p.body, p.subject) : r.content)
      const by = `par ${CHANNEL_NOUN[r.channel].replace(/^une? /, '').replace(' postal', '')}`
      return say(
        r.details?.importe_par ? 'a importé une réponse locataire' : `a répondu ${by}`,
        body
      )
    }
    case 'changement': {
      const after = strList(r.details.apres)
      const a0 = after[0]
      if (r.subject === 'etape') {
        const [v, emp] =
          r.module === 'impayes'
            ? ['a passé en', 'a changé la phase']
            : ['a déplacé vers', 'a déplacé le dossier']
        return phrase(a0 ? [v, item(a0)] : [emp])
      }
      if (r.subject === 'referents')
        return phrase(
          after.length ? ['a affecté le dossier à', ...after.map(person)] : ['a retiré le référent']
        )
      if (r.subject === 'etiquettes')
        return phrase(
          after.length
            ? ['a mis à jour les tags', ...after.map((t) => item(t))]
            : ['a retiré les tags']
        )
      if (r.subject === 'pause')
        return say(
          r.details.apres === 'oui' ? 'a mis les relances en pause' : 'a repris les relances'
        )
      if (r.subject === 'disponibilite_du_logement_le') {
        const dt = shortDate(r.details.apres)
        return say(dt ? `a fixé la disponibilité au ${dt}` : 'a modifié la disponibilité')
      }
      const rv = timelineActivityVerb(r)
      if (!rv.startsWith('a modifié ')) {
        const dt = shortDate(r.details.apres)
        return say(dt ? `${rv} (${dt})` : rv)
      }
      return phrase(a0 ? [`a modifié ${r.subject} en`, item(a0)] : [`a modifié ${r.subject}`])
    }
    case 'attestation_assurance': {
      const ins = cleanLabel(r.details.assureur ?? r.attestation?.lu?.assureur)
      const lbl = ins ? `l’attestation ${ins}` : 'l’attestation'
      if (r.status === 'valide') return say(`a validé ${lbl}`)
      if (r.status === 'rejete')
        return say(`a rejeté ${lbl}`, n(r.attestation?.motif ?? r.content), true)
      if (r.status === 'rouvert') return say(timelineActivityVerb(r))
      const fails = r.details.controles.filter((c) => c.statut === 'fail').length
      const warns = r.details.controles.filter((c) => c.statut === 'warn').length
      if (fails > 0) {
        const noun = fails === 1 ? 'anomalie' : 'anomalies'
        return say(`a détecté ${fails} ${noun} sur ${lbl}`, n(r.attestation?.motif), true)
      }
      return say(warns > 0 ? `a marqué ${lbl} à vérifier` : `a analysé ${lbl} conforme`)
    }
    case 'dossier_impayes': {
      const v =
        r.status === 'cloture'
          ? 'clôturé le'
          : r.status === 'finalise'
            ? 'finalisé le'
            : r.updatedAt
              ? 'modifié le'
              : 'créé un'
      return say(`a ${v} plan d’apurement`)
    }
    case 'campagne': {
      const title = cleanLabel(r.subject) || 'Traitement de masse'
      if (r.status === 'echoue')
        return phrase(['a échoué sur', item(title, { error: true })], null, true)
      const { reussis, total } = r.details.totaux
      const prog = reussis !== undefined ? `(${reussis}/${total})` : total > 0 ? `(${total})` : null
      return phrase([r.status === 'en_cours' ? 'a lancé' : 'a terminé', item(title), prog])
    }
    case 'automatisation':
      return phrase([isNotif ? 'a généré' : 'a publié', item(cleanLabel(r.subject) || 'Rapport')])
    case 'collecte': {
      const title = cleanLabel(r.subject)
      return phrase(title ? ['a répondu à', item(title)] : ['a envoyé une réponse'])
    }
    case 'brouillon_ia': {
      const title = cleanLabel(r.subject) || 'Document'
      const ev = r.details.evaluation
      if (ev?.note != null) return phrase([`a noté ${ev.note}/5`, item(title)], n(ev.commentaire))
      return phrase([r.status === 'finalise' ? 'a finalisé' : 'a généré', item(title)])
    }
  }
}

export function buildWorkFeedStatement(
  entry: fe.FeedEntry,
  opts: { context: 'notification' | 'team'; viewerLogin?: string }
) {
  const actor = resolveActor(entry)
  const built =
    entry.kind === 'update'
      ? phrase(['a publié', item(cleanLabel(entry.entry.title) || entry.entry.slug)])
      : buildParts(entry.row, actor, opts.context, opts.viewerLogin)
  const first = built.parts[0]
  const parts =
    opts.context === 'team' && first?.kind === 'text'
      ? [{ kind: 'text' as const, text: cap(first.text) }, ...built.parts.slice(1)]
      : built.parts
  const dossier =
    entry.kind === 'update'
      ? { modKey: 'updates', moduleLabel: 'Mises à jour', refCode: null }
      : workFeedDossierRef(entry.row)
  return { actor, dossier, parts, note: built.note, isError: built.isError }
}

function groupByDay<T>(
  items: readonly T[],
  isoOf: (x: T) => string | null | undefined,
  todayIso: string,
  fallback = UNKNOWN_DAY
) {
  const groups: Array<{ dayKey: string; label: string; items: T[] }> = []
  for (const x of items) {
    const { dayKey, label } = formatWorkFeedCivilDate(isoOf(x), todayIso) ?? fallback
    const last = groups.at(-1)
    if (last?.dayKey === dayKey) last.items.push(x)
    else groups.push({ dayKey, label, items: [x] })
  }
  return groups
}

type TaskItem = {
  key: string
  row: TaskActivity
  isDelegated: boolean
  overdueDays: number
  dueIso: string | null
  unreadEntry: fe.FeedEntry | null
}

function groupTasksByDay(items: readonly TaskItem[], todayIso: string) {
  const days = groupByDay(items, (i) => i.dueIso, todayIso, {
    dayKey: '__undated__',
    label: 'Sans échéance'
  }).map((g) => ({
    ...g,
    isOverdue: g.items.some((i) => i.overdueDays > 0),
    isToday: g.dayKey === todayIso
  }))
  return {
    days,
    hasOverdue: days.some((d) => d.isOverdue),
    totalCount: items.length
  }
}

export function filterDelegatedTasksByCollaborator(
  items: readonly TaskItem[],
  key: string | null,
  todayIso: string
) {
  return groupTasksByDay(
    key
      ? items.filter((i) =>
          i.row.details.assignes.some((a) => actorKey(parseActivityAuthor(a)) === key)
        )
      : items,
    todayIso
  )
}

export function buildWorkFeedData(p: {
  notifications: readonly fe.FeedEntry[]
  tasksMine: readonly TaskActivity[]
  tasksDelegated: readonly TaskActivity[]
  todayIso: string
  includeRead: boolean
}) {
  const unreadById = new Map<number, fe.FeedEntry>()
  const visible: fe.FeedEntry[] = []
  let unreadNotificationCount = 0
  for (const e of p.notifications) {
    const read = fe.feedEntryIsRead(e)
    if (!read) {
      unreadNotificationCount += 1
      if (e.kind === 'activity' && !unreadById.has(e.row.id)) unreadById.set(e.row.id, e)
    }
    if (p.includeRead || !read) visible.push(e)
  }
  visible.sort(fe.compareFeedEntriesDesc)
  function buildTasks(
    rows: readonly TaskActivity[],
    isDelegated: boolean,
    exclude?: ReadonlySet<number>
  ): TaskItem[] {
    const seen = new Set<number>()
    return rows
      .filter((r) => !exclude?.has(r.id) && !seen.has(r.id) && Boolean(seen.add(r.id)))
      .map((row) => {
        const dueIso = row.dueOn?.trim() || null
        const od = dueIso ? overdueDays(dueIso, p.todayIso) : 0
        return {
          key: `task:${row.id}`,
          row,
          isDelegated,
          overdueDays: od,
          dueIso,
          unreadEntry: unreadById.get(row.id) ?? null
        }
      })
      .toSorted(
        (a, b) =>
          (a.dueIso ?? '9999-12-31').localeCompare(b.dueIso ?? '9999-12-31') || a.row.id - b.row.id
      )
  }
  const mine = groupTasksByDay(buildTasks(p.tasksMine, false), p.todayIso)
  const delegatedItems = buildTasks(p.tasksDelegated, true, new Set(p.tasksMine.map((t) => t.id)))
  const collabs = new Map<string, WorkFeedCollaboratorSummary>()
  for (const it of delegatedItems) {
    for (const raw of it.row.details.assignes) {
      const login = loginFromEmail(raw)
      if (!login) continue
      const actor = parseActivityAuthor(raw.startsWith('@') ? raw : `@${login}`)
      const key = actorKey(actor)
      const prev = collabs.get(key)
      collabs.set(key, {
        key,
        actor: prev?.actor ?? actor,
        totalCount: (prev?.totalCount ?? 0) + 1,
        overdueCount: (prev?.overdueCount ?? 0) + (it.overdueDays > 0 ? 1 : 0)
      })
    }
  }
  const notificationDays = groupByDay(visible, fe.feedEntryDate, p.todayIso).map((g) => ({
    ...g,
    unreadItems: g.items.filter((e) => !fe.feedEntryIsRead(e))
  }))
  const delegatedCollaborators = [...collabs.values()].toSorted(
    (a, b) =>
      (b.overdueCount ?? 0) - (a.overdueCount ?? 0) ||
      (b.totalCount ?? 0) - (a.totalCount ?? 0) ||
      a.key.localeCompare(b.key, 'fr')
  )
  return {
    notificationDays,
    unreadNotificationCount,
    mine,
    delegatedItems,
    delegatedCollaborators
  }
}

export function buildTeamFeedData(p: {
  entries: readonly fe.FeedEntry[]
  todayIso: string
  followedAuthors?: readonly string[]
  ownAuthor?: string | null
  selectedActorKey?: string | null
}) {
  const rank = new Map<string, number>()
  for (const raw of [...(p.ownAuthor ? [p.ownAuthor] : []), ...(p.followedAuthors ?? [])]) {
    const k = actorKey(parseActivityAuthor(raw))
    if (!rank.has(k)) rank.set(k, rank.size)
  }
  function rankOf(k: string) {
    return rank.get(k) ?? (k.startsWith('user:') ? 1_000 : k === '__pierre__' ? 2_000 : 3_000)
  }
  function cmp(a: string, b: string) {
    return rankOf(a) - rankOf(b) || a.localeCompare(b, 'fr')
  }
  const actorMap = new Map<string, ParsedActivityAuthor>()
  const annotated = p.entries
    .filter((e) => e.kind === 'activity')
    .map((entry) => {
      const actor = resolveActor(entry)
      const k = actorKey(actor)
      if (!actorMap.has(k)) actorMap.set(k, actor)
      return { entry, actor, actorKey: k }
    })
    .toSorted((a, b) => fe.compareFeedEntriesDesc(a.entry, b.entry))
  const filterActors = [...actorMap.entries()]
    .toSorted(([a], [b]) => cmp(a, b))
    .map(([key, actor]) => ({ key, actor }))
  const active = p.selectedActorKey && actorMap.has(p.selectedActorKey) ? p.selectedActorKey : null
  const visible = active ? annotated.filter((i) => i.actorKey === active) : annotated
  const days = groupByDay(visible, (i) => fe.feedEntryDate(i.entry), p.todayIso).map((b) => {
    const byActor = new Map<
      string,
      { actorKey: string; actor: ParsedActivityAuthor; items: fe.FeedEntry[] }
    >()
    for (const { actorKey: k, actor, entry } of b.items) {
      const grp = byActor.get(k)
      if (grp) grp.items.push(entry)
      else byActor.set(k, { actorKey: k, actor, items: [entry] })
    }
    const blocks = [...byActor.values()].toSorted((a, b2) => cmp(a.actorKey, b2.actorKey))
    return {
      dayKey: b.dayKey,
      label: b.label,
      blocks,
      items: b.items.map((i) => i.entry)
    }
  })
  return { filterActors, days }
}
