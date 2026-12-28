import { z } from 'zod'

import { EXTERNAL_ROLES, OUTBOUND_COMMUNICATION_MODULES } from '../../../shared/activities'
import { parseRcsContent } from '../../../shared/rcs-message'
import type { AuthContext } from '../../utils/authenticate-user'
import { communicationReference, nextStatusTimestamp } from '../../utils/communications/parsing'
import { createOutbound } from '../../utils/communications/storage'
import { mobileChannel, normalizeTelephone } from '../../utils/contacts'
import { settleDelivery } from '../../utils/delivery-status'
import { RcsSendError, sendRcsMessage, sendSmsMessage } from '../../utils/rcs/send'
import { toCmNumber, toCmSuggestions } from '../../utils/rcs/wrap'
import {
  assertModuleAccess,
  claimOrRespondDispatch,
  parseValidatedBody,
  requireIdempotencyKey,
  respondCommunicationsError,
  respondDispatchFailure
} from './shared'

const RcsBodySchema = z
  .object({
    module: z.enum(OUTBOUND_COMMUNICATION_MODULES),
    targetRef: z.string().trim().min(1),
    id_bail: z.string().trim().min(1).optional(),
    recipient: z.string().trim().min(1),
    content: z.record(z.string(), z.unknown())
  })
  .strict()

export async function postRcs(c: AuthContext) {
  const idempotencyKey = requireIdempotencyKey(c)
  if (idempotencyKey instanceof Response) return idempotencyKey
  const data = await parseValidatedBody(c, RcsBodySchema)
  if (data instanceof Response) return data
  const denied = assertModuleAccess(c, data.module)
  if (denied) return denied

  const normalized = normalizeTelephone(data.recipient)
  if (normalized.status === 'invalid') {
    return c.json({ error: { code: 'invalid_body', message: 'Numéro mobile invalide' } }, 400)
  }
  const content = parseRcsContent(data.content)
  if (!content) {
    return c.json({ error: { code: 'invalid_body', message: 'Contenu RCS invalide' } }, 400)
  }
  const rawDestinataire = data.content['destinataire']
  const destinataire =
    typeof rawDestinataire === 'string' &&
    (EXTERNAL_ROLES as readonly string[]).includes(rawDestinataire)
      ? (rawDestinataire as (typeof EXTERNAL_ROLES)[number])
      : 'locataire'

  const channel = mobileChannel(normalized.value)
  const smsBody = content.sms_fallback ?? content.body
  try {
    const { activity, replayed } = createOutbound({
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
        await sendSmsMessage({
          phone: toCmNumber(normalized.value),
          body: smsBody,
          reference: communicationReference(activity.id)
        })
      } else {
        const suggestions = toCmSuggestions(content.choices)
        await sendRcsMessage({
          phone: toCmNumber(normalized.value),
          richContent: {
            conversation: [{ text: content.body }],
            ...(suggestions.length ? { suggestions } : {})
          },
          body: { content: smsBody },
          reference: communicationReference(activity.id)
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
    const settled = settleDelivery({
      activity_id: activity.id,
      type: channel,
      statut: 'sent',
      occurred_at: nextStatusTimestamp(activity)
    }).activity
    return c.json({ data: settled }, replayed ? 200 : 201)
  } catch (error) {
    return respondCommunicationsError(c, error)
  }
}
