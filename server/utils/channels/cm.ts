import type {
  AdminEmailProviderView,
  AdminMobileProviderView
} from '../../../shared/admin-providers'
import { constantTimeEqual, constantTimeStringEqual } from '../../../shared/crypto'
import { isRecord } from '../../../shared/primitives'
import type { RcsChoice } from '../../../shared/rcs-message'
import { normalizeTelephone } from '../contacts'
import type {
  CmEmailConfig,
  CmMobileConfig,
  EmailProviderConfig,
  MobileProviderConfig
} from '../providers'
import {
  type ChannelAdminResult,
  ChannelError,
  type ChannelEvent,
  type OutboundRcs,
  type OutboundSms,
  type Receipt,
  type ReceiptStatus,
  type RenderedEmail,
  type Reply
} from './types'

export const CM_EMAIL_URL = 'https://api.cm.com/email/gateway/v1/transactional?priority=low'
const CM_GATEWAY = 'https://gw.messaging.cm.com/v1.0/message'
const UUID = /^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$/
const DOMAIN = /^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,}$/i
const SKEW_MS = 5 * 60 * 1000
const encoder = new TextEncoder()
const decoder = new TextDecoder()

function text(value: unknown): string {
  return typeof value === 'string' ? value.trim() : ''
}

function asString(value: unknown): string {
  return typeof value === 'string' || typeof value === 'number' ? String(value).trim() : ''
}

