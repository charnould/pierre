import { z } from 'zod'

import {
  ACTIVITY_MODULES,
  activityTimestamp,
  COMMUNICATION_CHANNELS,
  EXTERNAL_ROLES,
  isCivilDate
} from '../../../shared/activities'
import { RcsChoiceSchema } from '../../../shared/rcs-message'
import type { AuthContext } from '../../utils/authenticate-user'
import { createInbound, createOutbound } from '../../utils/communications/storage'
import {
  assertModuleAccess,
  parseValidatedBody,
  requireIdempotencyKey,
  respondCommunicationsError
} from './shared'

const OccurredAtSchema = z
  .string()
  .trim()
  .refine(
    (value) =>
      isCivilDate(value) ||
      (/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?Z$/.test(value) &&
        !Number.isNaN(Date.parse(value))),
    { message: 'Horodatage invalide' }
  )

const OutboundBodySchema = z
  .object({
    direction: z.literal('sortante').default('sortante'),
    module: z.enum(ACTIVITY_MODULES),
    targetRef: z.string().trim().min(1),
    id_bail: z.string().trim().min(1).optional(),
    channel: z.enum(COMMUNICATION_CHANNELS),
    recipient: z.string().trim().min(1).optional(),
    occurredAt: OccurredAtSchema.optional(),
    content: z
      .object({
        destinataire: z.enum(EXTERNAL_ROLES).optional(),
        subject: z.string().trim().min(1).optional(),
        body: z.string(),
        action: z.string().trim().min(1).optional(),
        choices: z.array(RcsChoiceSchema).optional()
      })
      .strict()
      .refine((v) => Boolean(v.subject?.trim() || v.body.trim()), {
        message: 'subject ou body requis'
      })
  })
  .strict()

const InboundBodySchema = z
  .object({
    direction: z.literal('entrante'),
    module: z.enum(ACTIVITY_MODULES),
    targetRef: z.string().trim().min(1),
    id_bail: z.string().trim().min(1).optional(),
    channel: z.enum(COMMUNICATION_CHANNELS),
    occurredAt: OccurredAtSchema.optional(),
    content: z
      .object({
        senderRole: z.enum(EXTERNAL_ROLES).optional(),
        senderAddress: z.string().trim().min(1).optional(),
        subject: z.string().trim().min(1).optional(),
        body: z.string(),
        autoReply: z.literal(true).optional()
      })
      .strict()
      .refine((v) => Boolean(v.subject?.trim() || v.body.trim()), {
        message: 'subject ou body requis'
      })
  })
  .strict()

const ExternalBodySchema = z.union([OutboundBodySchema, InboundBodySchema])

/** Journalise une communication externe (sortante ou entrante), sans appeler de fournisseur. */
export async function postExternal(c: AuthContext) {
  const idempotencyKey = requireIdempotencyKey(c)
  if (idempotencyKey instanceof Response) return idempotencyKey
  const data = await parseValidatedBody(c, ExternalBodySchema)
  if (data instanceof Response) return data
  const denied = assertModuleAccess(c, data.module)
  if (denied) return denied

  try {
    if (data.direction === 'entrante') {
      const activity = createInbound({
        module: data.module,
        targetRef: data.targetRef,
        id_bail: data.id_bail,
        channel: data.channel,
        senderRole: data.content.senderRole ?? 'locataire',
        senderAddress: data.content.senderAddress ?? null,
        subject: data.content.subject ?? null,
        body: data.content.body.trim(),
        occurredAt: data.occurredAt ?? activityTimestamp(),
        importedBy: c.get('user').email,
        autoReply: data.content.autoReply,
        idempotencyKey
      })
      return c.json({ data: activity }, 201)
    }

    const { activity, replayed } = createOutbound({
      actor: c.get('user').email,
      module: data.module,
      targetRef: data.targetRef,
      id_bail: data.id_bail,
      channel: data.channel,
      recipient: data.recipient ?? null,
      allowMissingRecipient: true,
      status: 'importe',
      destinataire: data.content.destinataire,
      subject: data.content.subject ?? null,
      body: data.content.body.trim(),
      action: data.content.action ?? null,
      choices: data.content.choices,
      occurredAt: data.occurredAt,
      idempotencyKey
    })
    return c.json({ data: activity }, replayed ? 200 : 201)
  } catch (error) {
    return respondCommunicationsError(c, error)
  }
}
