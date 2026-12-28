import type { Context } from 'hono'

import { communicationFromReference } from '../../utils/communications/parsing'
import { createInbound, createUnmatchedInbound } from '../../utils/communications/storage'
import { normalizeEmail } from '../../utils/contacts'
import { updateStatus } from '../../utils/delivery-status'
import { cmSignatureValid } from '../../utils/email/cm'
import { readProviders } from '../../utils/providers'

const MAX_BYTES = 32_000_000

function asString(value: unknown): string {
  return typeof value === 'string' || typeof value === 'number' ? String(value).trim() : ''
}

function emailOf(value: string): string {
  const wrapped = value.match(/<([^>]+)>/)
  return (wrapped?.[1] ?? value).trim()
}

function domainOf(value: string): string {
  const email = emailOf(value).toLowerCase()
  const at = email.lastIndexOf('@')
  return at === -1 ? '' : email.slice(at + 1)
}

function textOfHtml(html: string): string {
  return html
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<[^>]+>/g, '')
    .replaceAll('&nbsp;', ' ')
    .replaceAll('&amp;', '&')
    .replaceAll('&lt;', '<')
    .replaceAll('&gt;', '>')
    .trim()
}

function statusOf(
  type: string,
  bounceType: string
): 'sent' | 'delivered' | 'opened' | 'failed' | null {
  if (type === 'sent') return 'sent'
  if (type === 'delivered') return 'delivered'
  if (type === 'opened') return 'opened'
  if (type === 'failed' || type === 'suppressed') return 'failed'
  if (type === 'bounced') return bounceType === 'Soft Bounce' ? null : 'failed'
  return null
}

function reasonOf(data: Record<string, unknown>, type: string): string {
  const bounce = data['bounce']
  if (bounce != null && typeof bounce === 'object' && !Array.isArray(bounce)) {
    const message = asString((bounce as Record<string, unknown>)['message'])
    if (message) return message.slice(0, 300)
  }
  const message = asString(data['message'])
  if (message) return message.slice(0, 300)
  const failed = data['failed']
  if (failed != null && typeof failed === 'object' && !Array.isArray(failed)) {
    const messages = (failed as Record<string, unknown>)['messages']
    if (Array.isArray(messages)) {
      const text = messages.map(asString).filter(Boolean).join(' ')
      if (text) return text.slice(0, 300)
    }
  }
  const suppressed = data['suppressed']
  if (suppressed != null && typeof suppressed === 'object' && !Array.isArray(suppressed)) {
    const text = asString((suppressed as Record<string, unknown>)['message'])
    if (text) return text.slice(0, 300)
  }
  return type
}

function headerValue(body: Record<string, unknown>, name: string): string {
  if (!Array.isArray(body['headers'])) return ''
  for (const header of body['headers']) {
    if (!header || typeof header !== 'object' || Array.isArray(header)) continue
    const record = header as Record<string, unknown>
    const key = asString(record['Name'] ?? record['name'])
    if (key.toLowerCase() !== name) continue
    return asString(record['Value'] ?? record['value'])
  }
  return ''
}

function messageReferencesIn(value: string): string[] {
  const trimmed = value.trim()
  if (!trimmed) return []
  const bracketed = [...trimmed.matchAll(/<([^>]+)>/g)].map((match) => match[1]!.trim())
  const bare = trimmed.replace(/^<|>$/g, '')
  const uuids = [
    ...trimmed
      .toLowerCase()
      .matchAll(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/g)
  ].map((match) => match[0])
  return [...new Set([...bracketed, bare, ...uuids].filter(Boolean))]
}

