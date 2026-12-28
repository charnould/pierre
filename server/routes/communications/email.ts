import { z } from 'zod'

import { EXTERNAL_ROLES, OUTBOUND_COMMUNICATION_MODULES } from '../../../shared/activities'
import { businessModuleForActivityModule } from '../../../shared/modules'
import type { AuthContext } from '../../utils/authenticate-user'
import { send } from '../../utils/channels/index'
import { ChannelError } from '../../utils/channels/types'
import { communicationReference, nextStatusTimestamp } from '../../utils/communications/parsing'
import { createOutbound } from '../../utils/communications/storage'
import { normalizeEmail } from '../../utils/contacts'
import { settleDelivery } from '../../utils/delivery-status'
import { moduleEmailFrom } from '../../utils/setup-store'
import {
  assertModuleAccess,
  claimOrRespondDispatch,
  parseValidatedBody,
  requireIdempotencyKey,
  respondCommunicationsError,
  respondDispatchFailure
} from './shared'

const EmailBodySchema = z
  .object({
    module: z.enum(OUTBOUND_COMMUNICATION_MODULES),
    targetRef: z.string().trim().min(1),
    id_bail: z.string().trim().min(1).optional(),
    recipient: z.string().trim().min(1),
    content: z
      .object({
        subject: z.string().trim().min(1),
        body: z.string().trim().min(1),
        action: z.string().trim().min(1).optional(),
        destinataire: z.enum(EXTERNAL_ROLES).optional()
      })
      .strict()
  })
  .strict()

export async function postEmail(c: AuthContext) {
  const idempotencyKey = requireIdempotencyKey(c)
  if (idempotencyKey instanceof Response) return idempotencyKey
  const data = await parseValidatedBody(c, EmailBodySchema)
  if (data instanceof Response) return data
  const denied = assertModuleAccess(c, data.module)
  if (denied) return denied

  const recipient = normalizeEmail(data.recipient)
  if (recipient.status === 'invalid') {
    return c.json({ error: { code: 'invalid_body', message: 'Email invalide' } }, 400)
  }
  const businessModule = businessModuleForActivityModule(data.module)
  const from =
    businessModule === 'tickets' ||
    businessModule === 'repayment' ||
    businessModule === 'relocation'
      ? moduleEmailFrom(businessModule)
      : null
  if (!from) {
    return c.json(
      {
        error: {
          code: 'not_configured',
          message: 'adresse d’expédition manquante pour ce module'
        }
      },
      503
    )
  }

  try {
    const { activity, replayed } = createOutbound({
      actor: c.get('user').email,
      module: data.module,
      targetRef: data.targetRef,
      id_bail: data.id_bail,
      channel: 'email',
      recipient: recipient.value,
      destinataire: data.content.destinataire,
      subject: data.content.subject,
      body: data.content.body,
      action: data.content.action ?? null,
      idempotencyKey
    })
    const early = claimOrRespondDispatch(c, activity, replayed)
    if (early) return early

    let messageId: string
    try {
      messageId = await send({
        channel: 'email',
        from,
        to: recipient.value,
        subject: data.content.subject,
        text: data.content.body,
        reference: communicationReference(activity.id)
      })
    } catch (error) {
      return respondDispatchFailure(c, {
        activity,
        type: 'email',
        error,
        isProviderError: (e): e is ChannelError => e instanceof ChannelError,
        fallbackMessage: 'Échec temporaire de l’envoi email',
        logUnexpected: () => console.error('[post.email]', error)
      })
    }
    const settled = settleDelivery({
      activity_id: activity.id,
      type: 'email',
      statut: 'envoye',
      occurred_at: nextStatusTimestamp(activity),
      idempotency_key: `email:${messageId}:envoye`,
      id_externe: messageId.toLowerCase()
    }).activity
    return c.json({ data: settled }, replayed ? 200 : 201)
  } catch (error) {
    return respondCommunicationsError(c, error)
  }
}
