import type { CommunicationChannel, OutboundMessageActivity } from '../../../shared/activities'
import type {
  AdminEmailProviderView,
  AdminMailProviderView,
  AdminMobileProviderView
} from '../../../shared/admin-providers'
import { handleRichRcsReply } from '../bulk/rich-rcs'
import {
  communicationFromReference,
  communicationReference,
  findRecentThread,
  nextStatusTimestamp
} from '../communications/parsing'
import { settleDefinitiveRcsFailure } from '../communications/rcs-sms-fallback'
import {
  claimOutboundDispatch,
  createInbound,
  createUnmatchedInbound,
  releaseOutboundDispatch
} from '../communications/storage'
import { normalizeEmail } from '../contacts'
import { settleDelivery } from '../delivery-status'
import {
  type EmailProviderConfig,
  type MailProviderConfig,
  type MobileProviderConfig,
  type Providers,
  readProviders
} from '../providers'
import { emailReady, name, readSetupBytes } from '../setup-store'
import {
  cmEmailAdminView,
  cmMobileAdminView,
  parseCmEmailAdmin,
  parseCmMobileAdmin,
  receiveCmEmail,
  receiveCmMobile,
  sendCmEmail,
  sendCmMobile
} from './cm'
import {
  mailevaAdminView,
  mailevaReadyFor,
  parseMailevaAdmin,
  reconcileMaileva,
  sendMaileva
} from './maileva/index'
import { mailpaceAdminView, parseMailpaceAdmin, receiveMailpace, sendMailpace } from './mailpace'
import {
  type ChannelAdminResult,
  ChannelError,
  type ChannelEvent,
  type LetterProduct,
  type Outbound,
  type OutboundEmail,
  type Receipt,
  type RenderedEmail,
  type Reply
} from './types'

const RECONCILE_INTERVAL_MS = 6 * 60 * 1000
const decoder = new TextDecoder()

function escapeHtml(value: string): string {
  return value
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll('\n', '<br>')
}

function domainOf(email: string): string {
  const lowered = email.trim().toLowerCase()
  const at = lowered.lastIndexOf('@')
  return at === -1 ? '' : lowered.slice(at + 1)
}

function mediumOf(channel: CommunicationChannel): string {
  switch (channel) {
    case 'courrier_simple':
      return 'courrier'
    case 'lettre_recommandee_avec_accuse_de_reception':
      return 'lrar'
    case 'envoi_recommande_electronique':
      return 'ere'
    case 'lettre_recommandee_electronique':
      return 'lre'
    default:
      return channel
  }
}

function renderEmail(message: OutboundEmail, configuredDomain: string): RenderedEmail {
  const fromDomain = domainOf(message.from)
  if (!configuredDomain) {
    throw new ChannelError(503, 'not_configured', 'Domaine email manquant', true)
  }
  if (fromDomain !== configuredDomain) {
    throw new ChannelError(
      503,
      'not_configured',
      'Le domaine de l’expéditeur ne correspond pas au canal email.',
      true
    )
  }
  if (!emailReady()) {
    throw new ChannelError(503, 'not_configured', 'Gabarit email incomplet', true)
  }
  const template = decoder.decode(readSetupBytes('email/html') ?? new Uint8Array())
  const logo = readSetupBytes('email/logo.png')
  if (!logo) {
    throw new ChannelError(503, 'not_configured', 'Gabarit email incomplet', true)
  }
  return {
    ...message,
    fromName: name() || message.from,
    html: template
      .replaceAll('{{ message }}', escapeHtml(message.text))
      .replaceAll('{{ logo_inline_cid }}', 'cid:logo.png'),
    logo
  }
}

export function mailReadyFor(
  product: LetterProduct,
  providers: Providers = readProviders()
): boolean {
  if (providers.mail.provider === 'maileva') return mailevaReadyFor(product, providers.mail)
  return false
}

export function channelAdminView(providers: Providers): {
  email: AdminEmailProviderView
  mobile: AdminMobileProviderView
  mail: AdminMailProviderView
} {
  const email: AdminEmailProviderView =
    providers.email.provider === 'cm'
      ? cmEmailAdminView(providers.email)
      : providers.email.provider === 'mailpace'
        ? mailpaceAdminView(providers.email)
        : { provider: '', configured: false, domain: '' }

  const mobile: AdminMobileProviderView =
    providers.mobile.provider === 'cm'
      ? cmMobileAdminView(providers.mobile)
      : { provider: '', configured: false }

  const mail: AdminMailProviderView =
    providers.mail.provider === 'maileva'
      ? mailevaAdminView(providers.mail)
      : { provider: '', configured: false }

  return { email, mobile, mail }
}

