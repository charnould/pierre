import { Database } from 'bun:sqlite'

import {
  type Activity,
  ACTIVITY_DETAILS_SCHEMAS,
  type ActivityChangeField,
  type ActivityModule,
  type ActivityType,
  ACTOR_HANDLE_RE,
  type AiDraftStatus,
  type CampaignStatus,
  type CaseFileStatus,
  type CommunicationChannel,
  isActivityModule,
  isActivityType,
  isCivilDate,
  isCommunicationChannel,
  isValidActor,
  loginFromEmail,
  type Mention,
  MENTION_HANDLE_RE,
  type OutboundStatus,
  type StatusHistoryEntry,
  type TaskStatus,
  type TeamInteractions,
  type TechniquePayload,
  TechniquePayloadSchema
} from '../../../shared/activities'
import { DESKTOP_AGENT_ACTOR, desktopAgentMentionHandle } from '../../../shared/agent-identity'
import type { InsuranceAttestationStatus } from '../../../shared/insurance'
import { parseRelocationTargetRef } from '../../../shared/relocation'
import {
  assembleRepaymentCaseFile,
  emptyRepaymentCaseFile,
  type RepaymentCaseFilePublicDetails
} from '../../../shared/repayment-case-file'
import type { TelemetryEvent } from '../../../shared/telemetry'
import { readDatastore } from '../datastore-db'
import { tableColumns } from '../datastore-schema'
import { validateRelocationTargetRef } from '../relocation/change-policy'
import { name } from '../setup-store'
import { recordTelemetry } from '../telemetry'
import { ActivitiesError } from './schema'

export type ActiviteDbRow = {
  id_activite: number
  id_fil: number | null
  module: string
  type: string
  id_dossier: string
  id_bail: string | null
  id_lot: string | null
  id_reclamation: string | null
  id_client: string | null
  date_heure: string
  modifie_le: string
  echeance_le: string | null
  auteur: string
  canal: string | null
  statut: string | null
  objet: string | null
  contenu: string | null
  details: string | null
  cle_idempotence: string | null
  reference_fournisseur: string | null
  technique: string | null
}

export type ActivityFacets = {
  id_bail: string | null
  id_lot: string | null
  id_reclamation: string | null
  id_client: string | null
}

export function parseTechnique(raw: string | null | undefined): TechniquePayload {
  if (!raw) return {}
  const parsed = JSON.parse(raw) as unknown
  return TechniquePayloadSchema.parse(parsed)
}

export function serializeTechnique(technique: TechniquePayload): string | null {
  const cleaned: TechniquePayload = {}
  if (technique.interactions && Object.keys(technique.interactions).length > 0) {
    cleaned.interactions = technique.interactions
  }
  if (technique.suivi_envoi && Object.keys(technique.suivi_envoi).length > 0) {
    cleaned.suivi_envoi = technique.suivi_envoi
  }
  if (technique.coordonnee_destinataire) {
    cleaned.coordonnee_destinataire = technique.coordonnee_destinataire
  }
  if (technique.coordonnee_expediteur) {
    cleaned.coordonnee_expediteur = technique.coordonnee_expediteur
  }
  if (technique.document_sha256) cleaned.document_sha256 = technique.document_sha256
  if (technique.secours_sms) cleaned.secours_sms = technique.secours_sms
  if (technique.formulaire) cleaned.formulaire = technique.formulaire
  if (technique.attestation) cleaned.attestation = technique.attestation
  if (technique.modifie_par) cleaned.modifie_par = technique.modifie_par
  if (technique.id_conversation) cleaned.id_conversation = technique.id_conversation
  if (technique.invoque_par) cleaned.invoque_par = technique.invoque_par
  if (technique.id_automatisation) cleaned.id_automatisation = technique.id_automatisation
  if (technique.signalement) cleaned.signalement = technique.signalement
  return Object.keys(cleaned).length > 0 ? JSON.stringify(cleaned) : null
}

function mentionsFromInteractions(interactions: TeamInteractions | undefined): Mention[] {
  if (!interactions) return []
  const result: Mention[] = []
  for (const [actor, state] of Object.entries(interactions)) {
    if (state.role) result.push({ actor, role: state.role })
  }
  return result
}

