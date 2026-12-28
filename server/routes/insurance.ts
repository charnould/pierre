import { Hono } from 'hono'
import { z } from 'zod'

import { activityTimestamp, actorToken, isCivilDate } from '../../shared/activities'
import { firstListLine } from '../../shared/core-data'
import type { InsuranceCaseDetail } from '../../shared/insurance'
import { RcsChoiceSchema } from '../../shared/rcs-message'
import { insertActiviteRow, resolveActivityFacets, rowToActivity } from '../utils/activities/rows'
import { serverBaseUrl } from '../utils/auth'
import { authenticate, type AuthEnv } from '../utils/authenticate-user'
import { authorizeModule } from '../utils/authorize-role'
import { openDatastore } from '../utils/datastore-db'
import { storeDocumentWithDb } from '../utils/documents'
import { parseJsonBody } from '../utils/http-body'
import { readInsuranceDocument } from '../utils/insurance/documents'
import { getInsuranceCaseDetail, listInsuranceCases } from '../utils/insurance/query'
import { currentCivilDate } from '../utils/relocation/change-policy'
import { insuranceConfig, insuranceMessages, name, timezone } from '../utils/setup-store'

const DecisionBodySchema = z
  .object({
    decision: z.enum(['valide', 'rejete', 'rouvert']),
    assureur: z.string().trim().nullable().optional(),
    couverture_debut_le: z
      .string()
      .refine(isCivilDate, { message: 'Date de début invalide' })
      .nullable()
      .optional(),
    couverture_fin_le: z
      .string()
      .refine(isCivilDate, { message: 'Date de fin invalide' })
      .nullable()
      .optional(),
    motif: z.string().trim().nullable().optional(),
    notifyTenant: z.boolean().optional()
  })
  .strict()

const ContactBodySchema = z
  .object({
    channel: z.enum(['email', 'rcs']),
    action: z.string().trim().min(1),
    recipient: z.string().trim().min(1).optional(),
    subject: z.string().trim().optional(),
    body: z.string().trim().min(1),
    sms_fallback: z.string().trim().optional(),
    choices: z.array(RcsChoiceSchema).optional()
  })
  .strict()

function applyPlaceholders(text: string, values: Readonly<Record<string, string>>): string {
  return text.replace(/\{\{\s*(\w+)\s*\}\}/g, (full, key: string) =>
    Object.hasOwn(values, key) ? (values[key] ?? '') : full
  )
}

function formatFrenchDate(iso: string | null): string {
  if (!iso) return 'non renseignée'
  const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(iso)
  return match ? `${match[3]}/${match[2]}/${match[1]}` : iso
}

function addCivilDays(isoDate: string, days: number): string {
  const y = Number(isoDate.slice(0, 4))
  const m = Number(isoDate.slice(5, 7))
  const d = Number(isoDate.slice(8, 10))
  return new Date(Date.UTC(y, m - 1, d + days)).toISOString().slice(0, 10)
}

function resolveNotificationTemplate(
  detail: InsuranceCaseDetail,
  decision: 'valide' | 'rejete',
  motif: string | null,
  configuredAction: string | null
): {
  channel: 'email' | 'rcs'
  subject: string | null
  body: string
  action: string
  recipient: string | null
  smsFallback?: string
  choices?: z.infer<typeof RcsChoiceSchema>[]
} {
  const targetAction = configuredAction ?? (decision === 'valide' ? 'validation' : 'refus')
  const values: Record<string, string> = {
    nom_locataire: firstListLine(detail.noms_titulaires) ?? 'locataire',
    adresse: detail.adresse_voie ?? '',
    commune: detail.nom_commune ?? '',
    id_lot: detail.id_lot_principal,
    id_bail: detail.id_bail,
    date_echeance: formatFrenchDate(detail.echeance_assurance_habitation_le),
    nom_organisme: name(),
    lien_depot: `${serverBaseUrl()}/repondre/assurance/${encodeURIComponent(detail.id_bail)}`,
    motif: motif?.trim() || 'Document non conforme aux exigences d’assurance habitation.'
  }

  const template = insuranceMessages().find((item) => item.action === targetAction)
  if (template?.kind === 'email') {
    return {
      channel: 'email',
      action: targetAction,
      subject: applyPlaceholders(template.subject, values),
      body: applyPlaceholders(template.body, values),
      recipient: firstListLine(detail.emails_titulaires)
    }
  }
  if (template?.kind === 'rcs') {
    return {
      channel: 'rcs',
      action: targetAction,
      subject: null,
      body: applyPlaceholders(template.body, values),
      recipient: firstListLine(detail.telephones_titulaires),
      smsFallback: applyPlaceholders(template.sms_fallback, values),
      choices: template.choices
    }
  }

  if (decision === 'valide') {
    return {
      channel: 'email',
      action: targetAction,
      subject: `Confirmation de validation de votre attestation (${detail.id_bail})`,
      body: `Bonjour ${values['nom_locataire']}, votre attestation d’assurance habitation a bien été validée.`,
      recipient: firstListLine(detail.emails_titulaires)
    }
  }
  return {
    channel: 'email',
    action: targetAction,
    subject: `Nouvelle attestation d’assurance habitation requise (${detail.id_bail})`,
    body: `Bonjour ${values['nom_locataire']}, votre document n’a pas pu être validé : ${values['motif']}`,
    recipient: firstListLine(detail.emails_titulaires)
  }
}