export async function parseEmailAdmin(
  body: Record<string, unknown>,
  previous: EmailProviderConfig
): Promise<ChannelAdminResult<EmailProviderConfig>> {
  const provider = typeof body['provider'] === 'string' ? body['provider'].trim().toLowerCase() : ''
  if (provider === 'cm') return parseCmEmailAdmin(body, previous)
  if (provider === 'mailpace') return parseMailpaceAdmin(body, previous)
  return { ok: false, message: 'Prestataire email inconnu.' }
}

export function parseMobileAdmin(
  body: Record<string, unknown>,
  previous: MobileProviderConfig
): ChannelAdminResult<MobileProviderConfig> {
  const provider = typeof body['provider'] === 'string' ? body['provider'].trim().toLowerCase() : ''
  if (provider === 'cm' || (body['regenerateSecret'] === true && previous.provider === 'cm')) {
    return parseCmMobileAdmin(body, previous)
  }
  return { ok: false, message: 'Prestataire mobile inconnu.' }
}

export async function parseMailAdmin(
  body: Record<string, unknown>,
  previous: MailProviderConfig
): Promise<ChannelAdminResult<MailProviderConfig>> {
  const provider = typeof body['provider'] === 'string' ? body['provider'].trim().toLowerCase() : ''
  if (provider === 'maileva') return parseMailevaAdmin(body, previous)
  return { ok: false, message: 'Prestataire courrier inconnu.' }
}

export async function send(message: Outbound): Promise<string> {
  const providers = readProviders()
  if (message.channel === 'email') {
    if (providers.email.provider === 'cm') {
      return sendCmEmail(renderEmail(message, providers.email.domain), providers.email)
    }
    if (providers.email.provider === 'mailpace') {
      return sendMailpace(renderEmail(message, providers.email.domain), providers.email)
    }
    throw new ChannelError(503, 'not_configured', 'Canal email non paramétré', true)
  }

  if (message.channel === 'rcs' || message.channel === 'sms') {
    if (providers.mobile.provider === 'cm') {
      return sendCmMobile(message, providers.mobile)
    }
    throw new ChannelError(503, 'not_configured', 'Canal mobile non paramétré', true)
  }

  if (providers.mail.provider === 'maileva') {
    return sendMaileva(message, providers.mail)
  }
  throw new ChannelError(503, 'not_configured', 'Canal courrier non paramétré', false)
}

async function dispatchSmsFallback(sms: OutboundMessageActivity): Promise<void> {
  if (!sms.recipient || !sms.content) return
  const dispatch = claimOutboundDispatch(sms.id)
  if (dispatch === 'pending') throw new Error('SMS fallback dispatch pending')
  if (dispatch === 'not_queued') return
  try {
    await send({
      channel: 'sms',
      to: sms.recipient,
      text: sms.content,
      reference: communicationReference(sms.id)
    })
  } catch (error) {
    if (!(error instanceof ChannelError) || error.retryable) {
      releaseOutboundDispatch(sms.id)
      throw error
    }
    settleDelivery({
      activity_id: sms.id,
      type: 'sms',
      statut: 'echoue',
      occurred_at: nextStatusTimestamp(sms)
    })
    return
  }
  settleDelivery({
    activity_id: sms.id,
    type: 'sms',
    statut: 'envoye',
    occurred_at: nextStatusTimestamp(sms)
  })
}

function acceptEmailReply(event: Reply): void {
  const email = readProviders().email
  const domain = email.provider === '' ? '' : email.domain
  if (!domain) {
    throw new ChannelError(503, 'not_configured', 'Domaine email manquant', true)
  }
  if (event.to) {
    const toDomain = domainOf(event.to)
    if (toDomain !== domain && toDomain !== `inbound.${domain}`) return
  }
  const sender = normalizeEmail(event.from)
  if (sender.status === 'invalid') return
  const idempotencyKey = event.idempotencyKey ?? (event.externalId || null)

  for (const echo of event.replyTo) {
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
        subject: event.subject ?? null,
        body: event.text,
        occurredAt: event.occurredAt,
        threadId: activity.threadId ?? activity.id,
        idempotencyKey,
        externalId: event.externalId || null
      })
      return
    }
  }

  createUnmatchedInbound({
    channel: 'email',
    senderRole: 'tiers',
    senderAddress: sender.value,
    subject: event.subject ?? null,
    body: event.text,
    occurredAt: event.occurredAt,
    idempotencyKey,
    externalId: event.externalId || null
  })
}

