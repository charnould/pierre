import { z } from 'zod'

import {
  type CommunicationChannel,
  EXTERNAL_ROLES,
  OUTBOUND_COMMUNICATION_MODULES
} from '../../../shared/activities'
import type { AuthContext } from '../../utils/authenticate-user'
import { communicationReference, nextStatusTimestamp } from '../../utils/communications/parsing'
import { createOutbound } from '../../utils/communications/storage'
import { normalizeEmail } from '../../utils/contacts'
import { settleDelivery } from '../../utils/delivery-status'
import { storeDocument } from '../../utils/documents'
import { type MailevaProduct } from '../../utils/maileva/endpoints'
import { MailevaError } from '../../utils/maileva/http'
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

const PRODUCT_CHANNEL: Record<MailevaProduct, CommunicationChannel> = {
  courrier: 'courrier_simple',
  lrar: 'lettre_recommandee_avec_accuse_de_reception',
  ere: 'envoi_recommande_electronique',
  lre: 'lettre_recommandee_electronique'
}

const LineSchema = z.string().trim().max(38)
const PostalSchema = z
  .object({
    line1: LineSchema.optional(),
    line2: LineSchema.optional(),
    line3: LineSchema.optional(),
    line4: LineSchema.optional(),
    line5: LineSchema.optional(),
    line6: LineSchema.min(1),
    country: z
      .string()
      .trim()
      .regex(/^[A-Za-z]{2}$/)
  })
  .strict()
  .refine((address) => address.line1 || address.line2, {
    message: 'Adresse incomplète'
  })

const ElectronicSchema = z
  .object({
    email: z.email(),
    legalStatus: z.enum(['PROFESSIONAL', 'INDIVIDUAL']),
    firstName: z.string().trim().min(1).max(50).optional(),
    lastName: z.string().trim().min(1).max(50).optional(),
    company: z.string().trim().min(1).max(255).optional()
  })
  .strict()

const DocumentSchema = z
  .object({
    name: z.string().trim().min(1).max(255),
    mediaType: z.enum([
      'application/pdf',
      'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
    ]),
    contentBase64: z.string().trim().min(1)
  })
  .strict()

const ContentSchema = z
  .object({
    subject: z.string().trim().min(1).max(256).optional(),
    body: z.string().trim().min(1),
    action: z.string().trim().min(1).optional(),
    destinataire: z.enum(EXTERNAL_ROLES).optional()
  })
  .strict()

const ConsentSchema = z
  .object({
    reference: z.string().trim().min(1).max(255),
    grantedAt: z.iso.datetime(),
    source: z.string().trim().min(1).max(255)
  })
  .strict()

const MailevaBodySchema = z
  .object({
    module: z.enum(OUTBOUND_COMMUNICATION_MODULES),
    targetRef: z.string().trim().min(1),
    recipient: z.union([PostalSchema, ElectronicSchema]),
    document: DocumentSchema,
    consent: ConsentSchema.optional(),
    content: ContentSchema
  })
  .strict()

const MAX_DOCUMENT_BYTES = 10_000_000

export function postMaileva(product: MailevaProduct) {
  return async (c: AuthContext) => {
    const idempotencyKey = requireIdempotencyKey(c)
    if (idempotencyKey instanceof Response) return idempotencyKey
    const data = await parseValidatedBody(c, MailevaBodySchema)
    if (data instanceof Response) return data
    const postal = product === 'courrier' || product === 'lrar'
    if (postal && !('line6' in data.recipient)) {
      return c.json({ error: { code: 'invalid_body', message: 'Adresse postale requise' } }, 400)
    }
    if (!postal && !('email' in data.recipient)) {
      return c.json(
        {
          error: {
            code: 'invalid_body',
            message: 'Destinataire électronique requis'
          }
        },
        400
      )
    }
    const denied = assertModuleAccess(c, data.module)
    if (denied) return denied

    const identity = 'email' in data.recipient ? data.recipient : null
    if (identity?.legalStatus === 'INDIVIDUAL' && (!identity.firstName || !identity.lastName)) {
      return c.json(
        {
          error: {
            code: 'invalid_body',
            message: 'Le particulier exige un prénom et un nom'
          }
        },
        400
      )
    }
    if (identity?.legalStatus === 'PROFESSIONAL' && !identity.company && !identity.lastName) {
      return c.json(
        {
          error: {
            code: 'invalid_body',
            message: 'Le professionnel exige une société ou un nom'
          }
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
        {
          error: {
            code: 'not_configured',
            message: 'Maileva n’est pas configuré'
          }
        },
        503
      )
    }
    const bytes = decodeDocument(data.document)
    if (bytes instanceof Response) return bytes
    const email = identity ? normalizeEmail(identity.email) : null
    if (email?.status === 'invalid') {
      return c.json({ error: { code: 'invalid_body', message: 'Email invalide' } }, 400)
    }
    const address = 'line6' in data.recipient ? data.recipient : null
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
    const recipientText = address ? deliveryLines(address).join(', ') : (email?.value ?? '')
    const sha256 = new Bun.CryptoHasher('sha256').update(bytes).digest('hex')
    try {
      const { activity, replayed } = createOutbound({
        actor: c.get('user').email,
        module: data.module,
        targetRef: data.targetRef,
        channel: PRODUCT_CHANNEL[product],
        recipient: recipientText,
        destinataire: data.content.destinataire,
        subject: data.content.subject ?? data.document.name,
        body: data.content.body,
        action: data.content.action ?? null,
        document: { nom: data.document.name, sha256 },
        ...(data.consent
          ? {
              consent: {
                reference: data.consent.reference,
                accorde_le: data.consent.grantedAt,
                source: data.consent.source
              }
            }
          : {}),
        idempotencyKey
      })
      const early = claimOrRespondDispatch(c, activity, replayed)
      if (early) return early

      try {
        const sendingId = await dispatchMaileva({
          activityId: activity.id,
          threadId: communicationReference(activity.threadId ?? activity.id),
          product,
          name: (data.content.subject ?? data.document.name).slice(0, 256),
          message: data.content.body,
          document: {
            name: data.document.name,
            mediaType: data.document.mediaType,
            bytes
          },
          delivery
        })
        const settled = settleDelivery({
          activity_id: activity.id,
          type: product,
          statut: 'sent',
          occurred_at: nextStatusTimestamp(activity),
          idempotency_key: `maileva:${sendingId}:sent`,
          id_externe: sendingId
        }).activity
        storeDocument({
          module: data.module,
          type: product,
          id_dossier: data.targetRef,
          id_bail: activity.id_bail,
          id_lot: activity.id_lot,
          id_reclamation: activity.id_reclamation,
          id_client: activity.id_client,
          id_activite: activity.id,
          statut: 'valide',
          auteur: activity.author,
          nom_fichier: data.document.name,
          type_mime: data.document.mediaType,
          metadonnees: {
            canal: PRODUCT_CHANNEL[product],
            sending_id: sendingId
          },
          contenu: bytes
        })
        return c.json({ data: settled }, replayed ? 200 : 201)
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
  }
}

function decodeDocument(document: z.infer<typeof DocumentSchema>): Uint8Array | Response {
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

function deliveryLines(address: z.infer<typeof PostalSchema>): string[] {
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