export const insurance = new Hono<AuthEnv>()

insurance.get('/', authenticate, authorizeModule('insurance'), (c) => {
  try {
    return c.json({ data: listInsuranceCases() })
  } catch (error) {
    console.error('[insurance] Error listing cases:', error)
    return c.json(
      {
        error: {
          code: 'internal_error',
          message: 'Erreur lors de la lecture des assurances.'
        }
      },
      500
    )
  }
})

insurance.get('/documents/:id', authenticate, authorizeModule('insurance'), (c) => {
  const id = c.req.param('id') ?? ''
  const file = readInsuranceDocument(id)
  if (!file) {
    return c.json({ error: { code: 'not_found', message: 'Document introuvable.' } }, 404)
  }
  return new Response(file, {
    headers: {
      'content-type': 'application/pdf',
      'content-disposition': 'inline',
      'x-content-type-options': 'nosniff'
    }
  })
})

insurance.get('/:id_bail', authenticate, authorizeModule('insurance'), (c) => {
  const idBail = c.req.param('id_bail') ?? ''
  const detail = getInsuranceCaseDetail(idBail)
  if (!detail) {
    return c.json(
      {
        error: { code: 'not_found', message: 'Dossier assurance introuvable.' }
      },
      404
    )
  }
  return c.json({ data: detail })
})

insurance.post('/:id_bail/decision', authenticate, authorizeModule('insurance'), async (c) => {
  const idBail = (c.req.param('id_bail') ?? '').trim()
  const detail = getInsuranceCaseDetail(idBail)
  if (!detail) {
    return c.json(
      {
        error: {
          code: 'not_found',
          message: 'Dossier assurance introuvable.'
        }
      },
      404
    )
  }

  const parsed = await parseJsonBody(c, DecisionBodySchema)
  if (!parsed.ok) return parsed.response

  const body = parsed.data
  const user = c.get('user')
  const actor = actorToken(user.email)
  const now = activityTimestamp()
  const prevDetails = detail.attestation?.details
  const prevTechnique = detail.attestation?.technique ?? undefined

  const assureur = body.assureur !== undefined ? body.assureur : (prevDetails?.assureur ?? null)
  const couvertureDebut =
    body.couverture_debut_le !== undefined
      ? body.couverture_debut_le
      : (prevDetails?.couverture_debut_le ?? null)
  const couvertureFin =
    body.couverture_fin_le !== undefined
      ? body.couverture_fin_le
      : (prevDetails?.couverture_fin_le ?? null)
  const motif = body.motif !== undefined ? body.motif : (prevTechnique?.motif ?? null)

  const validatedPdfBytes =
    body.decision === 'valide' && prevDetails?.piece_id
      ? await readInsuranceDocument(prevDetails.piece_id)
          ?.bytes()
          .catch(() => null)
      : null

  const db = openDatastore()
  try {
    db.transaction(() => {
      const facets = resolveActivityFacets(db, 'assurances', idBail)
      const label =
        body.decision === 'valide'
          ? 'Attestation validée'
          : body.decision === 'rejete'
            ? 'Attestation rejetée'
            : 'Arbitrage rouvert'

      const decisionActivity = insertActiviteRow(db, {
        module: 'assurances',
        type: 'attestation_assurance',
        id_dossier: idBail,
        facets,
        date_heure: now,
        auteur: actor,
        statut: body.decision,
        objet: label,
        contenu: motif ?? null,
        details: {
          ...(prevDetails?.piece_id ? { piece_id: prevDetails.piece_id } : {}),
          source: 'humain',
          assureur,
          couverture_debut_le: couvertureDebut,
          couverture_fin_le: couvertureFin,
          ...(prevDetails?.confiance !== undefined ? { confiance: prevDetails.confiance } : {}),
          controles: prevDetails?.controles ?? []
        },
        technique:
          prevTechnique || motif !== null
            ? {
                attestation: {
                  ...prevTechnique,
                  motif
                }
              }
            : undefined
      })

      if (validatedPdfBytes && validatedPdfBytes.byteLength > 0 && prevDetails?.piece_id) {
        storeDocumentWithDb(db, {
          module: 'assurances',
          type: 'attestation_assurance',
          id_dossier: idBail,
          id_bail: facets.id_bail,
          id_lot: facets.id_lot,
          id_reclamation: facets.id_reclamation,
          id_client: facets.id_client,
          id_activite: decisionActivity.id_activite,
          statut: 'valide',
          auteur: actor,
          nom_fichier: `${prevDetails.piece_id}.pdf`,
          type_mime: 'application/pdf',
          metadonnees: {
            assureur,
            couverture_debut_le: couvertureDebut,
            couverture_fin_le: couvertureFin,
            piece_id: prevDetails.piece_id
          },
          contenu: validatedPdfBytes,
          date_heure: now
        })
      }

      const config = insuranceConfig()
      const decisionRule =
        body.decision === 'valide'
          ? config.decisions.on_validate
          : body.decision === 'rejete'
            ? config.decisions.on_reject
            : null

      const shouldNotify =
        decisionRule !== null &&
        (body.notifyTenant !== undefined ? body.notifyTenant : decisionRule.message_action !== null)

      let seqMs = 1000
      if (shouldNotify && (body.decision === 'valide' || body.decision === 'rejete')) {
        const notification = resolveNotificationTemplate(
          detail,
          body.decision,
          motif,
          decisionRule.message_action
        )
        insertActiviteRow(db, {
          module: 'assurances',
          type: 'message_sortant',
          id_dossier: idBail,
          facets,
          date_heure: activityTimestamp(new Date(Date.now() + seqMs)),
          auteur: actor,
          canal: notification.channel,
          statut: 'hors_envoi',
          objet: notification.subject,
          contenu: notification.body,
          details: {
            destinataire: 'locataire',
            action: notification.action,
            ...(notification.choices && notification.choices.length > 0
              ? { choix_rcs: notification.choices }
              : {})
          },
          technique: {
            ...(notification.recipient ? { coordonnee_destinataire: notification.recipient } : {}),
            ...(notification.smsFallback ? { secours_sms: notification.smsFallback } : {})
          }
        })
        seqMs += 1000
      }

      if (
        body.decision === 'rejete' &&
        config.decisions.on_reject.resume_workflow &&
        detail.en_pause
      ) {
        insertActiviteRow(db, {
          module: 'assurances',
          type: 'changement',
          id_dossier: idBail,
          facets,
          date_heure: activityTimestamp(new Date(Date.now() + seqMs)),
          auteur: actor,
          objet: 'pause',
          contenu: 'Reprise automatique des relances suite au rejet de l’attestation.',
          details: { avant: 'oui', apres: 'non' }
        })
        seqMs += 1000
      }

      if (decisionRule?.create_task) {
        const dueOn = addCivilDays(currentCivilDate(timezone()), 3)
        const assignee = detail.referents[0] ?? actor
        insertActiviteRow(db, {
          module: 'assurances',
          type: 'tache',
          id_dossier: idBail,
          facets,
          date_heure: activityTimestamp(new Date(Date.now() + seqMs)),
          echeance_le: dueOn,
          auteur: actor,
          statut: 'ouvert',
          objet: decisionRule.create_task,
          contenu: motif ?? null,
          details: {
            assignes: [assignee]
          }
        })
      }
    }).immediate()
  } finally {
    db.close()
  }

  return c.json({ data: getInsuranceCaseDetail(idBail) })
})

