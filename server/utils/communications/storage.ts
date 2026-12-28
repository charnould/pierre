import { Database } from 'bun:sqlite'

import {
  type ActivityModule,
  activityTimestamp,
  actorToken,
  type CommunicationChannel,
  type ExternalRole,
  type InboundMessageActivity,
  type OutboundMessageActivity,
  type OutboundStatus,
  type TechniquePayload
} from '../../../shared/activities'
import type { RcsChoice } from '../../../shared/rcs-message'
import { parseRelocationTargetRef } from '../../../shared/relocation'
import {
  type ActiviteDbRow,
  type ActivityFacets,
  buildInteractions,
  currentCaseReferents,
  getActiviteRowWithDb,
  getActivityWithDb,
  insertActiviteRow,
  normalizeOccurredAt,
  parseTechnique,
  resolveActivityFacets,
  rowToActivity,
  serializeTechnique
} from '../activities/rows'
import { normalizeEmail, normalizeTelephone } from '../contacts'
import { openDatastore } from '../datastore-db'

export class CommunicationsError extends Error {
  readonly code: 'not_found' | 'forbidden' | 'invalid_body' | 'conflict' | 'invalid_status'

  constructor(
    message: string,
    code:
      'not_found' | 'forbidden' | 'invalid_body' | 'conflict' | 'invalid_status' = 'invalid_body'
  ) {
    super(message)
    this.code = code
    this.name = 'CommunicationsError'
  }
}

function tableHasColumn(db: Database, table: string, column: string): boolean {
  return db
    .query<{ name: string }, []>(`PRAGMA table_info("${table.replaceAll('"', '""')}")`)
    .all()
    .some((item) => item.name === column)
}

function toActor(actor: string): string {
  return actor.startsWith('@') || ['erp', 'campagne', 'automatisation', 'systeme'].includes(actor)
    ? actor
    : actorToken(actor)
}

function resolveCommunicationFacets(
  db: Database,
  module: ActivityModule,
  targetRef: string,
  explicitLeaseId?: string | null
): ActivityFacets {
  if (module === 'relocation' && !parseRelocationTargetRef(targetRef)) {
    throw new CommunicationsError(
      'targetRef relocation invalide : format attendu "<id_lot>::<id_bail|initial>"'
    )
  }
  const facets = resolveActivityFacets(db, module, targetRef)
  const leaseId = explicitLeaseId?.trim()
  if (!leaseId || !facets.id_lot) return facets
  if (!tableHasColumn(db, 'baux', 'id_bail') || !tableHasColumn(db, 'baux', 'id_lot_principal')) {
    throw new CommunicationsError('Bail introuvable pour ce lot')
  }
  const hasClient = tableHasColumn(db, 'baux', 'id_client')
  const row = db
    .query<{ id_bail: string; id_client?: string | null }, [string, string]>(
      `SELECT "id_bail"${hasClient ? ', "id_client"' : ''}
       FROM "baux"
       WHERE "id_bail" = ? AND "id_lot_principal" = ?
       LIMIT 1`
    )
    .get(leaseId, facets.id_lot)
  if (!row) {
    throw new CommunicationsError('Le bail spécifié n’est pas rattaché à ce lot')
  }
  return {
    ...facets,
    id_bail: row.id_bail,
    id_client: row.id_client || facets.id_client
  }
}

export type CreateOutboundInput = {
  actor: string
  module: ActivityModule
  targetRef: string
  id_bail?: string | null
  channel: CommunicationChannel | null
  recipient?: string | null
  allowMissingRecipient?: boolean
  destinataire?: ExternalRole
  status?: Extract<OutboundStatus, 'a_envoyer' | 'soumis' | 'importe' | 'hors_envoi' | 'impossible'>
  subject?: string | null
  body?: string | null
  action?: string | null
  origine?: 'ia_validee' | 'ia_modifiee' | 'humain'
  id_document?: string | null
  choices?: RcsChoice[]
  smsFallback?: string | null
  document?: { nom: string; sha256: string }
  consent?: { reference: string; accorde_le: string; source: string }
  basculeDepuis?: 'rcs'
  motifEchec?: string | null
  canauxTentes?: CommunicationChannel[]
  threadId?: number | null
  occurredAt?: string
  recipients?: string[]
  notifyCurrentManagers?: boolean
  requireBulkRun?: { bulkOperationId: string; executionId: string }
  idempotencyKey: string
}

