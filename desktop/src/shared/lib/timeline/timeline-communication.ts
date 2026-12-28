import {
  type Activity,
  type CommunicationChannel,
  isMessageType,
  type OutboundStatus
} from '@pierre/shared/activities'

import { parseActivityAuthor } from '@/shared/lib/timeline/parse-activity-author'

export const TIMELINE_COMMUNICATION_PREVIEW_LIMIT = 240

export type TimelineCommunication = {
  channel: CommunicationChannel | null
  direction: 'inbound' | 'outbound' | 'unknown'
  imported: boolean
  action: string | null
  subject: string | null
  subjectLabel: 'Objet' | 'Document'
  body: string
  choices: string[]
  from: string | null
  to: string | null
  sentAt: string | null
  statusLine: string | null
  statusFailed: boolean
}

export const OUTBOUND_STATUS_META: Record<
  OutboundStatus,
  readonly [
    plain: string,
    pill: string,
    tone: 'emerald' | 'cobalt' | 'crimson' | 'stone',
    failed: boolean
  ]
> = {
  a_envoyer: ['À envoyer', 'À envoyer', 'cobalt', false],
  soumis: ['Soumis', 'En transit', 'cobalt', false],
  envoye: ['Envoyé', 'Envoyé', 'cobalt', false],
  distribue: ['Réussi · Livré', 'Livré', 'emerald', false],
  lu: ['Réussi · Lu', 'Lu', 'emerald', false],
  echoue: ['Échoué', 'Échoué', 'crimson', true],
  impossible: ['Impossible', 'Impossible', 'crimson', true],
  importe: ['Importé', 'Importé', 'stone', false],
  hors_envoi: ['Hors envoi', 'Hors envoi', 'stone', false]
}

export function isTimelineCommunicationType(type: string) {
  return isMessageType(type)
}

export function parseTimelineCommunication(row: Activity): TimelineCommunication | null {
  if (row.type !== 'message_entrant' && row.type !== 'message_sortant') return null
  const author = parseActivityAuthor(row.author)
  const allowSubj = row.channel !== 'rcs' && row.channel !== 'sms'
  const base: TimelineCommunication = {
    channel: row.channel,
    direction: 'inbound',
    imported: false,
    action: null,
    subject: allowSubj ? row.subject : null,
    subjectLabel: row.channel === 'email' ? 'Objet' : 'Document',
    body: row.content ?? '',
    choices: [],
    from: author.label.trim() || author.id.trim() || null,
    to: null,
    sentAt: null,
    statusLine: null,
    statusFailed: false
  }
  if (row.type === 'message_entrant')
    return { ...base, imported: Boolean(row.details?.importe_par) }

  const imported = row.status === 'importe'
  const [label, , , failed] = OUTBOUND_STATUS_META[row.status]
  const statusLine = failed
    ? row.details.motif_echec
      ? `${label} · ${row.details.motif_echec}`
      : label
    : row.status === 'soumis'
      ? null
      : label
  return {
    ...base,
    direction: imported ? 'unknown' : 'outbound',
    imported,
    action: row.details.action ?? null,
    subject: allowSubj ? (row.details.document?.nom ?? row.subject) : null,
    choices: row.details.choix_rcs?.map((c) => c.label) ?? [],
    to: imported ? null : row.recipient,
    statusLine,
    statusFailed: failed
  }
}

export function formatTimelineCommunicationPlain(row: Activity) {
  const p = parseTimelineCommunication(row)
  return !p ? null : p.subject ? `Objet : ${p.subject}\n\n${p.body}` : p.body || null
}

export function displayTimelineCommunicationBody(body: string, subject: string | null): string {
  if (!subject) return body
  const [first = '', ...rest] = body.split(/\r?\n/)
  const t = first.trim()
  if (t !== `Objet : ${subject}` && t !== `Objet:${subject}` && t !== 'Objet :' && t !== 'Objet:')
    return body
  const start = rest.findIndex((l) => l.trim() !== '')
  return start === -1 ? '' : rest.slice(start).join('\n')
}

export function communicationBodyParagraphs(body: string) {
  return body
    .split(/\n\n+/)
    .map((b) => b.replace(/\s*\n\s*/g, ' ').trim())
    .filter(Boolean)
}

function cutAtWord(text: string): string {
  const chars = Array.from(text).slice(0, TIMELINE_COMMUNICATION_PREVIEW_LIMIT)
  let end = chars.findLastIndex((ch) => /\s/u.test(ch))
  if (end <= 0) return chars.join('')
  while (end > 0 && /\s/u.test(chars[end - 1] ?? '')) end -= 1
  return (end === 0 ? chars : chars.slice(0, end)).join('')
}

export function previewTimelineCommunicationParagraphs(paragraphs: string[]) {
  const lens = paragraphs.map((p) => Array.from(p).length)
  if (lens.reduce((a, b) => a + b, 0) <= TIMELINE_COMMUNICATION_PREVIEW_LIMIT) {
    return { paragraphs, truncated: false }
  }
  const kept: string[] = []
  let used = 0
  for (let i = 0; i < paragraphs.length; i += 1) {
    const paragraph = paragraphs[i]
    const len = lens[i]
    if (paragraph === undefined || len === undefined) continue
    if (kept.length > 0 && used + len > TIMELINE_COMMUNICATION_PREVIEW_LIMIT) break
    if (len > TIMELINE_COMMUNICATION_PREVIEW_LIMIT)
      return { paragraphs: [cutAtWord(paragraph)], truncated: true }
    kept.push(paragraph)
    used += len
  }
  return { paragraphs: kept, truncated: true }
}

export function previewTimelineCommunicationBody(body: string) {
  const p = previewTimelineCommunicationParagraphs(communicationBodyParagraphs(body))
  return { text: p.paragraphs.join('\n\n'), truncated: p.truncated }
}
