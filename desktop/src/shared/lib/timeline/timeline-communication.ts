import { parseActivityAuthor } from '@/shared/lib/timeline/parse-activity-author'
import {
  type Activity,
  type CommunicationChannel,
  isMessageType,
  type OutboundStatus
} from '@/shared/types/activities'

export const TIMELINE_COMMUNICATION_PREVIEW_LIMIT = 240

type TimelineCommunicationDirection = 'inbound' | 'outbound' | 'unknown'

export type TimelineCommunication = {
  channel: CommunicationChannel | null
  direction: TimelineCommunicationDirection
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

export function isTimelineCommunicationType(type: string): boolean {
  return isMessageType(type)
}

const OUTBOUND_STATUS_LABELS: Record<OutboundStatus, { label: string; failed: boolean }> = {
  soumis: { label: 'Soumis', failed: false },
  envoye: { label: 'Envoyé', failed: false },
  distribue: { label: 'Réussi · Livré', failed: false },
  lu: { label: 'Réussi · Lu', failed: false },
  echoue: { label: 'Échoué', failed: true },
  impossible: { label: 'Impossible', failed: true },
  importe: { label: 'Importé', failed: false },
  hors_envoi: { label: 'Hors envoi', failed: false }
}

export function parseTimelineCommunication(row: Activity): TimelineCommunication | null {
  if (row.type === 'message_entrant') {
    return {
      channel: row.channel,
      direction: 'inbound',
      imported: Boolean(row.details?.importe_par),
      action: null,
      subject: row.channel === 'rcs' || row.channel === 'sms' ? null : row.subject,
      subjectLabel: row.channel === 'email' ? 'Objet' : 'Document',
      body: row.content,
      choices: [],
      from: senderFromAuthor(row.author),
      to: null,
      sentAt: null,
      statusLine: null,
      statusFailed: false
    }
  }

  if (row.type !== 'message_sortant') return null

  const imported = row.status === 'importe'
  const meta = OUTBOUND_STATUS_LABELS[row.status]
  const statusLine =
    row.status === 'echoue' || row.status === 'impossible'
      ? row.details.motif_echec
        ? `${meta.label} · ${row.details.motif_echec}`
        : meta.label
      : row.status === 'soumis'
        ? null
        : meta.label

  const subject =
    row.channel === 'rcs' || row.channel === 'sms'
      ? null
      : (row.details.document?.nom ?? row.subject)

  return {
    channel: row.channel,
    direction: imported ? 'unknown' : 'outbound',
    imported,
    action: row.details.action ?? null,
    subject,
    subjectLabel: row.channel === 'email' ? 'Objet' : 'Document',
    body: row.content ?? '',
    choices: row.details.choix_rcs?.map((choice) => choice.label) ?? [],
    from: senderFromAuthor(row.author),
    to: imported ? null : row.recipient,
    sentAt: null,
    statusLine,
    statusFailed: meta.failed
  }
}

export function formatTimelineCommunicationPlain(row: Activity): string | null {
  const parsed = parseTimelineCommunication(row)
  if (!parsed) return null
  if (parsed.subject) return `Objet : ${parsed.subject}\n\n${parsed.body}`
  return parsed.body || null
}

export function displayTimelineCommunicationBody(body: string, subject: string | null): string {
  if (!subject) return body
  const lines = body.split(/\r?\n/)
  const first = lines[0]?.trim() ?? ''
  const sameSubject = first === `Objet : ${subject}` || first === `Objet:${subject}`
  const bare = first === 'Objet :' || first === 'Objet:'
  if (!sameSubject && !bare) return body
  let index = 1
  while (index < lines.length && lines[index].trim() === '') index += 1
  return lines.slice(index).join('\n')
}

export function communicationBodyParagraphs(body: string): string[] {
  return body
    .split(/\n\n+/)
    .map((block) => block.replace(/\s*\n\s*/g, ' ').trim())
    .filter(Boolean)
}

export function previewTimelineCommunicationParagraphs(paragraphs: string[]): {
  paragraphs: string[]
  truncated: boolean
} {
  const total = paragraphs.reduce((sum, paragraph) => sum + charLength(paragraph), 0)
  if (total <= TIMELINE_COMMUNICATION_PREVIEW_LIMIT) {
    return { paragraphs, truncated: false }
  }

  const kept: string[] = []
  let used = 0
  for (const paragraph of paragraphs) {
    const length = charLength(paragraph)
    if (kept.length > 0 && used + length > TIMELINE_COMMUNICATION_PREVIEW_LIMIT) {
      return { paragraphs: kept, truncated: true }
    }
    if (length > TIMELINE_COMMUNICATION_PREVIEW_LIMIT) {
      return { paragraphs: [cutAtWord(paragraph)], truncated: true }
    }
    kept.push(paragraph)
    used += length
  }
  return { paragraphs: kept, truncated: true }
}

export function previewTimelineCommunicationBody(body: string): {
  text: string
  truncated: boolean
} {
  const preview = previewTimelineCommunicationParagraphs(communicationBodyParagraphs(body))
  return { text: preview.paragraphs.join('\n\n'), truncated: preview.truncated }
}

function charLength(text: string): number {
  return Array.from(text).length
}

function cutAtWord(text: string): string {
  const window = Array.from(text).slice(0, TIMELINE_COMMUNICATION_PREVIEW_LIMIT)
  let end = 0
  for (let index = window.length - 1; index >= 0; index--) {
    if (/\s/u.test(window[index])) {
      end = index
      break
    }
  }
  if (end === 0) end = window.length
  while (end > 0 && /\s/u.test(window[end - 1])) end -= 1
  if (end === 0) end = window.length
  return window.slice(0, end).join('')
}

function senderFromAuthor(author: string): string | null {
  const parsed = parseActivityAuthor(author)
  const value = parsed.label.trim() || parsed.id.trim()
  return value || null
}
