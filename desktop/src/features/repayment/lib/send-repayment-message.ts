import { firstListLine } from '@pierre/shared/core-data'
import type { RepaymentNotificationChannel } from '@pierre/shared/notification-repayment'
import type { RcsContenu } from '@pierre/shared/rcs-message'

import { serverApi } from '@/shared/api'
import type { Activity, CreateActivityBody } from '@/shared/types/activities'

import { buildRepaymentMessageActivity } from './repayment-activity-mutations'

export type RepaymentMessageResult =
  { ok: true } | { ok: false; message?: string; activity?: Activity }

export function repaymentFallbackDestinataire(
  tenant: Record<string, unknown>,
  channel: RepaymentNotificationChannel
): string {
  const fallback =
    channel === 'email'
      ? tenant['emails_titulaires']
      : channel === 'rcs'
        ? tenant['telephones_titulaires']
        : tenant['adresse_voie']
  if (typeof fallback !== 'string') return ''
  return channel === 'email' || channel === 'rcs'
    ? (firstListLine(fallback) ?? '')
    : fallback.trim()
}

export async function sendRepaymentRcs(params: {
  url: string | undefined
  tenantId: string
  recipient: string
  content: RcsContenu
}): Promise<RepaymentMessageResult> {
  const recipient = params.recipient.trim()
  if (!params.url || !recipient) return { ok: false }
  const response = await serverApi.sendCommunication({
    url: params.url,
    idempotencyKey: crypto.randomUUID(),
    module: 'impayes',
    targetRef: params.tenantId,
    recipient,
    channel: 'rcs',
    content: params.content
  })
  if (!response) return { ok: false }
  if ('error' in response) {
    return { ok: false, message: response.error.message, activity: response.data }
  }
  return { ok: true }
}

export async function recordRepaymentEmail(params: {
  url: string | undefined
  tenantId: string
  recipient: string
  subject?: string
  body: string
  action?: string
}): Promise<RepaymentMessageResult> {
  const recipient = params.recipient.trim()
  if (!params.url || !recipient) return { ok: false }
  const action = params.action?.trim()
  const subject = params.subject?.trim()
  const response = await serverApi.recordExternalCommunication({
    url: params.url,
    idempotencyKey: crypto.randomUUID(),
    direction: 'sortante',
    module: 'impayes',
    targetRef: params.tenantId,
    recipient,
    channel: 'email',
    content: {
      ...(action ? { action } : {}),
      ...(subject ? { subject } : {}),
      body: params.body.trim()
    }
  })
  return response != null ? { ok: true } : { ok: false }
}

export async function sendRepaymentNote(params: {
  tenantId: string
  comment: string
  createActivity: (body: CreateActivityBody) => Promise<unknown>
}): Promise<RepaymentMessageResult> {
  const activity = buildRepaymentMessageActivity(params.tenantId, params.comment, 'note')
  if (!activity) return { ok: false }
  const response = await params.createActivity(activity)
  return response != null ? { ok: true } : { ok: false }
}
