import type { AdminMailProviderView } from '../../../../shared/admin-providers'
import type { MailevaMailConfig, MailProviderConfig } from '../../providers'
import {
  type ChannelAdminResult,
  ChannelError,
  type ChannelErrorCode,
  type OutboundLetter,
  type Receipt
} from '../types'
import { mailevaLines, mailevaTarget } from './endpoints'
import { MailevaError, mailevaToken } from './http'
import { dispatchMaileva, mailevaAccount, unsubmittedMailevaOperations } from './send'
import { decodeBase32 } from './totp'
import { reconcileMailevaReceipts } from './track'

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

function text(value: unknown): string {
  return typeof value === 'string' ? value.trim() : ''
}

function mapMailevaCode(code: MailevaError['code']): ChannelErrorCode {
  if (code === 'not_configured') return 'not_configured'
  if (code === 'unavailable') return 'provider_unavailable'
  if (code === 'rejected') return 'provider_rejected'
  return 'provider_invalid_response'
}

function mailevaConfigured(config: MailevaMailConfig): boolean {
  return Boolean(
    mailevaTarget(config.username) && config.clientId && config.clientSecret && config.password
  )
}

export function mailevaReadyFor(
  product: OutboundLetter['channel'],
  config: MailevaMailConfig
): boolean {
  if (!mailevaConfigured(config)) return false
  const postal = product === 'courrier' || product === 'lrar'
  const lines = mailevaLines(config.address)
  if (postal) return Boolean((lines[0] || lines[1]) && lines[5])
  if (!config.senderId) return false
  if (product === 'lre' && !config.totpSecret) return false
  return true
}

export function mailevaAdminView(config: MailevaMailConfig): AdminMailProviderView {
  const lines = mailevaLines(config.address)
  return {
    provider: 'maileva',
    configured: mailevaConfigured(config),
    clientId: config.clientId,
    username: config.username,
    senderId: config.senderId,
    address: lines.join('\n'),
    target: mailevaTarget(config.username),
    postalReady: Boolean((lines[0] || lines[1]) && lines[5]),
    electronicReady: Boolean(config.senderId && config.totpSecret)
  }
}

export async function parseMailevaAdmin(
  body: Record<string, unknown>,
  previous: MailProviderConfig
): Promise<ChannelAdminResult<MailevaMailConfig>> {
  const clientId = text(body['clientId'])
  const username = text(body['username'])
  const senderId = text(body['senderId'])
  const address = text(body['address'])
  const prev = previous.provider === 'maileva' ? previous : null
  const sameAccount = prev !== null && prev.clientId === clientId && prev.username === username
  const clientSecret = text(body['clientSecret']) || (sameAccount ? prev.clientSecret : '')
  const password = text(body['password']) || (sameAccount ? prev.password : '')
  const totpSecret = text(body['totpSecret']) || (sameAccount ? prev.totpSecret : '')
  const target = mailevaTarget(username)

  if (!clientId || !username || !clientSecret || !password || !target) {
    return {
      ok: false,
      message: 'Maileva exige l’identifiant, l’utilisateur, le secret et le mot de passe.'
    }
  }
  if (senderId && !UUID.test(senderId)) {
    return { ok: false, message: 'L’expéditeur électronique est l’UUID Maileva, pas un nom.' }
  }
  if (totpSecret) {
    try {
      decodeBase32(totpSecret)
    } catch {
      return {
        ok: false,
        message: 'La clé TOTP est la clé permanente de 32 caractères, pas un code à 6 chiffres.'
      }
    }
  }
  const lines = mailevaLines(address)
  if (lines.some((line) => line.length > 38)) {
    return { ok: false, message: 'Chaque ligne d’adresse expéditeur fait 38 caractères maximum.' }
  }
  if (lines.some(Boolean) && (!lines[1] || !/^\d{5}\s+\S/.test(lines[5] ?? ''))) {
    return { ok: false, message: 'L’adresse exige un nom, un code postal et une ville.' }
  }
  const nextAccount = mailevaAccount(clientId, username)
  const previousAccount = prev ? mailevaAccount(prev.clientId, prev.username) : ''
  if (prev?.clientId && nextAccount !== previousAccount && unsubmittedMailevaOperations() > 0) {
    return { ok: false, message: 'Un envoi Maileva n’est pas encore soumis.' }
  }
  try {
    await mailevaToken({ target, clientId, clientSecret, username, password }, true)
  } catch {
    return { ok: false, message: 'Maileva a refusé les identifiants.' }
  }
  return {
    ok: true,
    config: {
      provider: 'maileva',
      clientId,
      username,
      senderId,
      address: lines.join('\n'),
      clientSecret,
      password,
      totpSecret
    }
  }
}

export async function sendMaileva(
  message: OutboundLetter,
  config: MailevaMailConfig
): Promise<string> {
  try {
    return await dispatchMaileva(
      {
        activityId: message.activityId,
        threadId: message.threadId,
        product: message.channel,
        name: message.name,
        message: message.text,
        document: message.document,
        delivery: message.delivery
      },
      config
    )
  } catch (error) {
    if (error instanceof MailevaError) {
      throw new ChannelError(
        error.code === 'not_configured' ? 503 : 502,
        mapMailevaCode(error.code),
        error.message,
        error.retryable
      )
    }
    throw error
  }
}

export function reconcileMaileva(config: MailevaMailConfig): Promise<Receipt[]> {
  return reconcileMailevaReceipts(config)
}