export function parseDetails<T extends ActivityType>(
  type: T,
  raw: string | null
): ReturnType<(typeof ACTIVITY_DETAILS_SCHEMAS)[T]['parse']> {
  const value = raw === null ? null : (JSON.parse(raw) as unknown)
  return ACTIVITY_DETAILS_SCHEMAS[type].parse(value) as ReturnType<
    (typeof ACTIVITY_DETAILS_SCHEMAS)[T]['parse']
  >
}

export function normalizeOccurredAt(raw: string): string {
  const trimmed = raw.trim()
  if (isCivilDate(trimmed)) return `${trimmed}T00:00:00Z`
  const date = new Date(trimmed)
  if (Number.isNaN(date.getTime())) throw new ActivitiesError('Horodatage invalide')
  return date.toISOString().replace(/\.\d{3}Z$/, 'Z')
}

export function appendStatusHistory(
  existing: readonly StatusHistoryEntry[] | undefined,
  initialStatus: string,
  initialDate: string,
  nextStatus: string,
  nextDate: string
): StatusHistoryEntry[] {
  const base =
    existing && existing.length > 0
      ? [...existing]
      : [{ statut: initialStatus, date_heure: initialDate }]
  return [...base, { statut: nextStatus, date_heure: nextDate }]
}

export function rowToActivity(row: ActiviteDbRow, parsedTechnique?: TechniquePayload): Activity {
  if (!isActivityType(row.type)) throw new Error(`Unknown activity type: ${row.type}`)
  if (!isActivityModule(row.module)) throw new Error(`Unknown activity module: ${row.module}`)
  const channel = row.canal
    ? isCommunicationChannel(row.canal)
      ? row.canal
      : (() => {
          throw new Error(`Unknown channel: ${row.canal}`)
        })()
    : null
  const technique = parsedTechnique ?? parseTechnique(row.technique)
  const base = {
    id: row.id_activite,
    threadId: row.id_fil !== null ? row.id_fil : null,
    module: row.module,
    targetRef: row.id_dossier,
    id_bail: row.id_bail,
    id_lot: row.id_lot,
    id_reclamation: row.id_reclamation,
    id_client: row.id_client,
    occurredAt: row.date_heure,
    updatedAt: row.modifie_le !== row.date_heure || technique.modifie_par ? row.modifie_le : null,
    author: row.auteur,
    updatedBy: technique.modifie_par ?? null,
    dueOn: row.echeance_le,
    channel,
    recipient: technique.coordonnee_destinataire ?? null,
    externalId: row.reference_fournisseur,
    idempotencyKey: row.cle_idempotence,
    mentions: mentionsFromInteractions(technique.interactions)
  }

  switch (row.type) {
    case 'note':
      return {
        ...base,
        type: 'note',
        status: row.statut === 'signale' ? 'signale' : null,
        report: technique.signalement
          ? {
              by: technique.signalement.par,
              at: technique.signalement.le,
              reason: technique.signalement.motif ?? null
            }
          : null,
        subject: null,
        content: row.contenu ?? '',
        details: null
      }
    case 'tache':
      return {
        ...base,
        type: 'tache',
        status: row.statut as TaskStatus,
        dueOn: row.echeance_le ?? '',
        subject: row.objet ?? '',
        content: row.contenu,
        details: parseDetails('tache', row.details)
      }
    case 'message_sortant':
      return {
        ...base,
        type: 'message_sortant',
        status: row.statut as OutboundStatus,
        subject: row.objet,
        content: row.contenu,
        details: parseDetails('message_sortant', row.details)
      }
    case 'message_entrant':
      return {
        ...base,
        type: 'message_entrant',
        status: null,
        channel: channel as CommunicationChannel,
        subject: row.objet,
        content: row.contenu ?? '',
        details: parseDetails('message_entrant', row.details)
      }
    case 'changement':
      return {
        ...base,
        type: 'changement',
        status: null,
        subject: row.objet ?? '',
        content: row.contenu,
        details: parseDetails('changement', row.details)
      }
    case 'dossier_impayes': {
      const details = parseDetails('dossier_impayes', row.details)
      const publicDetails: RepaymentCaseFilePublicDetails = {
        bail: details.bail,
        compte_locataire: details.compte_locataire,
        diagnostic: details.diagnostic,
        echeancier: details.echeancier,
        ...(details.chronologie ? { chronologie: details.chronologie } : {})
      }
      const caseFile = technique.formulaire
        ? assembleRepaymentCaseFile(publicDetails, row.contenu, technique.formulaire)
        : emptyRepaymentCaseFile()
      return {
        ...base,
        type: 'dossier_impayes',
        status: row.statut as CaseFileStatus,
        subject: row.objet,
        content: row.contenu,
        details,
        caseFile
      }
    }
    case 'campagne':
      return {
        ...base,
        type: 'campagne',
        status: row.statut as CampaignStatus,
        subject: row.objet ?? '',
        content: null,
        details: parseDetails('campagne', row.details)
      }
    case 'automatisation':
      return {
        ...base,
        type: 'automatisation',
        status: null,
        subject: row.objet ?? '',
        content: row.contenu ?? '',
        details: null
      }
    case 'collecte':
      return {
        ...base,
        type: 'collecte',
        status: null,
        subject: row.objet ?? '',
        content: row.contenu,
        details: parseDetails('collecte', row.details)
      }
    case 'brouillon_ia':
      return {
        ...base,
        type: 'brouillon_ia',
        status: row.statut as AiDraftStatus,
        subject: row.objet ?? '',
        content: row.contenu ?? '',
        details: parseDetails('brouillon_ia', row.details)
      }
    case 'attestation_assurance':
      return {
        ...base,
        type: 'attestation_assurance',
        status: row.statut as InsuranceAttestationStatus,
        subject: row.objet,
        content: row.contenu,
        details: parseDetails('attestation_assurance', row.details),
        attestation: technique.attestation ?? null
      }
  }
}

