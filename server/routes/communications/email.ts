import { z } from 'zod'

import { get_activity } from '../../utils/activities/rows'
import type { AuthContext } from '../../utils/authenticate-user'
import { communication_reference, next_status_timestamp } from '../../utils/communications/parsing'
import { create_outbound } from '../../utils/communications/storage'
import { normalize_email } from '../../utils/contacts'
import { settle_delivery } from '../../utils/delivery-status'
import { EmailSendError, send_transactional_email } from '../../utils/email/send'
import { moduleEmailFrom } from '../../utils/setup-store'
import {
  assertModuleAccess,
  claimOrRespondDispatch,
  parseValidatedBody,
  requireIdempotencyKey,
  respondCommunicationsError,
  respondDispatchFailure
} from './shared'

const Body = z
  .object({
    contexte: z.enum(['tickets', 'repayment']),
    ref: z.string().trim().min(1),
    destinataire: z.string().trim().min(1),
    contenu: z
      .object({
        subject: z.string().trim().min(1),
        body: z.string().trim().min(1),
        action: z.string().trim().min(1).optional()
      })
      .strict()
  })
  .strict()

export const postEmail = async (c: AuthContext) => {
  const idempotencyKey = requireIdempotencyKey(c)
  if (idempotencyKey instanceof Response) return idempotencyKey
  const data = await parseValidatedBody(c, Body)
  if (data instanceof Response) return data
  const denied = assertModuleAccess(c, data.contexte)
  if (denied) return denied

  const destinataire = normalize_email(data.destinataire)
  if (destinataire.status === 'invalid') {
    return c.json({ error: { code: 'invalid_body', message: 'Email invalide' } }, 400)
  }
  const from = moduleEmailFrom(data.contexte)
  if (!from) {
    return c.json(
      {
        error: { code: 'not_configured', message: 'adresse d’expédition manquante pour ce module' }
      },
      503
    )
  }

  try {
    const activity = create_outbound({
      actor: c.get('user').email,
      contexte: data.contexte,
      ref: data.ref,
      type: 'email',
      destinataire: destinataire.value,
      contenu: JSON.stringify({
        version: 1,
        ...(data.contenu.action ? { action: data.contenu.action } : {}),
        subject: data.contenu.subject,
        body: data.contenu.body
      }),
      idempotency_key: idempotencyKey
    })
    const early = claimOrRespondDispatch(c, activity)
    if (early) return early

    let messageId: string
    try {
      messageId = await send_transactional_email({
        from,
        to: destinataire.value,
        subject: data.contenu.subject,
        text: data.contenu.body,
        reference: communication_reference(activity.id)
      })
    } catch (error) {
      return respondDispatchFailure(c, {
        activity,
        type: 'email',
        error,
        isProviderError: (e): e is EmailSendError => e instanceof EmailSendError,
        fallbackMessage: 'Échec temporaire de l’envoi email',
        logUnexpected: () => console.error('[post.email]', error)
      })
    }
    settle_delivery({
      activity_id: activity.id,
      type: 'email',
      statut: 'sent',
      occurred_at: next_status_timestamp(activity),
      idempotency_key: `cm:email:${messageId}:sent`,
      id_externe: messageId.toLowerCase()
    })
    return c.json({ data: get_activity(activity.id) ?? activity }, 201)
  } catch (error) {
    return respondCommunicationsError(c, error)
  }
}
