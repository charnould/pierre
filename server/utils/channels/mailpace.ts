import type { AdminEmailProviderView } from '../../../shared/admin-providers'
import { isRecord } from '../../../shared/primitives'
import type { EmailProviderConfig, MailpaceEmailConfig } from '../providers'
import {
  type ChannelAdminResult,
  ChannelError,
  type ChannelEvent,
  type Receipt,
  type ReceiptStatus,
  type RenderedEmail,
  type Reply
} from './types'

export const MAILPACE_SEND_URL = 'https://app.mailpace.com/api/v1/send'
const DOMAIN = /^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,}$/i
const decoder = new TextDecoder()

function text(value: unknown): string {
  return typeof value === 'string' ? value.trim() : ''
}

function asString(value: unknown): string {
  return typeof value === 'string' || typeof value === 'number' ? String(value).trim() : ''
}

function emailOf(value: string): string {
  const wrapped = value.match(/<([^>]+)>/)
  return (wrapped?.[1] ?? value).trim()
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

function headerLinesValue(headers: unknown, name: string): string {
  if (!Array.isArray(headers)) return ''
  const target = `${name.toLowerCase()}:`
  for (const entry of headers) {
    if (typeof entry !== 'string') continue
    if (entry.toLowerCase().startsWith(target)) {
      return entry.slice(target.length).trim()
    }
  }
  return ''
}

function messageReferencesIn(value: string): string[] {
  const trimmed = value.trim()
  if (!trimmed) return []
  const bracketed = [...trimmed.matchAll(/<([^>]+)>/g)].map((match) => match[1]!.trim())
  const bare = trimmed.replace(/^<|>$/g, '')
  return [...new Set([...bracketed, bare].filter(Boolean))]
}

async function importEd25519Key(base64Key: string): Promise<CryptoKey | null> {
  try {
    const bytes = Uint8Array.fromBase64(base64Key)
    if (bytes.byteLength !== 32) return null
    const raw = new ArrayBuffer(bytes.byteLength)
    new Uint8Array(raw).set(bytes)
    return await crypto.subtle.importKey('raw', raw, 'Ed25519', false, ['verify'])
  } catch {
    return null
  }
}

async function verifyEd25519Signature(
  raw: Uint8Array,
  signatureHeader: string,
  publicKeyBase64: string
): Promise<boolean> {
  if (!signatureHeader || !publicKeyBase64) return false
  const key = await importEd25519Key(publicKeyBase64)
  if (!key) return false
  try {
    const sigBytes = Uint8Array.fromBase64(signatureHeader)
    if (sigBytes.byteLength !== 64) return false
    const sigBuf = new ArrayBuffer(sigBytes.byteLength)
    new Uint8Array(sigBuf).set(sigBytes)
    const msgBuf = new ArrayBuffer(raw.byteLength)
    new Uint8Array(msgBuf).set(raw)
    return await crypto.subtle.verify('Ed25519', key, sigBuf, msgBuf)
  } catch {
    return false
  }
}

function mailpaceConfigured(config: MailpaceEmailConfig): boolean {
  return Boolean(config.domain && DOMAIN.test(config.domain) && config.token && config.webhookKey)
}

export function mailpaceAdminView(config: MailpaceEmailConfig): AdminEmailProviderView {
  return {
    provider: 'mailpace',
    configured: mailpaceConfigured(config),
    domain: config.domain
  }
}

export async function parseMailpaceAdmin(
  body: Record<string, unknown>,
  previous: EmailProviderConfig
): Promise<ChannelAdminResult<MailpaceEmailConfig>> {
  const prev = previous.provider === 'mailpace' ? previous : null
  const domain = text(body['domain']).toLowerCase()
  const token = text(body['token']) || (prev?.token ?? '')
  const webhookKey = text(body['webhookKey']) || (prev?.webhookKey ?? '')

  if (!domain || !token || !webhookKey) {
    return {
      ok: false,
      message: 'MailPace exige le domaine, le jeton serveur et la clé publique du webhook.'
    }
  }
  if (!DOMAIN.test(domain)) {
    return { ok: false, message: 'Le domaine email est invalide.' }
  }
  const key = await importEd25519Key(webhookKey)
  if (!key) {
    return {
      ok: false,
      message: 'La clé publique MailPace doit être une clé Ed25519 en base64 (32 octets).'
    }
  }
  return {
    ok: true,
    config: { provider: 'mailpace', domain, token, webhookKey }
  }
}

export async function sendMailpace(
  message: RenderedEmail,
  config: MailpaceEmailConfig
): Promise<string> {
  if (!config.token) throw new ChannelError(503, 'not_configured', 'Jeton email manquant', true)
  if (!config.domain) throw new ChannelError(503, 'not_configured', 'Domaine email manquant', true)
  if (!DOMAIN.test(config.domain)) {
    throw new ChannelError(503, 'not_configured', 'Domaine email invalide', true)
  }

  const fromHeader =
    message.fromName && message.fromName !== message.from
      ? `${message.fromName} <${message.from}>`
      : message.from

  let response: Response
  try {
    response = await fetch(MAILPACE_SEND_URL, {
      method: 'POST',
      headers: {
        accept: 'application/json',
        'content-type': 'application/json',
        'MailPace-Server-Token': config.token
      },
      body: JSON.stringify({
        from: fromHeader,
        to: message.to,
        subject: message.subject,
        textbody: message.text,
        htmlbody: message.html,
        attachments: [
          {
            name: 'logo.png',
            content: new Uint8Array(message.logo).toBase64(),
            content_type: 'image/png',
            cid: '<logo.png>'
          }
        ],
        ...(message.reference
          ? {
              tags: [message.reference],
              replyto: `${message.reference}@inbound.${config.domain}`
            }
          : {})
      }),
      signal: AbortSignal.timeout(15_000)
    })
  } catch (error) {
    throw new ChannelError(
      502,
      'provider_unavailable',
      error instanceof Error ? error.message : 'Prestataire email indisponible',
      true
    )
  }

  if (!response.ok) {
    const detail = (await response.text()).trim().slice(0, 300)
    const retryable =
      response.status === 401 ||
      response.status === 403 ||
      response.status === 408 ||
      response.status === 429 ||
      response.status >= 500
    throw new ChannelError(
      response.status || 502,
      'provider_rejected',
      detail || `MailPace HTTP ${response.status}`,
      retryable
    )
  }

  let payload: unknown
  try {
    payload = await response.json()
  } catch {
    throw new ChannelError(502, 'provider_invalid_response', 'Réponse prestataire invalide', true)
  }
  if (!isRecord(payload)) {
    throw new ChannelError(502, 'provider_invalid_response', 'Réponse prestataire invalide', true)
  }
  const id = asString(payload['id'])
  if (!id) {
    throw new ChannelError(502, 'provider_invalid_response', 'Réponse prestataire invalide', true)
  }
  return id
}

function mailpaceEventStatus(event: string): { status: ReceiptStatus; reason?: string } | null {
  if (event === 'email.delivered') return { status: 'distribue' }
  if (event === 'email.bounced') return { status: 'echoue', reason: 'Rebond (adresse invalide)' }
  if (event === 'email.spam') return { status: 'echoue', reason: 'Rejeté comme spam' }
  return null
}

export async function receiveMailpace(
  raw: Uint8Array,
  headers: Headers,
  config: MailpaceEmailConfig
): Promise<ChannelEvent[]> {
  const signature = headers.get('X-MailPace-Signature') ?? ''
  if (!(await verifyEd25519Signature(raw, signature, config.webhookKey))) {
    throw new ChannelError(401, 'unauthorized', 'Signature webhook invalide', false)
  }

  let parsed: unknown
  try {
    parsed = JSON.parse(decoder.decode(raw))
  } catch {
    throw new ChannelError(400, 'invalid_webhook', 'JSON requis', false)
  }
  if (!isRecord(parsed)) {
    throw new ChannelError(400, 'invalid_webhook', 'JSON requis', false)
  }

  const eventName = asString(parsed['event'])
  if (eventName && isRecord(parsed['payload'])) {
    const mapped = mailpaceEventStatus(eventName)
    if (!mapped) return []
    const payload = parsed['payload']
    const tags = Array.isArray(payload['tags']) ? payload['tags'].map(asString).filter(Boolean) : []
    const emailId = asString(payload['id'])
    const reference = tags[0] || emailId
    if (!reference) return []
    const rawMsgId = asString(payload['message_id']).replace(/^<|>$/g, '').toLowerCase()
    const externalId = rawMsgId || emailId
    const rawDate = asString(payload['updated_at']) || asString(payload['created_at'])
    const parsedDate = rawDate ? new Date(rawDate) : new Date()
    const occurredAt = Number.isNaN(parsedDate.getTime())
      ? new Date().toISOString()
      : parsedDate.toISOString()
    const receipt: Receipt = {
      kind: 'receipt',
      reference,
      status: mapped.status,
      ...(mapped.reason ? { reason: mapped.reason } : {}),
      occurredAt,
      ...(externalId ? { externalId } : {}),
      ...(emailId ? { idempotencyKey: `event:${emailId}:${mapped.status}` } : {})
    }
    return [receipt]
  }

  if (!config.domain) {
    throw new ChannelError(503, 'not_configured', 'Domaine email manquant', true)
  }
  const from = emailOf(asString(parsed['from']))
  if (!from) {
    throw new ChannelError(400, 'invalid_webhook', 'Expéditeur manquant', false)
  }
  const to = emailOf(asString(parsed['to']))
  const subject = asString(parsed['subject']) || undefined
  const bodyText = asString(parsed['text']) || textOfHtml(asString(parsed['html']))
  const messageId = asString(parsed['messageId']).replace(/^<|>$/g, '')
  const inboundSuffix = `@inbound.${config.domain.toLowerCase()}`
  const localRef = to.toLowerCase().endsWith(inboundSuffix)
    ? to.slice(0, to.length - inboundSuffix.length).trim()
    : ''
  const replyTo = [
    ...new Set(
      [
        ...(localRef ? [localRef] : []),
        ...[
          asString(parsed['inReplyTo']),
          headerLinesValue(parsed['headers'], 'in-reply-to'),
          headerLinesValue(parsed['headers'], 'references')
        ].flatMap(messageReferencesIn)
      ].filter(Boolean)
    )
  ]
  const rawDate = headerLinesValue(parsed['headers'], 'date')
  const parsedDate = rawDate ? new Date(rawDate) : new Date()
  const occurredAt = Number.isNaN(parsedDate.getTime())
    ? new Date().toISOString()
    : parsedDate.toISOString()
  const idempotencyKey = messageId
    ? `inbound:${messageId}`
    : `inbound:${new Bun.CryptoHasher('sha256').update(`${from}\0${occurredAt}\0${bodyText}`).digest('hex')}`

  const reply: Reply = {
    kind: 'reply',
    channel: 'email',
    from,
    ...(to ? { to } : {}),
    text: bodyText,
    ...(subject ? { subject } : {}),
    replyTo,
    externalId: messageId,
    idempotencyKey,
    occurredAt
  }
  return [reply]
}
