import type { Activity } from '@pierre/shared/activities'
import { firstListLine } from '@pierre/shared/core-data'
import type { RepaymentNotificationChannel } from '@pierre/shared/notification-repayment'
import type { RcsContenu } from '@pierre/shared/rcs-message'

import { serverApi } from '@/shared/api'

export type RepaymentMessageResult =
  { ok: true } | { ok: false; message?: string; activity?: Activity }

export function repaymentFallbackDestinataire(
  tenant: Record<string, unknown>,
  channel: RepaymentNotificationChannel
): string {
  const raw =
    tenant[
      channel === 'email'
        ? 'emails_titulaires'
        : channel === 'rcs'
          ? 'telephones_titulaires'
          : 'adresse_voie'
    ]
  if (typeof raw !== 'string') return ''
  return channel === 'email' || channel === 'rcs' ? (firstListLine(raw) ?? '') : raw.trim()
}

export async function sendRepaymentRcs(p: {
  url: string | undefined
  tenantId: string
  recipient: string
  content: RcsContenu
}): Promise<RepaymentMessageResult> {
  const recipient = p.recipient.trim()
  if (!p.url || !recipient) return { ok: false }
  const res = await serverApi.sendCommunication({
    url: p.url,
    idempotencyKey: crypto.randomUUID(),
    module: 'impayes',
    targetRef: p.tenantId,
    recipient,
    channel: 'rcs',
    content: p.content
  })
  if (!res) return { ok: false }
  return 'error' in res
    ? { ok: false, message: res.error.message, activity: res.data }
    : { ok: true }
}

export async function recordRepaymentEmail(p: {
  url: string | undefined
  tenantId: string
  recipient: string
  subject?: string
  body: string
  action?: string
}): Promise<RepaymentMessageResult> {
  const recipient = p.recipient.trim()
  if (!p.url || !recipient) return { ok: false }
  const action = p.action?.trim()
  const subject = p.subject?.trim()
  const res = await serverApi.recordExternalCommunication({
    url: p.url,
    idempotencyKey: crypto.randomUUID(),
    direction: 'sortante',
    module: 'impayes',
    targetRef: p.tenantId,
    recipient,
    channel: 'email',
    content: {
      ...(action ? { action } : {}),
      ...(subject ? { subject } : {}),
      body: p.body.trim()
    }
  })
  return { ok: res != null }
}