function acceptMobileReply(event: Reply): void {
  const idempotencyKey = event.idempotencyKey ?? (event.externalId || null)
  const externalId = event.externalId || null

  for (const ref of event.replyTo) {
    const source = communicationFromReference(ref)
    if (
      source &&
      (source.channel === 'rcs' || source.channel === 'sms') &&
      (source.recipient === event.from || source.type === 'message_entrant')
    ) {
      const inbound = createInbound({
        module: source.module,
        targetRef: source.targetRef,
        channel: event.channel,
        senderRole: source.id_bail ? 'locataire' : 'tiers',
        senderAddress: event.from,
        body: event.text,
        occurredAt: event.occurredAt,
        threadId: source.threadId ?? source.id,
        idempotencyKey,
        externalId
      })
      if (event.choice) {
        handleRichRcsReply(source, inbound, event.choice)
      }
      return
    }
  }

  if (event.replyTo.length > 0) {
    createUnmatchedInbound({
      channel: event.channel,
      senderRole: 'tiers',
      senderAddress: event.from,
      body: event.text,
      occurredAt: event.occurredAt,
      idempotencyKey,
      externalId
    })
    return
  }

  const recent = findRecentThread('mobile', event.from, new Date(event.occurredAt))
  if (recent) {
    createInbound({
      module: recent.module,
      targetRef: recent.targetRef,
      channel: event.channel,
      senderRole: recent.id_bail ? 'locataire' : 'tiers',
      senderAddress: event.from,
      body: event.text,
      occurredAt: event.occurredAt,
      threadId: recent.threadId,
      idempotencyKey,
      externalId
    })
    return
  }

  createUnmatchedInbound({
    channel: event.channel,
    senderRole: 'tiers',
    senderAddress: event.from,
    body: event.text,
    occurredAt: event.occurredAt,
    idempotencyKey,
    externalId
  })
}

async function acceptReceipt(
  event: Receipt,
  expectedFamily?: 'email' | 'mobile' | 'mail'
): Promise<void> {
  const activity = communicationFromReference(event.reference)
  if (!activity || !activity.channel) {
    if (expectedFamily === 'mobile') {
      throw new ChannelError(400, 'invalid_webhook', 'Référence de communication invalide', false)
    }
    return
  }
  if (expectedFamily === 'email' && activity.channel !== 'email') return
  if (expectedFamily === 'mobile' && activity.channel !== 'rcs' && activity.channel !== 'sms') {
    throw new ChannelError(400, 'invalid_webhook', 'Référence de communication invalide', false)
  }

  if (activity.channel === 'rcs' && event.status === 'echoue') {
    const { smsFallback } = settleDefinitiveRcsFailure(activity.id, event.occurredAt)
    if (smsFallback) await dispatchSmsFallback(smsFallback)
    return
  }

  settleDelivery({
    activity_id: activity.id,
    type: mediumOf(activity.channel),
    statut: event.status,
    ...(event.reason ? { reason: event.reason } : {}),
    occurred_at: event.occurredAt,
    ...(event.externalId ? { id_externe: event.externalId } : {}),
    ...(event.idempotencyKey ? { idempotency_key: event.idempotencyKey } : {})
  })
}

async function accept(
  event: ChannelEvent,
  expectedFamily?: 'email' | 'mobile' | 'mail'
): Promise<void> {
  if (event.kind === 'reply') {
    if (event.channel === 'email') acceptEmailReply(event)
    else acceptMobileReply(event)
    return
  }
  await acceptReceipt(event, expectedFamily)
}

export async function ingest(
  family: 'email' | 'mobile',
  raw: Uint8Array,
  headers: Headers
): Promise<void> {
  const providers = readProviders()
  let events: ChannelEvent[]
  if (family === 'email') {
    if (providers.email.provider === 'cm') {
      events = await receiveCmEmail(raw, headers, providers.email)
    } else if (providers.email.provider === 'mailpace') {
      events = await receiveMailpace(raw, headers, providers.email)
    } else {
      throw new ChannelError(401, 'unauthorized', 'Signature webhook invalide', false)
    }
  } else {
    if (providers.mobile.provider === 'cm') {
      events = receiveCmMobile(raw, headers, providers.mobile)
    } else {
      throw new ChannelError(401, 'unauthorized', 'Webhook key invalide', false)
    }
  }

  let processed = 0
  let firstError: ChannelError | null = null
  for (const event of events) {
    try {
      await accept(event, family)
      processed += 1
    } catch (error) {
      if (error instanceof ChannelError && error.code === 'invalid_webhook' && events.length > 1) {
        console.warn(`[post.webhook.${family}] Ignored invalid batch item:`, error.message)
        firstError ??= error
        continue
      }
      throw error
    }
  }
  if (processed === 0 && firstError) throw firstError
}

export async function reconcileMail(): Promise<void> {
  const mail = readProviders().mail
  if (mail.provider !== 'maileva') return
  const receipts = await reconcileMaileva(mail)
  for (const receipt of receipts) {
    await accept(receipt, 'mail')
  }
}

let reconciliationStarted = false

export function startMailReconciliation(): void {
  if (reconciliationStarted || Bun.env['NODE_ENV'] === 'test') return
  reconciliationStarted = true
  const timer = setInterval(() => {
    void reconcileMail().catch((error) => {
      console.error('[mail.reconcile] unexpected error:', error)
    })
  }, RECONCILE_INTERVAL_MS)
  timer.unref()
}