export function createOutboundWithDb(
  db: Database,
  input: CreateOutboundInput
): { activity: OutboundMessageActivity; replayed: boolean } {
  const status: OutboundStatus = input.status ?? 'soumis'
  const rawRecipient = input.recipient ?? ''
  const destination =
    status === 'importe' || status === 'hors_envoi' || status === 'impossible' || !input.channel
      ? { value: rawRecipient.trim(), status: 'ok' as const }
      : input.channel === 'rcs' || input.channel === 'sms'
        ? normalizeTelephone(rawRecipient)
        : input.channel === 'email' ||
            input.channel === 'lettre_recommandee_electronique' ||
            input.channel === 'envoi_recommande_electronique'
          ? normalizeEmail(rawRecipient)
          : { value: rawRecipient.trim(), status: 'ok' as const }

  if (
    (!destination.value && !input.allowMissingRecipient && status !== 'impossible') ||
    (destination.value && destination.status === 'invalid')
  ) {
    throw new CommunicationsError('Destinataire invalide')
  }
  const destinationValue = destination.value || null

  if (input.requireBulkRun) {
    const activeRun = db
      .query<{ n: number }, [string, string]>(
        `SELECT COUNT(*) AS n
         FROM activites run
         JOIN bulk_operations operation ON operation.id = run.id_dossier
         WHERE run.type = 'campagne'
           AND run.id_dossier = ? AND run.reference_fournisseur = ?`
      )
      .get(input.requireBulkRun.bulkOperationId, input.requireBulkRun.executionId)?.n
    if (!activeRun) {
      throw new CommunicationsError('Exécution bulk supprimée', 'not_found')
    }
  }

  const targetRef = input.targetRef.trim()
  const author = toActor(input.actor)
  const subject = input.subject?.trim() || input.action?.trim() || null
  const content = input.body?.trim() ? input.body : null
  const destinataire: ExternalRole = input.destinataire ?? 'locataire'

  const existing = db
    .query<ActiviteDbRow, [string]>('SELECT * FROM activites WHERE cle_idempotence = ? LIMIT 1')
    .get(input.idempotencyKey)
  if (existing) {
    const existingTech = parseTechnique(existing.technique)
    if (
      existing.type !== 'message_sortant' ||
      existing.module !== input.module ||
      existing.id_dossier !== targetRef ||
      existing.auteur !== author ||
      existing.canal !== (input.channel ?? null) ||
      (existingTech.coordonnee_destinataire ?? null) !== destinationValue ||
      (existing.objet ?? null) !== subject ||
      (existing.contenu ?? null) !== content
    ) {
      throw new CommunicationsError(
        'Idempotency-Key déjà utilisée pour une autre communication',
        'conflict'
      )
    }
    return {
      activity: rowToActivity(existing) as OutboundMessageActivity,
      replayed: true
    }
  }

  const facets = resolveCommunicationFacets(db, input.module, targetRef, input.id_bail)
  const now = activityTimestamp()
  const occurredAt = input.occurredAt ? normalizeOccurredAt(input.occurredAt) : now
  if (occurredAt > now) {
    throw new CommunicationsError('La date d’une communication ne peut pas être dans le futur')
  }

  if (
    input.channel === 'rcs' &&
    input.module === 'impayes' &&
    status === 'soumis' &&
    facets.id_bail &&
    tableHasColumn(db, 'baux', 'telephones_titulaires')
  ) {
    const participant = db
      .query<{ telephones_titulaires: string | null }, [string]>(
        'SELECT telephones_titulaires FROM baux WHERE id_bail = ? LIMIT 1'
      )
      .get(facets.id_bail)
    const phones = (participant?.telephones_titulaires ?? '')
      .split('\n')
      .map((entry) => normalizeTelephone(entry))
      .filter((entry) => entry.status !== 'invalid')
      .map((entry) => entry.value)
    if (phones.length > 0 && (!destinationValue || !phones.includes(destinationValue))) {
      throw new CommunicationsError(
        'Le numéro ne correspond pas au participant du dossier',
        'forbidden'
      )
    }
  }

  const managers = input.notifyCurrentManagers
    ? currentCaseReferents(db, input.module, targetRef)
    : []
  const interactions = buildInteractions(db, '', [...(input.recipients ?? []), ...managers])

  let rootThreadId: number | null = null
  if (input.threadId != null) {
    const parent = getActiviteRowWithDb(db, input.threadId)
    rootThreadId = parent ? (parent.id_fil ?? parent.id_activite) : input.threadId
  }

  const details: Record<string, unknown> = {
    destinataire,
    ...(input.action?.trim() ? { action: input.action.trim() } : {}),
    ...(input.origine ? { origine: input.origine } : {}),
    ...(input.id_document?.trim() ? { id_document: input.id_document.trim() } : {}),
    ...(input.motifEchec?.trim() ? { motif_echec: input.motifEchec.trim() } : {}),
    ...(input.canauxTentes?.length ? { canaux_tentes: input.canauxTentes } : {}),
    ...(input.choices?.length ? { choix_rcs: input.choices } : {}),
    ...(input.document ? { document: { nom: input.document.nom } } : {}),
    ...(input.consent ? { consentement: input.consent } : {}),
    ...(input.basculeDepuis ? { bascule_depuis: input.basculeDepuis } : {})
  }

  const technique: TechniquePayload = {
    ...(Object.keys(interactions).length > 0 ? { interactions } : {}),
    ...(destinationValue ? { coordonnee_destinataire: destinationValue } : {}),
    ...(input.document?.sha256 ? { document_sha256: input.document.sha256 } : {}),
    ...(input.smsFallback?.trim() ? { secours_sms: input.smsFallback.trim() } : {})
  }

  const row = insertActiviteRow(db, {
    id_fil: rootThreadId,
    module: input.module,
    type: 'message_sortant',
    id_dossier: targetRef,
    facets,
    date_heure: occurredAt,
    auteur: author,
    canal: input.channel ?? null,
    statut: status,
    objet: subject,
    contenu: content,
    details,
    cle_idempotence: input.idempotencyKey,
    technique
  })

  return {
    activity: rowToActivity(row) as OutboundMessageActivity,
    replayed: false
  }
}