export type InsertActiviteValues = {
  id_fil?: number | null
  module: ActivityModule
  type: ActivityType
  id_dossier: string
  facets: ActivityFacets
  date_heure: string
  modifie_le?: string
  echeance_le?: string | null
  auteur: string
  canal?: CommunicationChannel | null
  statut?: string | null
  objet?: string | null
  contenu?: string | null
  details?: unknown
  cle_idempotence?: string | null
  reference_fournisseur?: string | null
  technique?: TechniquePayload
}

const CHANNEL_TELEMETRY_EVENT: Record<CommunicationChannel, TelemetryEvent> = {
  rcs: 'canal.rcs',
  sms: 'canal.sms',
  email: 'canal.email',
  courrier_simple: 'canal.courrier',
  lettre_recommandee_avec_accuse_de_reception: 'canal.courrier',
  envoi_recommande_electronique: 'canal.courrier',
  lettre_recommandee_electronique: 'canal.courrier',
  erp: 'canal.erp'
}

function telemetryEventForActivity(values: InsertActiviteValues): TelemetryEvent | null {
  switch (values.type) {
    case 'note':
      return values.auteur === DESKTOP_AGENT_ACTOR ? null : 'activite.note'
    case 'tache':
      return values.auteur === DESKTOP_AGENT_ACTOR ? null : 'activite.tache'
    case 'campagne':
      return 'operation.campagne'
    case 'message_sortant':
    case 'message_entrant':
      return values.canal ? CHANNEL_TELEMETRY_EVENT[values.canal] : null
    default:
      return null
  }
}

export function insertActiviteRow(db: Database, values: InsertActiviteValues): ActiviteDbRow {
  if (!isValidActor(values.auteur)) {
    throw new ActivitiesError(`Invalid author: ${values.auteur}`)
  }
  const validatedDetails = ACTIVITY_DETAILS_SCHEMAS[values.type].parse(values.details ?? null)
  const detailsJson = validatedDetails === null ? null : JSON.stringify(validatedDetails)
  const techniqueJson = values.technique ? serializeTechnique(values.technique) : null
  const row = db
    .query<ActiviteDbRow, Array<string | number | null>>(
      `INSERT INTO activites (
         id_fil, module, type, id_dossier,
         id_bail, id_lot, id_reclamation, id_client,
         date_heure, modifie_le, echeance_le, auteur, canal, statut,
         objet, contenu, details,
         cle_idempotence, reference_fournisseur, technique
       ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
       RETURNING *`
    )
    .get(
      values.id_fil ?? null,
      values.module,
      values.type,
      values.id_dossier.trim(),
      values.facets.id_bail,
      values.facets.id_lot,
      values.facets.id_reclamation,
      values.facets.id_client,
      values.date_heure,
      values.modifie_le ?? values.date_heure,
      values.echeance_le ?? null,
      values.auteur,
      values.canal ?? null,
      values.statut ?? null,
      values.objet ?? null,
      values.contenu ?? null,
      detailsJson,
      values.cle_idempotence ?? null,
      values.reference_fournisseur ?? null,
      techniqueJson
    )
  if (!row) throw new Error('Failed to insert activite row')
  const telemetryEvent = telemetryEventForActivity(values)
  if (telemetryEvent) recordTelemetry(telemetryEvent, db)
  return row
}

