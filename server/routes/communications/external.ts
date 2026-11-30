import { z } from 'zod'

import { ACTIVITY_CONTEXTS, SUBMITTABLE_CHANNELS } from '../../../shared/activities'
import { parse_rcs_contenu } from '../../../shared/rcs-message'
import type { AuthContext } from '../../utils/authenticate-user'
import { create_outbound } from '../../utils/communications/storage'
import {
  assertModuleAccess,
  parseValidatedBody,
  requireIdempotencyKey,
  respondCommunicationsError
} from './shared'

const journal_meta = z
  .object({
    sender: z.string().trim().min(1).optional(),
    externalApplication: z
      .object({ name: z.string().trim().min(1) })
      .strict()
      .optional()
  })
  .strict()

const rcs_journal_contenu = journal_meta
  .extend({
    body: z.unknown(),
    sms_fallback: z.unknown().optional(),
    choices: z.unknown().optional()
  })
  .strict()

const email_like_contenu = journal_meta
  .extend({
    subject: z.string().trim().min(1).optional(),
    body: z.string(),
    action: z.string().trim().min(1).optional()
  })
  .strict()
  .refine((value) => Boolean(value.subject?.trim() || value.body.trim()), {
    message: 'subject ou body requis'
  })

const Body = z
  .object({
    channel: z.enum(SUBMITTABLE_CHANNELS),
    contexte: z.enum(ACTIVITY_CONTEXTS),
    ref: z.string().trim().min(1),
    destinataire: z.string().trim().min(1).optional(),
    imported: z.literal(true).optional(),
    contenu: z.unknown()
  })
  .strict()

const zod_message = (error: z.ZodError) => error.issues.map((issue) => issue.message).join('; ')

/** Journalise une communication déjà envoyée hors Pierre, sans appeler de fournisseur. */
export const postExternal = async (c: AuthContext) => {
  const idempotencyKey = requireIdempotencyKey(c)
  if (idempotencyKey instanceof Response) return idempotencyKey
  const data = await parseValidatedBody(c, Body)
  if (data instanceof Response) return data
  const denied = assertModuleAccess(c, data.contexte)
  if (denied) return denied

  let contenu: Record<string, unknown>
  if (data.channel === 'rcs') {
    const input = rcs_journal_contenu.safeParse(data.contenu)
    const rcs = input.success ? parse_rcs_contenu(input.data) : null
    if (!input.success || !rcs) {
      return c.json({ error: { code: 'invalid_body', message: 'Contenu RCS invalide' } }, 400)
    }
    contenu = {
      ...rcs,
      ...(input.data.sender ? { sender: input.data.sender } : {}),
      ...(input.data.externalApplication ? { provider: input.data.externalApplication.name } : {})
    }
  } else {
    const email = email_like_contenu.safeParse(data.contenu)
    if (!email.success) {
      return c.json({ error: { code: 'invalid_body', message: zod_message(email.error) } }, 400)
    }
    contenu = {
      body: email.data.body.trim(),
      ...(email.data.subject ? { subject: email.data.subject } : {}),
      ...(email.data.action ? { action: email.data.action } : {}),
      ...(email.data.sender ? { sender: email.data.sender } : {}),
      ...(email.data.externalApplication ? { provider: email.data.externalApplication.name } : {})
    }
  }

  try {
    const activity = create_outbound({
      actor: c.get('user').email,
      contexte: data.contexte,
      ref: data.ref,
      type: data.channel,
      destinataire: data.destinataire,
      allow_missing_destination: true,
      imported: data.imported,
      contenu: JSON.stringify(contenu),
      idempotency_key: idempotencyKey
    })
    return c.json({ data: activity }, 201)
  } catch (error) {
    return respondCommunicationsError(c, error)
  }
}
