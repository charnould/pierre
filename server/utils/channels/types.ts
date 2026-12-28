import type { RcsChoice } from '../../../shared/rcs-message'

export type LetterProduct = 'courrier' | 'lrar' | 'lre' | 'ere'

export type LetterDelivery =
  | { kind: 'postal'; lines: string[]; country: string }
  | {
      kind: 'electronic'
      email: string
      legalStatus: 'PROFESSIONAL' | 'INDIVIDUAL'
      firstName: string
      lastName: string
      company: string
    }

export type OutboundEmail = {
  channel: 'email'
  from: string
  to: string
  subject: string
  text: string
  reference?: string
}

export type OutboundSms = {
  channel: 'sms'
  to: string
  text: string
  reference: string
}

export type OutboundRcs = {
  channel: 'rcs'
  to: string
  text: string
  choices?: readonly RcsChoice[]
  richContent?: Record<string, unknown>
  smsFallback?: string
  reference: string
}

export type OutboundLetter = {
  channel: LetterProduct
  activityId: number
  threadId: string
  name: string
  text: string
  document: { name: string; mediaType: string; bytes: Uint8Array }
  delivery: LetterDelivery
}

export type Outbound = OutboundEmail | OutboundSms | OutboundRcs | OutboundLetter

export type RenderedEmail = OutboundEmail & {
  fromName: string
  html: string
  logo: Uint8Array
}

export type RichRcsChoice = {
  id: string
  label?: string
}

export type Reply = {
  kind: 'reply'
  channel: 'email' | 'rcs' | 'sms'
  from: string
  to?: string
  text: string
  subject?: string
  replyTo: string[]
  choice?: RichRcsChoice
  externalId: string
  idempotencyKey?: string
  occurredAt: string
}

export type ReceiptStatus = 'envoye' | 'distribue' | 'lu' | 'echoue'

export type Receipt = {
  kind: 'receipt'
  reference: string
  status: ReceiptStatus
  occurredAt: string
  externalId?: string
  idempotencyKey?: string
  reason?: string
}

export type ChannelEvent = Reply | Receipt

export type ChannelErrorCode =
  | 'not_configured'
  | 'unauthorized'
  | 'invalid_webhook'
  | 'provider_unavailable'
  | 'provider_rejected'
  | 'provider_invalid_response'

export class ChannelError extends Error {
  readonly status: number
  readonly code: ChannelErrorCode
  readonly retryable: boolean

  constructor(status: number, code: ChannelErrorCode, message: string, retryable: boolean) {
    super(message)
    this.status = status
    this.code = code
    this.retryable = retryable
    this.name = 'ChannelError'
  }
}

export type ChannelAdminResult<T> =
  { ok: true; config: T; extra?: Record<string, string> } | { ok: false; message: string }
