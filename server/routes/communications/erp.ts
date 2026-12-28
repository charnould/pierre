import { z } from 'zod'

import { EXTERNAL_ROLES, OUTBOUND_COMMUNICATION_MODULES } from '../../../shared/activities'
import type { AuthContext } from '../../utils/authenticate-user'
import { createOutbound } from '../../utils/communications/storage'
import {
  assertModuleAccess,
  parseValidatedBody,
  requireIdempotencyKey,
  respondCommunicationsError
} from './shared'

const ErpBodySchema = z
  .object({
    module: z.enum(OUTBOUND_COMMUNICATION_MODULES),
    targetRef: z.string().trim().min(1),
    id_bail: z.string().trim().min(1).optional(),
    content: z
      .object({
        subject: z.string().trim().min(1).max(256).optional(),
        body: z.string().trim().min(1),
        action: z.string().trim().min(1).optional(),
        destinataire: z.enum(EXTERNAL_ROLES).optional(),
        origine: z.enum(['ia_validee', 'ia_modifiee', 'humain']).optional(),
        id_document: z.string().trim().min(1).optional()
      })
      .strict()
  })
  .strict()

export async function postErp(c: AuthContext) {
  const idempotencyKey = requireIdempotencyKey(c)
  if (idempotencyKey instanceof Response) return idempotencyKey

  const data = await parseValidatedBody(c, ErpBodySchema)
  if (data instanceof Response) return data

  const denied = assertModuleAccess(c, data.module)
  if (denied) return denied

  try {
    const { activity, replayed } = createOutbound({
      actor: c.get('user').email,
      module: data.module,
      targetRef: data.targetRef,
      id_bail: data.id_bail,
      channel: 'erp',
      status: 'a_envoyer',
      allowMissingRecipient: true,
      destinataire: data.content.destinataire,
      subject: data.content.subject ?? null,
      body: data.content.body,
      action: data.content.action ?? null,
      origine: data.content.origine,
      id_document: data.content.id_document,
      idempotencyKey
    })
    return c.json({ data: activity }, replayed ? 200 : 201)
  } catch (error) {
    return respondCommunicationsError(c, error)
  }
}
