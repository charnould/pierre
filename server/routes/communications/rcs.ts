import { z } from 'zod'

import { ACTIVITY_CONTEXTS } from '../../../shared/activities'
import { parse_rcs_contenu, with_sms_fallback } from '../../../shared/rcs-message'
import type { AuthContext } from '../../utils/authenticate-user'
import { communication_reference, next_status_timestamp } from '../../utils/communications/parsing'
import { create_outbound } from '../../utils/communications/storage'
import { mobile_channel, normalize_telephone } from '../../utils/contacts'
import { settle_delivery } from '../../utils/delivery-status'
import { RcsSendError, send_rcs_message, send_sms_message } from '../../utils/rcs/send'
import { to_cm_number, to_cm_suggestions } from '../../utils/rcs/wrap'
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
    contexte: z.enum(ACTIVITY_CONTEXTS),
    ref: z.string().trim().min(1),
    destinataire: z.string().trim().min(1),
    contenu: z.unknown()
  })
  .strict()

export const postRcs = async (c: AuthContext) => {
  const idempotencyKey = requireIdempotencyKey(c)
  if (idempotencyKey instanceof Response) return idempotencyKey
  const data = await parseValidatedBody(c, Body)
  if (data instanceof Response) return data
  const denied = assertModuleAccess(c, data.contexte)
  if (denied) return denied

  const normalized = normalize_telephone(data.destinataire)
  if (normalized.status === 'invalid') {
    return c.json({ error: { code: 'invalid_body', message: 'Numéro mobile invalide' } }, 400)
  }
  const contenu = parse_rcs_contenu(data.contenu)
  if (!contenu) {
    return c.json({ error: { code: 'invalid_body', message: 'Contenu RCS invalide' } }, 400)
  }

  const channel = mobile_channel(normalized.value)
  const smsBody = contenu.sms_fallback ?? contenu.body
  try {
    const activity = create_outbound({
      actor: c.get('user').email,
      contexte: data.contexte,
      ref: data.ref,
      type: channel,
      destinataire: normalized.value,
      contenu: JSON.stringify(channel === 'sms' ? { body: smsBody } : with_sms_fallback(contenu)),
      idempotency_key: idempotencyKey
    })
    const early = claimOrRespondDispatch(c, activity)
    if (early) return early

    try {
      if (channel === 'sms') {
        await send_sms_message({
          phone: to_cm_number(normalized.value),
          body: smsBody,
          reference: communication_reference(activity.id)
        })
      } else {
        const suggestions = to_cm_suggestions(contenu.choices)
        await send_rcs_message({
          phone: to_cm_number(normalized.value),
          richContent: {
            conversation: [{ text: contenu.body }],
            ...(suggestions.length ? { suggestions } : {})
          },
          body: { content: smsBody },
          reference: communication_reference(activity.id)
        })
      }
    } catch (error) {
      return respondDispatchFailure(c, {
        activity,
        type: channel,
        error,
        isProviderError: (e): e is RcsSendError => e instanceof RcsSendError,
        fallbackMessage: 'Échec temporaire de l’envoi',
        logUnexpected: () => console.error('[post.rcs]', error)
      })
    }
    settle_delivery({
      activity_id: activity.id,
      type: channel,
      statut: 'sent',
      occurred_at: next_status_timestamp(activity)
    })
    return c.json({ data: activity }, 201)
  } catch (error) {
    return respondCommunicationsError(c, error)
  }
}