export function createOutbound(input: CreateOutboundInput): {
  activity: OutboundMessageActivity
  replayed: boolean
} {
  const db = openDatastore()
  try {
    db.run('BEGIN IMMEDIATE')
    const result = createOutboundWithDb(db, input)
    db.run('COMMIT')
    return result
  } catch (error) {
    db.run('ROLLBACK')
    throw error
  } finally {
    db.close()
  }
}

export type DispatchClaim = 'claimed' | 'pending' | 'not_queued'

export const DISPATCH_RETRY_AFTER_SECONDS = 30
const DISPATCH_LEASE_MS = DISPATCH_RETRY_AFTER_SECONDS * 1000

export function completeOutboundDispatchWithDb(db: Database, activityId: number): void {
  const row = getActiviteRowWithDb(db, activityId)
  if (!row?.technique) return
  const technique = parseTechnique(row.technique)
  if (!technique.suivi_envoi) return
  const { claimed_at: _cleared, ...restTracking } = technique.suivi_envoi
  const nextTechnique: TechniquePayload = {
    ...technique,
    suivi_envoi: restTracking.step
      ? { ...restTracking, updated_at: activityTimestamp() }
      : undefined
  }
  db.run('UPDATE activites SET technique = ? WHERE id_activite = ?', [
    serializeTechnique(nextTechnique),
    activityId
  ])
}

export function releaseOutboundDispatch(activityId: number): void {
  const db = openDatastore()
  try {
    db.run('BEGIN IMMEDIATE')
    completeOutboundDispatchWithDb(db, activityId)
    db.run('COMMIT')
  } catch (error) {
    db.run('ROLLBACK')
    throw error
  } finally {
    db.close()
  }
}

