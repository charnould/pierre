import { z } from 'zod'

import { EXTERNAL_ROLES, OUTBOUND_COMMUNICATION_MODULES } from '../../../shared/activities'
import { parse_rcs_contenu } from '../../../shared/rcs-message'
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
    module: z.enum(OUTBOUND_COMMUNICATION_MODULES),
    targetRef: z.string().trim().min(1),
    id_bail: z.string().trim().min(1).optional(),
    recipient: z.string().trim().min(1),
    content: z.record(z.string(), z.unknown())
  })
  .strict()

export const postRcs = async (c: AuthContext) => {
  const idempotencyKey = requireIdempotencyKey(c)
  if (idempotencyKey instanceof Response) return idempotencyKey
  const data = await parseValidatedBody(c, Body)
  if (data instanceof Response) return data
  const denied = assertModuleAccess(c, data.module)
  if (denied) return denied

  const normalized = normalize_telephone(data.recipient)
  if (normalized.status === 'invalid') {
    return c.json({ error: { code: 'invalid_body', message: 'Numéro mobile invalide' } }, 400)
  }
  const content = parse_rcs_contenu(data.content)
  if (!content) {
    return c.json({ error: { code: 'invalid_body', message: 'Contenu RCS invalide' } }, 400)
  }
  const rawDestinataire = data.content['destinataire']
  const destinataire =
    typeof rawDestinataire === 'string' &&
    (EXTERNAL_ROLES as readonly string[]).includes(rawDestinataire)
      ? (rawDestinataire as (typeof EXTERNAL_ROLES)[number])
      : 'locataire'

  const channel = mobile_channel(normalized.value)
  const smsBody = content.sms_fallback ?? content.body
  try {
    const { activity, replayed } = create_outbound({
      actor: c.get('user').email,
      module: data.module,
      targetRef: data.targetRef,
      id_bail: data.id_bail,
      channel,
      recipient: normalized.value,
      destinataire,
      body: channel === 'sms' ? smsBody : content.body,
      action: content.action ?? null,
      choices: channel === 'rcs' ? content.choices : undefined,
      smsFallback: channel === 'rcs' ? smsBody : null,
      idempotencyKey
    })
    const early = claimOrRespondDispatch(c, activity, replayed)
    if (early) return early

    try {
      if (channel === 'sms') {
        await send_sms_message({
          phone: to_cm_number(normalized.value),
          body: smsBody,
          reference: communication_reference(activity.id)
        })
      } else {
        const suggestions = to_cm_suggestions(content.choices)
        await send_rcs_message({
          phone: to_cm_number(normalized.value),
          richContent: {
            conversation: [{ text: content.body }],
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
    const settled = settle_delivery({
      activity_id: activity.id,
      type: channel,
      statut: 'sent',
      occurred_at: next_status_timestamp(activity)
    }).activity
    return c.json({ data: settled }, replayed ? 200 : 201)
  } catch (error) {
    return respondCommunicationsError(c, error)
  }
}