export function getActiviteRowWithDb(db: Database, id: number): ActiviteDbRow | null {
  return (
    db
      .query<ActiviteDbRow, [number]>('SELECT * FROM activites WHERE id_activite = ? LIMIT 1')
      .get(id) ?? null
  )
}

export function getActivityWithDb(db: Database, id: number): Activity | null {
  const row = getActiviteRowWithDb(db, id)
  return row ? rowToActivity(row) : null
}

export function getActivity(id: number): Activity | null {
  const { db } = readDatastore()
  return getActivityWithDb(db, id)
}

export function getActivityByIdempotencyKey(key: string): Activity | null {
  const { db } = readDatastore()
  const row = db
    .query<ActiviteDbRow, [string]>('SELECT * FROM activites WHERE cle_idempotence = ? LIMIT 1')
    .get(key)
  return row ? rowToActivity(row) : null
}

// ---------------------------------------------------------------------------
// Facettes Core Data HLM & état courant des dossiers (sans table cases)
// ---------------------------------------------------------------------------

function resolveClientFromLot(db: Database, lotId: string | null): string | null {
  if (!lotId) return null
  const patrimoine = tableColumns(db, 'patrimoine')
  const baux = tableColumns(db, 'baux')
  if (
    !patrimoine.has('id_lot') ||
    !patrimoine.has('id_bail_occupant') ||
    !baux.has('id_bail') ||
    !baux.has('id_client')
  ) {
    return null
  }
  const row = db
    .query<{ id_client: string | null }, [string]>(
      `SELECT b.id_client
       FROM patrimoine p
       JOIN baux b ON b.id_bail = p.id_bail_occupant
       WHERE p.id_lot = ?
       LIMIT 1`
    )
    .get(lotId)
  return row?.id_client || null
}

function resolveClientFromBail(db: Database, bailId: string | null): string | null {
  if (!bailId) return null
  const baux = tableColumns(db, 'baux')
  if (!baux.has('id_bail') || !baux.has('id_client')) return null
  const row = db
    .query<{ id_client: string | null }, [string]>(
      'SELECT id_client FROM baux WHERE id_bail = ? LIMIT 1'
    )
    .get(bailId)
  return row?.id_client || null
}

export function assertTargetRefExists(
  db: Database,
  module: ActivityModule,
  targetRef: string
): void {
  const ref = targetRef.trim()
  if (module === 'impayes' || module === 'assurances' || module === 'bail') {
    if (!tableColumns(db, 'baux').has('id_bail')) {
      throw new ActivitiesError('Dossier introuvable', 'not_found')
    }
    const found = db
      .query<{ ok: number }, [string]>('SELECT 1 AS ok FROM "baux" WHERE "id_bail" = ? LIMIT 1')
      .get(ref)
    if (!found) throw new ActivitiesError('Dossier introuvable', 'not_found')
    return
  }
  if (module === 'reclamations') {
    if (!tableColumns(db, 'reclamations').has('id_reclamation')) {
      throw new ActivitiesError('Dossier introuvable', 'not_found')
    }
    const found = db
      .query<{ ok: number }, [string]>(
        'SELECT 1 AS ok FROM "reclamations" WHERE "id_reclamation" = ? LIMIT 1'
      )
      .get(ref)
    if (!found) throw new ActivitiesError('Dossier introuvable', 'not_found')
    return
  }
  if (module === 'relocation') {
    validateRelocationTargetRef(ref)
    const unitId = parseRelocationTargetRef(ref)?.id_lot ?? ref
    if (!tableColumns(db, 'patrimoine').has('id_lot')) {
      throw new ActivitiesError('Dossier introuvable', 'not_found')
    }
    const found = db
      .query<{ ok: number }, [string]>(
        'SELECT 1 AS ok FROM "patrimoine" WHERE "id_lot" = ? LIMIT 1'
      )
      .get(unitId)
    if (!found) throw new ActivitiesError('Dossier introuvable', 'not_found')
    return
  }
  throw new ActivitiesError('Dossier introuvable', 'not_found')
}