export function claimOutboundDispatch(activityId: number): DispatchClaim {
  const db = openDatastore()
  try {
    db.run('BEGIN IMMEDIATE')
    const row = getActiviteRowWithDb(db, activityId)
    if (!row || row.type !== 'message_sortant' || row.statut !== 'soumis') {
      if (row) completeOutboundDispatchWithDb(db, activityId)
      db.run('COMMIT')
      return 'not_queued'
    }
    const technique = parseTechnique(row.technique)
    const now = new Date()
    const nowIso = activityTimestamp(now)
    const expiredIso = activityTimestamp(new Date(now.getTime() - DISPATCH_LEASE_MS))
    const claimedAt = technique.suivi_envoi?.claimed_at
    if (claimedAt && claimedAt > expiredIso) {
      db.run('COMMIT')
      return 'pending'
    }
    const nextTechnique: TechniquePayload = {
      ...technique,
      suivi_envoi: {
        ...technique.suivi_envoi,
        claimed_at: nowIso,
        updated_at: nowIso
      }
    }
    db.run('UPDATE activites SET technique = ? WHERE id_activite = ?', [
      serializeTechnique(nextTechnique),
      activityId
    ])
    db.run('COMMIT')
    return 'claimed'
  } catch (error) {
    db.run('ROLLBACK')
    throw error
  } finally {
    db.close()
  }
}

export type CreateInboundInput = {
  module: ActivityModule
  targetRef: string
  id_bail?: string | null
  channel: CommunicationChannel
  senderRole?: ExternalRole
  senderAddress?: string | null
  subject?: string | null
  body: string
  occurredAt: string
  threadId?: number | null
  importedBy?: string | null
  autoReply?: true
  idempotencyKey?: string | null
  externalId?: string | null
}

export function createInbound(input: CreateInboundInput): InboundMessageActivity {
  const occurredAt = normalizeOccurredAt(input.occurredAt)
  const db = openDatastore()
  try {
    db.run('BEGIN IMMEDIATE')
    if (input.idempotencyKey) {
      const existing = db
        .query<{ id_activite: number }, [string]>(
          'SELECT id_activite FROM activites WHERE cle_idempotence = ? LIMIT 1'
        )
        .get(input.idempotencyKey)
      if (existing) {
        const activity = getActivityWithDb(db, existing.id_activite) as InboundMessageActivity
        db.run('COMMIT')
        return activity
      }
    }

    const targetRef = input.targetRef.trim()
    const facets = resolveCommunicationFacets(db, input.module, targetRef, input.id_bail)
    const referents = currentCaseReferents(db, input.module, targetRef)
    const interactions = buildInteractions(db, '', referents)

    let rootThreadId: number | null = null
    if (input.threadId != null) {
      const parent = getActiviteRowWithDb(db, input.threadId)
      rootThreadId = parent ? (parent.id_fil ?? parent.id_activite) : input.threadId
    }

    const importedByHandle = input.importedBy ? toActor(input.importedBy) : undefined
    const detailsObj: Record<string, unknown> = {
      ...(importedByHandle ? { importe_par: importedByHandle } : {}),
      ...(input.autoReply ? { est_reponse_automatique: true } : {})
    }
    const details = Object.keys(detailsObj).length > 0 ? detailsObj : null

    const technique: TechniquePayload = {
      ...(Object.keys(interactions).length > 0 ? { interactions } : {}),
      ...(input.senderAddress?.trim() ? { coordonnee_expediteur: input.senderAddress.trim() } : {})
    }

    const row = insertActiviteRow(db, {
      id_fil: rootThreadId,
      module: input.module,
      type: 'message_entrant',
      id_dossier: targetRef,
      facets,
      date_heure: occurredAt,
      auteur: input.senderRole ?? (facets.id_bail ? 'locataire' : 'tiers'),
      canal: input.channel,
      objet: input.subject?.trim() || null,
      contenu: input.body,
      details,
      cle_idempotence: input.idempotencyKey ?? null,
      reference_fournisseur: input.externalId ?? null,
      technique
    })
    db.run('COMMIT')
    return rowToActivity(row) as InboundMessageActivity
  } catch (error) {
    db.run('ROLLBACK')
    throw error
  } finally {
    db.close()
  }
}

export function createUnmatchedInbound(
  input: Omit<CreateInboundInput, 'module' | 'targetRef' | 'threadId'>
): InboundMessageActivity {
  return createInbound({
    ...input,
    module: 'a_qualifier',
    targetRef: Bun.randomUUIDv7(),
    senderRole: input.senderRole ?? 'tiers'
  })
}
