import { z } from 'zod'

import { get_activity } from '../../utils/activities/rows'
import type { AuthContext } from '../../utils/authenticate-user'
import { communication_reference, next_status_timestamp } from '../../utils/communications/parsing'
import { create_outbound } from '../../utils/communications/storage'
import { normalize_email } from '../../utils/contacts'
import { settle_delivery } from '../../utils/delivery-status'
import { type MailevaProduct } from '../../utils/maileva/endpoints'
import { MailevaError, singleflight } from '../../utils/maileva/http'
import { dispatchMaileva, type MailevaDelivery } from '../../utils/maileva/send'
import { mailevaLines, mailevaTarget, readProviders } from '../../utils/providers'
import {
  assertModuleAccess,
  claimOrRespondDispatch,
  parseValidatedBody,
  requireIdempotencyKey,
  respondCommunicationsError,
  respondDispatchFailure
} from './shared'

const Line = z.string().trim().max(38)
const Postal = z
  .object({
    line1: Line.optional(),
    line2: Line.optional(),
    line3: Line.optional(),
    line4: Line.optional(),
    line5: Line.optional(),
    line6: Line.min(1),
    country: z
      .string()
      .trim()
      .regex(/^[A-Za-z]{2}$/)
  })
  .strict()
  .refine((address) => address.line1 || address.line2, { message: 'Adresse incomplète' })

const Electronic = z
  .object({
    email: z.email(),
    legalStatus: z.enum(['PROFESSIONAL', 'INDIVIDUAL']),
    firstName: z.string().trim().min(1).max(50).optional(),
    lastName: z.string().trim().min(1).max(50).optional(),
    company: z.string().trim().min(1).max(255).optional()
  })
  .strict()

const Document = z
  .object({
    name: z.string().trim().min(1).max(255),
    mediaType: z.enum([
      'application/pdf',
      'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
    ]),
    contentBase64: z.string().trim().min(1)
  })
  .strict()

const Content = z
  .object({
    subject: z.string().trim().min(1).max(256).optional(),
    body: z.string().trim().min(1),
    action: z.string().trim().min(1).optional()
  })
  .strict()

const Consent = z
  .object({
    reference: z.string().trim().min(1).max(255),
    grantedAt: z.iso.datetime(),
    source: z.string().trim().min(1).max(255)
  })
  .strict()

const Body = z
  .object({
    contexte: z.enum(['tickets', 'repayment']),
    ref: z.string().trim().min(1),
    destinataire: z.union([Postal, Electronic]),
    document: Document,
    consent: Consent.optional(),
    contenu: Content
  })
  .strict()

const MAX_DOCUMENT_BYTES = 10_000_000