export function resolveActivityFacets(
  db: Database,
  module: ActivityModule,
  targetRef: string
): ActivityFacets {
  if (
    module === 'automatisations' ||
    module === 'collectes' ||
    module === 'campagnes' ||
    module === 'a_qualifier'
  ) {
    return {
      id_bail: null,
      id_lot: null,
      id_reclamation: null,
      id_client: null
    }
  }

  if (module === 'reclamations') {
    const columns = tableColumns(db, 'reclamations')
    if (!columns.has('id_reclamation')) {
      return {
        id_bail: null,
        id_lot: null,
        id_reclamation: targetRef,
        id_client: null
      }
    }
    const selected = ['id_bail', 'id_lot', 'id_client_declarant'].filter((column) =>
      columns.has(column)
    )
    if (selected.length === 0) {
      return {
        id_bail: null,
        id_lot: null,
        id_reclamation: targetRef,
        id_client: null
      }
    }
    const row = db
      .query<Record<string, string | null>, [string]>(
        `SELECT ${selected.map((column) => `"${column}"`).join(', ')}
         FROM reclamations WHERE id_reclamation = ? LIMIT 1`
      )
      .get(targetRef)
    const leaseId = row?.['id_bail'] || null
    const unitId = row?.['id_lot'] || null
    const directClient = row?.['id_client_declarant'] || null
    return {
      id_bail: leaseId,
      id_lot: unitId,
      id_reclamation: targetRef,
      id_client:
        directClient ?? resolveClientFromBail(db, leaseId) ?? resolveClientFromLot(db, unitId)
    }
  }

  if (module === 'relocation') {
    const parsed = parseRelocationTargetRef(targetRef)
    const unitId = parsed ? parsed.id_lot : targetRef
    return {
      id_bail: null,
      id_lot: unitId,
      id_reclamation: null,
      id_client: null
    }
  }

  // impayes, bail, assurances -> targetRef is id_bail
  const columns = tableColumns(db, 'baux')
  if (!columns.has('id_bail')) {
    return {
      id_bail: targetRef,
      id_lot: null,
      id_reclamation: null,
      id_client: null
    }
  }
  const selected = ['id_lot_principal', 'id_client'].filter((column) => columns.has(column))
  const row =
    selected.length === 0
      ? null
      : db
          .query<Record<string, string | null>, [string]>(
            `SELECT ${selected.map((column) => `"${column}"`).join(', ')}
             FROM baux WHERE id_bail = ? LIMIT 1`
          )
          .get(targetRef)
  return {
    id_bail: targetRef,
    id_lot: row?.['id_lot_principal'] || null,
    id_reclamation: null,
    id_client: row?.['id_client'] || null
  }
}

export type CaseField = ActivityChangeField

export function currentCaseFieldValue(
  db: Database,
  module: ActivityModule,
  targetRef: string,
  field: CaseField,
  beforeDate?: string
): string | string[] | null {
  const row = beforeDate
    ? db
        .query<{ details: string | null }, [string, string, string, string]>(
          `SELECT details FROM activites
           WHERE module = ? AND type = 'changement' AND objet = ? AND id_dossier = ?
             AND date_heure <= ?
           ORDER BY date_heure DESC, id_activite DESC
           LIMIT 1`
        )
        .get(module, field, targetRef, beforeDate)
    : db
        .query<{ details: string | null }, [string, string, string]>(
          `SELECT details FROM activites
           WHERE module = ? AND type = 'changement' AND objet = ? AND id_dossier = ?
           ORDER BY date_heure DESC, id_activite DESC
           LIMIT 1`
        )
        .get(module, field, targetRef)
  if (!row?.details) return field === 'referents' || field === 'etiquettes' ? [] : null
  const parsed = parseDetails('changement', row.details)
  return parsed.apres
}

export function currentCaseReferents(
  db: Database,
  module: ActivityModule,
  targetRef: string
): string[] {
  const value = currentCaseFieldValue(db, module, targetRef, 'referents')
  return Array.isArray(value) ? value : []
}