function receive(
  body: Record<string, unknown>,
  occurredAt: string,
  idempotencyKey: string,
  messageId: string
): boolean {
  const domain = readProviders().emailDomain
  if (!domain) return false
  const recipient = asString(body['originalRecipient']) || asString(body['to'])
  if (domainOf(recipient) !== domain) return true
  const sender = normalizeEmail(emailOf(asString(body['from'])))
  if (sender.status === 'invalid') return true
  const references = Array.isArray(body['references']) ? body['references'] : []
  const echoes = [
    ...new Set(
      [
        asString(body['inReplyTo']),
        ...references.map(asString),
        headerValue(body, 'in-reply-to'),
        headerValue(body, 'references')
      ].flatMap(messageReferencesIn)
    )
  ]
  const subject = asString(body['subject']) || null
  const text = asString(body['textBody']) || textOfHtml(asString(body['htmlBody']))

  for (const echo of echoes) {
    const activity = communicationFromReference(echo)
    if (
      activity?.channel === 'email' &&
      (activity.recipient === sender.value || activity.type === 'message_entrant')
    ) {
      createInbound({
        module: activity.module,
        targetRef: activity.targetRef,
        channel: 'email',
        senderRole: activity.id_bail ? 'locataire' : 'tiers',
        senderAddress: sender.value,
        subject,
        body: text,
        occurredAt,
        threadId: activity.threadId ?? activity.id,
        idempotencyKey,
        externalId: messageId || null
      })
      return true
    }
  }
  createUnmatchedInbound({
    channel: 'email',
    senderRole: 'tiers',
    senderAddress: sender.value,
    subject,
    body: text,
    occurredAt,
    idempotencyKey,
    externalId: messageId || null
  })
  return true
}

function track(body: Record<string, unknown>, occurredAt: string) {
  const data =
    body['data'] != null && typeof body['data'] === 'object' && !Array.isArray(body['data'])
      ? (body['data'] as Record<string, unknown>)
      : null
  if (!data) return
  const type = asString(body['type'])
  const bounce = data['bounce']
  const bounceType =
    bounce != null && typeof bounce === 'object' && !Array.isArray(bounce)
      ? asString((bounce as Record<string, unknown>)['type'])
      : ''
  const status = statusOf(type, bounceType)
  if (!status) return
  const activity = communicationFromReference(asString(data['customerReference']))
  if (!activity || activity.channel !== 'email') return
  const eventId = asString(data['id'])
  updateStatus({
    activity_id: activity.id,
    type: 'email',
    statut: status,
    reason: status === 'failed' ? reasonOf(data, type) : undefined,
    occurred_at: occurredAt,
    ...(asString(body['messageId'])
      ? { id_externe: asString(body['messageId']).toLowerCase() }
      : {}),
    ...(eventId ? { idempotency_key: `cm:${eventId}` } : {})
  })
}

export async function receiveEmailWebhook(c: Context) {
  const declared = Number(c.req.header('content-length') ?? '0')
  if (Number.isFinite(declared) && declared > MAX_BYTES) return c.body(null, 406)
  const raw = new Uint8Array(await c.req.arrayBuffer())
  if (raw.byteLength > MAX_BYTES) return c.body(null, 406)
  const id = c.req.header('svix-id') ?? ''
  const timestamp = c.req.header('svix-timestamp') ?? ''
  const signature = c.req.header('svix-signature') ?? ''
  if (!(await cmSignatureValid(id, timestamp, signature, raw))) {
    return c.json(
      {
        error: { code: 'unauthorized', message: 'Signature webhook invalide' }
      },
      401
    )
  }
  let parsed: unknown
  try {
    parsed = JSON.parse(new TextDecoder().decode(raw))
  } catch {
    return c.json({ error: { code: 'invalid_body', message: 'JSON requis' } }, 400)
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    return c.json({ error: { code: 'invalid_body', message: 'JSON requis' } }, 400)
  }
  const body = parsed as Record<string, unknown>
  const dated = new Date(asString(body['date']) || asString(body['createdAt']))
  const occurredAt = Number.isNaN(dated.getTime())
    ? new Date(Number(timestamp)).toISOString()
    : dated.toISOString()
  if (asString(body['type']) === 'Inbound') {
    const messageId =
      asString(c.req.header('cm-message-id')) || asString(body['messageId']).replace(/^<|>$/g, '')
    if (!receive(body, occurredAt, `cm:inbound:${id}`, messageId)) {
      return c.json(
        {
          error: { code: 'not_configured', message: 'Domaine email manquant' }
        },
        503
      )
    }
  } else {
    track(body, occurredAt)
  }
  return c.body(null, 200)
}