insurance.post('/:id_bail/contact', authenticate, authorizeModule('insurance'), async (c) => {
  const idBail = (c.req.param('id_bail') ?? '').trim()
  const detail = getInsuranceCaseDetail(idBail)
  if (!detail) {
    return c.json(
      {
        error: {
          code: 'not_found',
          message: 'Dossier assurance introuvable.'
        }
      },
      404
    )
  }

  const parsed = await parseJsonBody(c, ContactBodySchema)
  if (!parsed.ok) return parsed.response

  const body = parsed.data
  const user = c.get('user')
  const actor = actorToken(user.email)
  const recipient =
    body.recipient ??
    (body.channel === 'email'
      ? firstListLine(detail.emails_titulaires)
      : firstListLine(detail.telephones_titulaires)) ??
    undefined

  const db = openDatastore()
  let activity
  try {
    const facets = resolveActivityFacets(db, 'assurances', idBail)
    const row = insertActiviteRow(db, {
      module: 'assurances',
      type: 'message_sortant',
      id_dossier: idBail,
      facets,
      date_heure: activityTimestamp(),
      auteur: actor,
      canal: body.channel,
      statut: 'hors_envoi',
      objet: body.channel === 'email' ? (body.subject ?? null) : null,
      contenu: body.body,
      details: {
        destinataire: 'locataire',
        action: body.action,
        ...(body.choices && body.choices.length > 0 ? { choix_rcs: body.choices } : {})
      },
      technique: {
        ...(recipient ? { coordonnee_destinataire: recipient } : {}),
        ...(body.sms_fallback ? { secours_sms: body.sms_fallback } : {})
      }
    })
    activity = rowToActivity(row)
  } finally {
    db.close()
  }

  return c.json({
    data: {
      activity,
      caseDetail: getInsuranceCaseDetail(idBail)
    }
  })
})