/** CTE SQL réutilisable reconstruisant l’état courant `(id_dossier, etape, referents, etiquettes)` depuis `idx_activites_changements`. */
export function caseStatesCte(
  module: ActivityModule,
  cteName = 'case_states',
  dossierPlaceholders?: string
): string {
  return `
${cteName} AS (
  SELECT
    id_dossier,
    MAX(CASE WHEN objet = 'etape' THEN json_extract(details, '$.apres') END) AS etape,
    MAX(CASE WHEN objet = 'referents' THEN json_extract(details, '$.apres') END) AS referents,
    MAX(CASE WHEN objet = 'etiquettes' THEN json_extract(details, '$.apres') END) AS etiquettes
  FROM (
    SELECT
      id_dossier,
      objet,
      details,
      ROW_NUMBER() OVER (
        PARTITION BY id_dossier, objet
        ORDER BY date_heure DESC, id_activite DESC
      ) AS rn
    FROM activites
    WHERE module = '${module}'
      AND type = 'changement'
      AND objet IN ('etape', 'referents', 'etiquettes')${dossierPlaceholders ? `\n      AND id_dossier IN (${dossierPlaceholders})` : ''}
  )
  WHERE rn = 1
  GROUP BY id_dossier
)`
}

// ---------------------------------------------------------------------------
// Résolution des jetons collaborateurs (@<login> & @agent)
// ---------------------------------------------------------------------------

type OrgLoginIndex = {
  byLogin: Map<string, string>
  byEmail: Map<string, string>
}
let orgLoginCache: { version: string; index: OrgLoginIndex } | null = null

export function orgLoginIndex(db: Database): OrgLoginIndex {
  function load(source: Database): OrgLoginIndex {
    const byLogin = new Map<string, string>()
    const byEmail = new Map<string, string>()
    if (tableColumns(source, 'users').has('email')) {
      const rows = source.query<{ email: string }, []>('SELECT email FROM users').all()
      for (const row of rows) {
        const email = row.email.trim().toLowerCase()
        if (!email) continue
        const login = loginFromEmail(email)
        const handle = `@${login}`
        byEmail.set(email, handle)
        byLogin.set(login, handle)
      }
    }
    return { byLogin, byEmail }
  }
  const filename = db.filename
  if (filename && filename !== ':memory:' && !db.inTransaction) {
    const { db: roDb, version } = readDatastore(filename)
    if (orgLoginCache && orgLoginCache.version === version) return orgLoginCache.index
    const index = load(roDb)
    orgLoginCache = { version, index }
    return index
  }
  return load(db)
}

export function resolveActorHandle(raw: string, index: OrgLoginIndex): string | null {
  const trimmed = raw.trim().toLowerCase()
  if (!trimmed) return null
  const agentHandle = desktopAgentMentionHandle(name())
  if (trimmed === DESKTOP_AGENT_ACTOR || trimmed === `@${agentHandle}` || trimmed === agentHandle) {
    return DESKTOP_AGENT_ACTOR
  }
  if (trimmed.startsWith('@')) {
    const login = trimmed.slice(1)
    if (index.byLogin.has(login)) return index.byLogin.get(login)!
    if (ACTOR_HANDLE_RE.test(trimmed)) return trimmed
    return null
  }
  if (trimmed.includes('@')) {
    return index.byEmail.get(trimmed) ?? `@${loginFromEmail(trimmed)}`
  }
  return index.byLogin.get(trimmed) ?? null
}

function extractTextMentions(text: string): string[] {
  return [...text.matchAll(MENTION_HANDLE_RE)]
    .map((match) => match[1])
    .filter((token): token is string => Boolean(token))
}

export function buildInteractions(
  db: Database,
  text: string,
  explicit: readonly string[] = [],
  assignees: readonly string[] = [],
  existing?: TeamInteractions
): TeamInteractions {
  const index = orgLoginIndex(db)
  const next: TeamInteractions = {}

  // Preserve existing reactions on all actors
  if (existing) {
    for (const [actor, state] of Object.entries(existing)) {
      if (state.reaction) {
        next[actor] = {
          reaction: state.reaction,
          date_heure_reaction: state.date_heure_reaction,
          date_heure_lecture_reaction: state.date_heure_lecture_reaction ?? null
        }
      }
    }
  }

  for (const raw of [...extractTextMentions(text), ...explicit]) {
    const actor = resolveActorHandle(raw, index)
    if (!actor) continue
    const prev = existing?.[actor]
    next[actor] = {
      ...next[actor],
      role: 'mention',
      date_heure_lecture: prev?.role ? (prev.date_heure_lecture ?? null) : null
    }
  }

  for (const raw of assignees) {
    const actor = resolveActorHandle(raw, index)
    if (!actor) continue
    const prev = existing?.[actor]
    next[actor] = {
      ...next[actor],
      role: 'assignation',
      date_heure_lecture: prev?.role === 'assignation' ? (prev.date_heure_lecture ?? null) : null
    }
  }

  return next
}