function randomSecret(): string {
  const bytes = new Uint8Array(32)
  crypto.getRandomValues(bytes)
  return bytes.toHex()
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

function headerValue(body: Record<string, unknown>, name: string): string {
  if (!Array.isArray(body['headers'])) return ''
  for (const header of body['headers']) {
    if (!isRecord(header)) continue
    const key = asString(header['Name'] ?? header['name'])
    if (key.toLowerCase() !== name) continue
    return asString(header['Value'] ?? header['value'])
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

// ---------------------------------------------------------------------------
// Email CM.com
// ---------------------------------------------------------------------------

function cmEmailConfigured(config: CmEmailConfig): boolean {
  return Boolean(
    config.domain && DOMAIN.test(config.domain) && config.token && config.account && config.secret
  )
}

export function cmEmailAdminView(config: CmEmailConfig): AdminEmailProviderView {
  return {
    provider: 'cm',
    configured: cmEmailConfigured(config),
    domain: config.domain,
    account: config.account
  }
}

export function parseCmEmailAdmin(
  body: Record<string, unknown>,
  previous: EmailProviderConfig
): ChannelAdminResult<CmEmailConfig> {
  const prev = previous.provider === 'cm' ? previous : null
  const domain = text(body['domain']).toLowerCase()
  const pastedToken = text(body['token'])
  const account = text(body['account'])
  const pastedSecret = text(body['secret'])
  const token = pastedToken || (prev?.token ?? '')
  const secret = pastedSecret || (prev?.secret ?? '')
  if (!domain || !token || !account || !secret) {
    return {
      ok: false,
      message: 'L’email exige le domaine, le jeton, l’identifiant et le secret.'
    }
  }
  if (!DOMAIN.test(domain)) return { ok: false, message: 'Le domaine email est invalide.' }
  if (pastedToken && !UUID.test(pastedToken)) {
    return { ok: false, message: 'Le jeton email doit être un UUID avec ses tirets.' }
  }
  if (!UUID.test(account)) {
    return { ok: false, message: 'L’identifiant de compte doit être un UUID avec ses tirets.' }
  }
  return {
    ok: true,
    config: { provider: 'cm', domain, token, account, secret }
  }
}

export async function sendCmEmail(message: RenderedEmail, config: CmEmailConfig): Promise<string> {
  if (!config.token) throw new ChannelError(503, 'not_configured', 'Jeton email manquant', true)
  if (!config.domain) throw new ChannelError(503, 'not_configured', 'Domaine email manquant', true)
  if (!DOMAIN.test(config.domain)) {
    throw new ChannelError(503, 'not_configured', 'Domaine email invalide', true)
  }

  let response: Response
  try {
    response = await fetch(CM_EMAIL_URL, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'x-cm-producttoken': config.token
      },
      body: JSON.stringify({
        from: { email: message.from, name: message.fromName },
        to: [{ email: message.to }],
        subject: message.subject,
        text: message.text,
        html: message.html,
        attachments: [
          {
            fileName: 'logo.png',
            content: new Uint8Array(message.logo).toBase64(),
            contentType: 'image/png',
            contentId: 'logo.png'
          }
        ],
        ...(message.reference ? { customerReference: message.reference } : {})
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
      detail || `CM.com HTTP ${response.status}`,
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
  const messageId = typeof payload['messageId'] === 'string' ? payload['messageId'].trim() : ''
  if (payload['success'] !== true || !messageId) {
    throw new ChannelError(502, 'provider_invalid_response', 'Réponse prestataire invalide', true)
  }
  return messageId
}

/** HMAC-SHA512(svix-id.svix-timestamp.corps), clé UTF-8 brute. */
async function cmEmailSignatureValid(
  id: string,
  timestamp: string,
  signature: string,
  body: Uint8Array,
  secret: string
): Promise<boolean> {
  if (!secret || !id || !/^\d+$/.test(timestamp) || !signature) return false
  const at = Number(timestamp)
  if (!Number.isSafeInteger(at) || Math.abs(Date.now() - at) > SKEW_MS) return false
  const key = await crypto.subtle.importKey(
    'raw',
    encoder.encode(secret),
    { name: 'HMAC', hash: 'SHA-512' },
    false,
    ['sign']
  )
  const prefix = encoder.encode(`${id}.${timestamp}.`)
  const data = new Uint8Array(prefix.length + body.length)
  data.set(prefix)
  data.set(body, prefix.length)
  const digest = new Uint8Array(await crypto.subtle.sign('HMAC', key, data))
  return constantTimeEqual(encoder.encode(digest.toBase64()), encoder.encode(signature))
}

function cmEmailStatus(type: string, bounceType: string): ReceiptStatus | null {
  if (type === 'sent') return 'envoye'
  if (type === 'delivered') return 'distribue'
  if (type === 'opened') return 'lu'
  if (type === 'failed' || type === 'suppressed') return 'echoue'
  if (type === 'bounced') return bounceType === 'Soft Bounce' ? null : 'echoue'
  return null
}

function cmEmailFailureReason(data: Record<string, unknown>, type: string): string {
  const bounce = data['bounce']
  if (isRecord(bounce)) {
    const message = asString(bounce['message'])
    if (message) return message.slice(0, 300)
  }
  const message = asString(data['message'])
  if (message) return message.slice(0, 300)
  const failed = data['failed']
  if (isRecord(failed) && Array.isArray(failed['messages'])) {
    const joined = failed['messages'].map(asString).filter(Boolean).join(' ')
    if (joined) return joined.slice(0, 300)
  }
  const suppressed = data['suppressed']
  if (isRecord(suppressed)) {
    const msg = asString(suppressed['message'])
    if (msg) return msg.slice(0, 300)
  }
  return type === 'bounced' ? 'Rebond (adresse invalide)' : 'Échec d’acheminement'
}

export async function receiveCmEmail(
  raw: Uint8Array,
  headers: Headers,
  config: CmEmailConfig
): Promise<ChannelEvent[]> {
  const id = headers.get('svix-id') ?? ''
  const timestamp = headers.get('svix-timestamp') ?? ''
  const signature = headers.get('svix-signature') ?? ''
  if (!(await cmEmailSignatureValid(id, timestamp, signature, raw, config.secret))) {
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

  const dated = new Date(asString(parsed['date']) || asString(parsed['createdAt']))
  const occurredAt = Number.isNaN(dated.getTime())
    ? new Date(Number(timestamp)).toISOString()
    : dated.toISOString()

  if (asString(parsed['type']) === 'Inbound') {
    if (!config.domain) {
      throw new ChannelError(503, 'not_configured', 'Domaine email manquant', true)
    }
    const messageId =
      asString(headers.get('cm-message-id')) || asString(parsed['messageId']).replace(/^<|>$/g, '')
    const recipient = emailOf(asString(parsed['originalRecipient']) || asString(parsed['to']))
    const from = emailOf(asString(parsed['from']))
    const references = Array.isArray(parsed['references']) ? parsed['references'] : []
    const replyTo = [
      ...new Set(
        [
          asString(parsed['inReplyTo']),
          ...references.map(asString),
          headerValue(parsed, 'in-reply-to'),
          headerValue(parsed, 'references')
        ].flatMap(messageReferencesIn)
      )
    ]
    const subject = asString(parsed['subject']) || undefined
    const bodyText = asString(parsed['textBody']) || textOfHtml(asString(parsed['htmlBody']))
    const reply: Reply = {
      kind: 'reply',
      channel: 'email',
      from,
      to: recipient,
      text: bodyText,
      ...(subject ? { subject } : {}),
      replyTo,
      externalId: messageId,
      idempotencyKey: `inbound:${id}`,
      occurredAt
    }
    return [reply]
  }

  const data = isRecord(parsed['data']) ? parsed['data'] : null
  if (!data) return []
  const type = asString(parsed['type'])
  const bounce = isRecord(data['bounce']) ? data['bounce'] : null
  const bounceType = bounce ? asString(bounce['type']) : ''
  const status = cmEmailStatus(type, bounceType)
  if (!status) return []
  const reference = asString(data['customerReference'])
  if (!reference) return []
  const eventId = asString(data['id'])
  const externalId = asString(parsed['messageId']).toLowerCase()
  const receipt: Receipt = {
    kind: 'receipt',
    reference,
    status,
    ...(status === 'echoue' ? { reason: cmEmailFailureReason(data, type) } : {}),
    occurredAt,
    ...(externalId ? { externalId } : {}),
    ...(eventId ? { idempotencyKey: `event:${eventId}` } : {})
  }
  return [receipt]
}

// ---------------------------------------------------------------------------
// Mobile (RCS / SMS) CM.com
// ---------------------------------------------------------------------------

/** National / E.164 / `00` → format CM `00…`. Vide si ce n’est pas un mobile valide. */
export function toCmNumber(phone: string): string {
  const { value, status } = normalizeTelephone(phone)
  if (status === 'invalid' || !value.startsWith('+')) return ''
  return `00${value.slice(1)}`
}

type CmSuggestion =
  | { action: 'Reply'; label: string; postbackdata: string }
  | {
      action: 'Dial'
      label: string
      postbackdata: string
      dial: { PhoneNumber: string }
    }
  | { action: 'Openurl'; label: string; postbackdata: string; url: string }

export function toCmSuggestions(choices: readonly RcsChoice[]): CmSuggestion[] {
  return choices.map((choice) => {
    const { label } = choice
    switch (choice.type) {
      case 'reply':
        return { action: 'Reply', label, postbackdata: label }
      case 'dial':
        return {
          action: 'Dial',
          label,
          postbackdata: label,
          dial: { PhoneNumber: choice.phone.replace(/[^\d+*#]/g, '') }
        }
      case 'url':
        return {
          action: 'Openurl',
          label,
          postbackdata: label,
          url: choice.url
        }
    }
  })
}

function cmMobileConfigured(config: CmMobileConfig): boolean {
  return Boolean(config.token && config.from && config.secret)
}

export function cmMobileAdminView(config: CmMobileConfig): AdminMobileProviderView {
  return {
    provider: 'cm',
    configured: cmMobileConfigured(config),
    from: config.from,
    secret: config.secret
  }
}

export function parseCmMobileAdmin(
  body: Record<string, unknown>,
  previous: MobileProviderConfig
): ChannelAdminResult<CmMobileConfig> {
  const prev = previous.provider === 'cm' ? previous : null
  if (body['regenerateSecret'] === true) {
    if (!prev || !cmMobileConfigured(prev)) {
      return { ok: false, message: 'Le RCS n’est pas encore enregistré.' }
    }
    const secret = randomSecret()
    return { ok: true, config: { ...prev, secret }, extra: { secret } }
  }
  const pastedToken = text(body['token'])
  const from = text(body['from'])
  const token = pastedToken || (prev?.token ?? '')
  if (!token || !from) {
    return { ok: false, message: 'Le RCS exige le jeton et le nom d’expéditeur.' }
  }
  if (pastedToken && !UUID.test(pastedToken)) {
    return { ok: false, message: 'Le jeton RCS doit être un UUID avec ses tirets.' }
  }
  const pastedSecret = text(body['secret'])
  if (pastedSecret && !/^[0-9a-f]{64}$/i.test(pastedSecret)) {
    return { ok: false, message: 'Le secret RCS doit faire 64 caractères hexadécimaux.' }
  }
  const generated = !prev?.secret && !pastedSecret
  const secret = pastedSecret || prev?.secret || randomSecret()
  return {
    ok: true,
    config: { provider: 'cm', from, token, secret },
    ...(generated ? { extra: { secret } } : {})
  }
}

function isZeroCode(value: unknown): boolean {
  return value === 0 || (typeof value === 'string' && value.trim() === '0')
}

type CmAcceptance = 'accepted' | 'rejected' | 'invalid'
type CmCode = 'ok' | 'error' | 'invalid'

function cmCode(value: unknown): CmCode {
  if (isZeroCode(value)) return 'ok'
  if (typeof value === 'number' && Number.isFinite(value)) return 'error'
  if (typeof value === 'string' && value.trim()) return 'error'
  return 'invalid'
}

function cmAcceptance(body: unknown, reference: string): CmAcceptance {
  if (!isRecord(body)) return 'invalid'
  const rootCode = cmCode(body['errorCode'])
  if (rootCode === 'error') return 'rejected'
  if (rootCode === 'invalid') return 'invalid'
  const rawMessages = body['messages']
  const messages: unknown[] = Array.isArray(rawMessages)
    ? (rawMessages as unknown[])
    : isRecord(rawMessages) && Array.isArray(rawMessages['msg'])
      ? (rawMessages['msg'] as unknown[])
      : []
  const message = messages.find((item) => isRecord(item) && item['reference'] === reference)
  if (!isRecord(message)) return 'invalid'
  const status = typeof message['status'] === 'string' ? message['status'].toLowerCase() : ''
  const messageCode = cmCode(message['messageErrorCode'])
  const itemCode = 'errorCode' in message ? cmCode(message['errorCode']) : 'ok'
  if (status === 'rejected' || messageCode === 'error' || itemCode === 'error') return 'rejected'
  return status === 'accepted' && messageCode === 'ok' && itemCode === 'ok' ? 'accepted' : 'invalid'
}

function cmErrorMessage(body: unknown, status: number): string {
  if (typeof body === 'string' && body.trim()) return body.trim().slice(0, 300)
  if (isRecord(body)) {
    if (typeof body['message'] === 'string' && body['message'].trim()) return body['message'].trim()
    if (typeof body['details'] === 'string' && body['details'].trim()) return body['details'].trim()
    try {
      return JSON.stringify(body).slice(0, 300)
    } catch {
      // fall through
    }
  }
  return `CM.com HTTP ${status}`
}

export async function sendCmMobile(
  message: OutboundSms | OutboundRcs,
  config: CmMobileConfig
): Promise<string> {
  if (!config.token || !config.from) {
    throw new ChannelError(503, 'not_configured', 'RCS non paramétré', true)
  }
  const cmPhone = toCmNumber(message.to)
  const channels = message.channel === 'sms' ? (['SMS'] as const) : (['RCS'] as const)
  const bodyContent =
    message.channel === 'rcs' ? (message.smsFallback ?? message.text) : message.text
  const richContent =
    message.channel === 'rcs'
      ? (message.richContent ?? {
          conversation: [{ text: message.text }],
          ...(message.choices && message.choices.length > 0
            ? { suggestions: toCmSuggestions(message.choices) }
            : {})
        })
      : undefined

  const payload = {
    messages: {
      msg: [
        {
          from: config.from,
          to: [{ number: cmPhone }],
          allowedChannels: [...channels],
          body: { type: 'auto', content: bodyContent },
          ...(richContent ? { richContent } : {}),
          reference: message.reference
        }
      ]
    }
  }

  let response: Response
  try {
    response = await fetch(CM_GATEWAY, {
      method: 'POST',
      headers: {
        accept: 'application/json',
        'content-type': 'application/json',
        'X-CM-PRODUCTTOKEN': config.token
      },
      body: JSON.stringify(payload),
      signal: AbortSignal.timeout(15_000)
    })
  } catch (error) {
    throw new ChannelError(
      502,
      'provider_unavailable',
      error instanceof Error ? error.message : 'Prestataire mobile indisponible',
      true
    )
  }

  const rawText = await response.text()
  let body: unknown
  try {
    body = rawText ? JSON.parse(rawText) : null
  } catch {
    body = rawText
  }

  if (!response.ok) {
    const status = response.status >= 400 && response.status <= 599 ? response.status : 502
    const retryable =
      response.status === 401 ||
      response.status === 403 ||
      response.status === 408 ||
      response.status === 429 ||
      response.status >= 500
    throw new ChannelError(status, 'provider_rejected', cmErrorMessage(body, status), retryable)
  }

  const acceptance = cmAcceptance(body, message.reference)
  if (acceptance !== 'accepted') {
    throw new ChannelError(
      502,
      acceptance === 'rejected' ? 'provider_rejected' : 'provider_invalid_response',
      acceptance === 'rejected' ? cmErrorMessage(body, 502) : 'Réponse prestataire invalide',
      acceptance === 'invalid'
    )
  }
  return ''
}

function objects(value: unknown): Record<string, unknown>[] {
  if (Array.isArray(value)) {
    return value.filter((item): item is Record<string, unknown> => isRecord(item))
  }
  return isRecord(value) ? [value] : []
}

function payloadsFrom(raw: unknown): Record<string, unknown>[] {
  const root = objects(raw)
  if (root.length !== 1) return root
  const messages = root[0]?.['messages']
  if (isRecord(messages)) return objects(messages['msg'])
  return root
}

function stringAt(value: unknown, ...path: string[]): string | null {
  let current = value
  for (const key of path) {
    if (!isRecord(current)) return null
    current = current[key]
  }
  return typeof current === 'string' && current.trim() ? current.trim() : null
}

function numberAt(value: unknown, ...path: string[]): number | null {
  let current = value
  for (const key of path) {
    if (!isRecord(current)) return null
    current = current[key]
  }
  const number = typeof current === 'number' ? current : Number(current)
  return Number.isFinite(number) ? number : null
}

function providerEventId(payload: Record<string, unknown>): string | null {
  return (
    stringAt(payload, 'messageId') ??
    stringAt(payload, 'message', 'id') ??
    stringAt(payload, 'event', 'id') ??
    stringAt(payload, 'id') ??
    (stringAt(payload, 'messageContext') ? stringAt(payload, 'reference') : null)
  )
}

function inboundIdempotencyKey(
  payload: Record<string, unknown>,
  phone: string,
  occurredAt: string,
  content: string,
  contextReference: string | null
): string {
  const eventId = providerEventId(payload)
  const identity = eventId
    ? `event:${eventId}`
    : `fingerprint:${phone}\0${occurredAt}\0${content}\0${contextReference ?? ''}`
  return `inbound:${new Bun.CryptoHasher('sha256').update(identity).digest('hex')}`
}

/** CM envoie `timeUtc` en UTC, sans `Z`. */
function cmInstant(value: string): string | null {
  const trimmed = value.trim()
  const withZone = /(?:Z|[+-]\d{2}:?\d{2})$/.test(trimmed) ? trimmed : `${trimmed}Z`
  const date = new Date(withZone)
  return Number.isNaN(date.getTime()) ? null : date.toISOString()
}

function statusFromCm(code: number): ReceiptStatus | null {
  if (code === 0) return 'envoye'
  if (code === 1 || code === 3) return 'echoue'
  if (code === 2) return 'distribue'
  if (code === 4) return 'lu'
  return null
}

function parseCmMobileItem(payload: Record<string, unknown>): ChannelEvent {
  const statusCode = numberAt(payload, 'status', 'code')
  if (statusCode != null) {
    const reference = stringAt(payload, 'reference')
    if (!reference) {
      throw new ChannelError(400, 'invalid_webhook', 'Statut webhook incomplet', false)
    }
    const status = statusFromCm(statusCode)
    if (!status) {
      throw new ChannelError(400, 'invalid_webhook', 'Statut webhook inconnu', false)
    }
    const occurredAt = stringAt(payload, 'received') ?? stringAt(payload, 'timeUtc')
    if (!occurredAt || Number.isNaN(new Date(occurredAt).getTime())) {
      throw new ChannelError(400, 'invalid_webhook', 'Horodatage webhook invalide', false)
    }
    return {
      kind: 'receipt',
      reference,
      status,
      occurredAt
    }
  }

  const rawPhone = stringAt(payload, 'from', 'number')
  if (!rawPhone) throw new ChannelError(400, 'invalid_webhook', 'Expéditeur manquant', false)
  const phone = normalizeTelephone(rawPhone)
  if (phone.status === 'invalid') {
    throw new ChannelError(400, 'invalid_webhook', 'Expéditeur invalide', false)
  }
  const rawTime = stringAt(payload, 'timeUtc')
  const occurredAt = rawTime ? cmInstant(rawTime) : null
  if (!occurredAt) {
    throw new ChannelError(400, 'invalid_webhook', 'Horodatage webhook invalide', false)
  }
  const channel: 'rcs' | 'sms' =
    stringAt(payload, 'channel')?.toLowerCase() === 'sms' ? 'sms' : 'rcs'
  const contextReference =
    stringAt(payload, 'messageContext') ??
    (channel === 'sms' ? stringAt(payload, 'reference') : null)
  const textContent = stringAt(payload, 'message', 'text')
  const postback = stringAt(payload, 'event', 'custom', 'postbackdata')
  const label = stringAt(payload, 'event', 'custom', 'label')
  const content =
    textContent ?? (label || postback ? `Le locataire a choisi « ${label ?? postback} ».` : null)
  if (!content) throw new ChannelError(400, 'invalid_webhook', 'Contenu webhook manquant', false)

  return {
    kind: 'reply',
    channel,
    from: phone.value,
    text: content,
    replyTo: contextReference ? [contextReference] : [],
    ...(postback ? { choice: { id: postback, ...(label ? { label } : {}) } } : {}),
    externalId: providerEventId(payload) ?? '',
    idempotencyKey: inboundIdempotencyKey(
      payload,
      phone.value,
      occurredAt,
      content,
      contextReference
    ),
    occurredAt
  }
}

export function receiveCmMobile(
  raw: Uint8Array,
  headers: Headers,
  config: CmMobileConfig
): ChannelEvent[] {
  const secret = headers.get('Webhook-Secret') ?? undefined
  if (!config.secret || !secret || !constantTimeStringEqual(secret, config.secret)) {
    throw new ChannelError(401, 'unauthorized', 'Webhook key invalide', false)
  }
  let parsed: unknown
  try {
    const rawText = decoder.decode(raw)
    parsed = rawText ? JSON.parse(rawText) : null
  } catch {
    throw new ChannelError(400, 'invalid_webhook', 'JSON requis', false)
  }
  const items = payloadsFrom(parsed)
  if (items.length === 0) {
    throw new ChannelError(400, 'invalid_webhook', 'Webhook vide', false)
  }
  const events: ChannelEvent[] = []
  let firstError: ChannelError | null = null
  for (const item of items) {
    try {
      events.push(parseCmMobileItem(item))
    } catch (error) {
      if (error instanceof ChannelError && error.code === 'invalid_webhook' && items.length > 1) {
        console.warn('[post.webhook.rcs] Ignored invalid batch item:', error.message)
        firstError ??= error
        continue
      }
      throw error
    }
  }
  if (events.length === 0 && firstError) throw firstError
  return events
}