export const postMaileva = (product: MailevaProduct) => async (c: AuthContext) => {
  const idempotencyKey = requireIdempotencyKey(c)
  if (idempotencyKey instanceof Response) return idempotencyKey
  return singleflight(`maileva-route:${idempotencyKey}`, async () => {
    const data = await parseValidatedBody(c, Body)
    if (data instanceof Response) return data
    const postal = product === 'courrier' || product === 'lrar'
    if (postal && !('line6' in data.destinataire)) {
      return c.json({ error: { code: 'invalid_body', message: 'Adresse postale requise' } }, 400)
    }
    if (!postal && !('email' in data.destinataire)) {
      return c.json(
        { error: { code: 'invalid_body', message: 'Destinataire électronique requis' } },
        400
      )
    }
    const denied = assertModuleAccess(c, data.contexte)
    if (denied) return denied

    const identity = 'email' in data.destinataire ? data.destinataire : null
    if (identity?.legalStatus === 'INDIVIDUAL' && (!identity.firstName || !identity.lastName)) {
      return c.json(
        { error: { code: 'invalid_body', message: 'Le particulier exige un prénom et un nom' } },
        400
      )
    }
    if (identity?.legalStatus === 'PROFESSIONAL' && !identity.company && !identity.lastName) {
      return c.json(
        {
          error: { code: 'invalid_body', message: 'Le professionnel exige une société ou un nom' }
        },
        400
      )
    }
    if (product === 'lre' && identity?.legalStatus === 'INDIVIDUAL' && !data.consent) {
      return c.json(
        {
          error: {
            code: 'invalid_body',
            message: 'La LRE vers un particulier exige une preuve de consentement'
          }
        },
        400
      )
    }
    const providers = readProviders()
    const sender = mailevaLines(providers.mailevaAddress)
    if (
      !mailevaTarget(providers.mailevaUsername) ||
      !providers.mailevaClientId ||
      !providers.mailevaClientSecret ||
      !providers.mailevaPassword ||
      (postal && (!(sender[0] || sender[1]) || !sender[5])) ||
      (!postal && !providers.mailevaSenderId) ||
      (product === 'lre' && !providers.mailevaTotpSecret)
    ) {
      return c.json(
        { error: { code: 'not_configured', message: 'Maileva n’est pas configuré' } },
        503
      )
    }
    const bytes = decodeDocument(data.document)
    if (bytes instanceof Response) return bytes
    const email = identity ? normalize_email(identity.email) : null
    if (email?.status === 'invalid') {
      return c.json({ error: { code: 'invalid_body', message: 'Email invalide' } }, 400)
    }
    const address = 'line6' in data.destinataire ? data.destinataire : null
    const delivery: MailevaDelivery = address
      ? {
          kind: 'postal',
          country: address.country,
          lines: [1, 2, 3, 4, 5, 6].map((index) => address[`line${index}` as 'line1']?.trim() ?? '')
        }
      : {
          kind: 'electronic',
          email: email?.value ?? '',
          legalStatus: identity?.legalStatus ?? 'PROFESSIONAL',
          firstName: identity?.firstName ?? '',
          lastName: identity?.lastName ?? '',
          company: identity?.company ?? ''
        }
    const destinataire = address ? deliveryLines(address).join(', ') : (email?.value ?? '')
    const sha256 = new Bun.CryptoHasher('sha256').update(bytes).digest('hex')
    try {
      const activity = create_outbound({
        actor: c.get('user').email,
        contexte: data.contexte,
        ref: data.ref,
        type: product,
        destinataire,
        contenu: JSON.stringify({
          version: 1,
          provider: 'Maileva',
          ...(data.contenu.action ? { action: data.contenu.action } : {}),
          subject: data.contenu.subject ?? data.document.name,
          body: data.contenu.body,
          document: { name: data.document.name, sha256 },
          ...(data.consent ? { consent: data.consent } : {})
        }),
        idempotency_key: idempotencyKey
      })
      const early = claimOrRespondDispatch(c, activity)
      if (early) return early

      try {
        const sendingId = await dispatchMaileva({
          activityId: activity.id,
          threadId: activity.threadId ?? communication_reference(activity.id),
          product,
          name: (data.contenu.subject ?? data.document.name).slice(0, 256),
          message: data.contenu.body,
          document: {
            name: data.document.name,
            mediaType: data.document.mediaType,
            bytes
          },
          delivery
        })
        settle_delivery({
          activity_id: activity.id,
          type: product,
          statut: 'sent',
          occurred_at: next_status_timestamp(activity),
          idempotency_key: `maileva:${sendingId}:sent`,
          id_externe: sendingId
        })
        return c.json({ data: get_activity(activity.id) ?? activity }, 201)
      } catch (error) {
        return respondDispatchFailure(c, {
          activity,
          type: product,
          error,
          isProviderError: (e): e is MailevaError => e instanceof MailevaError,
          fallbackMessage: 'Échec temporaire de l’envoi',
          logUnexpected: () => console.error('[post.maileva]', product),
          includeReason: true
        })
      }
    } catch (error) {
      return respondCommunicationsError(c, error)
    }
  })
}

function decodeDocument(document: z.infer<typeof Document>): Uint8Array | Response {
  let bytes: Uint8Array
  try {
    bytes = Uint8Array.fromBase64(document.contentBase64)
  } catch {
    return Response.json(
      { error: { code: 'invalid_body', message: 'Document illisible' } },
      { status: 400 }
    )
  }
  const pdf = document.mediaType === 'application/pdf'
  const signature = pdf ? bytes.slice(0, 5) : bytes.slice(0, 2)
  const expected = pdf ? '%PDF-' : 'PK'
  if (
    bytes.byteLength === 0 ||
    bytes.byteLength > MAX_DOCUMENT_BYTES ||
    new TextDecoder().decode(signature) !== expected
  ) {
    return Response.json(
      {
        error: {
          code: 'invalid_body',
          message: 'Le document doit être un PDF ou un DOCX de 10 Mo maximum'
        }
      },
      { status: 400 }
    )
  }
  return bytes
}

function deliveryLines(address: z.infer<typeof Postal>): string[] {
  return [
    address.line1,
    address.line2,
    address.line3,
    address.line4,
    address.line5,
    address.line6,
    address.country
  ].filter((line): line is string => Boolean(line))
}
