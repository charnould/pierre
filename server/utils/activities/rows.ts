import { Database } from 'bun:sqlite'

import {
  type Activity,
  ACTIVITY_DETAILS_SCHEMAS,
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
import {
  assembleRepaymentCaseFile,
  emptyRepaymentCaseFile,
  type RepaymentCaseFilePublicDetails
} from '../../../shared/repayment-case-file'
import { readDatastore } from '../datastore-db'
import { send_telemetry } from '../send-telemetry'
import { name } from '../setup-store'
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

export const parse_technique = (raw: string | null | undefined): TechniquePayload => {
  if (!raw) return {}
  const parsed = JSON.parse(raw) as unknown
  return TechniquePayloadSchema.parse(parsed)
}

export const serialize_technique = (technique: TechniquePayload): string | null => {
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
  if (technique.date_heure_modification) {
    cleaned.date_heure_modification = technique.date_heure_modification
  }
  if (technique.modifie_par) cleaned.modifie_par = technique.modifie_par
  if (technique.id_conversation) cleaned.id_conversation = technique.id_conversation
  if (technique.signalement) cleaned.signalement = technique.signalement
  return Object.keys(cleaned).length > 0 ? JSON.stringify(cleaned) : null
}

const mentions_from_interactions = (interactions: TeamInteractions | undefined): Mention[] => {
  if (!interactions) return []
  const result: Mention[] = []
  for (const [actor, state] of Object.entries(interactions)) {
    if (state.role) result.push({ actor, role: state.role })
  }
  return result
}

export const parse_details = <T extends ActivityType>(
  type: T,
  raw: string | null
): ReturnType<(typeof ACTIVITY_DETAILS_SCHEMAS)[T]['parse']> => {
  const value = raw === null ? null : (JSON.parse(raw) as unknown)
  return ACTIVITY_DETAILS_SCHEMAS[type].parse(value) as ReturnType<
    (typeof ACTIVITY_DETAILS_SCHEMAS)[T]['parse']
  >
}

export const normalize_occurred_at = (raw: string): string => {
  const trimmed = raw.trim()
  if (isCivilDate(trimmed)) return `${trimmed}T00:00:00Z`
  const date = new Date(trimmed)
  if (Number.isNaN(date.getTime())) throw new ActivitiesError('Horodatage invalide')
  return date.toISOString().replace(/\.\d{3}Z$/, 'Z')
}

export const append_status_history = (
  existing: readonly StatusHistoryEntry[] | undefined,
  initialStatus: string,
  initialDate: string,
  nextStatus: string,
  nextDate: string
): StatusHistoryEntry[] => {
  const base =
    existing && existing.length > 0
      ? [...existing]
      : [{ statut: initialStatus, date_heure: initialDate }]
  return [...base, { statut: nextStatus, date_heure: nextDate }]
}

export const row_to_activity = (row: ActiviteDbRow): Activity => {
  if (!isActivityType(row.type)) throw new Error(`Unknown activity type: ${row.type}`)
  if (!isActivityModule(row.module)) throw new Error(`Unknown activity module: ${row.module}`)
  const channel = row.canal
    ? isCommunicationChannel(row.canal)
      ? row.canal
      : (() => {
          throw new Error(`Unknown channel: ${row.canal}`)
        })()
    : null
  const technique = parse_technique(row.technique)
  const base = {
    id: Number(row.id_activite),
    threadId: row.id_fil !== null ? Number(row.id_fil) : null,
    module: row.module as ActivityModule,
    targetRef: row.id_dossier,
    id_bail: row.id_bail,
    id_lot: row.id_lot,
    id_reclamation: row.id_reclamation,
    id_client: row.id_client,
    occurredAt: row.date_heure,
    updatedAt: technique.date_heure_modification ?? null,
    author: row.auteur,
    updatedBy: technique.modifie_par ?? null,
    dueOn: row.echeance_le,
    channel,
    recipient: technique.coordonnee_destinataire ?? null,
    externalId: row.reference_fournisseur,
    idempotencyKey: row.cle_idempotence,
    mentions: mentions_from_interactions(technique.interactions)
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
        details: parse_details('tache', row.details)
      }
    case 'message_sortant':
      return {
        ...base,
        type: 'message_sortant',
        status: row.statut as OutboundStatus,
        subject: row.objet,
        content: row.contenu,
        details: parse_details('message_sortant', row.details)
      }
    case 'message_entrant':
      return {
        ...base,
        type: 'message_entrant',
        status: null,
        channel: channel as CommunicationChannel,
        subject: row.objet,
        content: row.contenu ?? '',
        details: parse_details('message_entrant', row.details)
      }
    case 'changement':
      return {
        ...base,
        type: 'changement',
        status: null,
        subject: row.objet ?? '',
        content: row.contenu,
        details: parse_details('changement', row.details)
      }
    case 'dossier_impayes': {
      const details = parse_details('dossier_impayes', row.details)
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
        details: parse_details('campagne', row.details)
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
        details: parse_details('collecte', row.details)
      }
    case 'brouillon_ia':
      return {
        ...base,
        type: 'brouillon_ia',
        status: row.statut as AiDraftStatus,
        subject: row.objet ?? '',
        content: row.contenu ?? '',
        details: parse_details('brouillon_ia', row.details)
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

export const insert_activite_row = (db: Database, values: InsertActiviteValues): ActiviteDbRow => {
  if (!isValidActor(values.auteur)) {
    throw new ActivitiesError(`Invalid author: ${values.auteur}`)
  }
  const validatedDetails = ACTIVITY_DETAILS_SCHEMAS[values.type].parse(values.details ?? null)
  const detailsJson = validatedDetails === null ? null : JSON.stringify(validatedDetails)
  const techniqueJson = values.technique ? serialize_technique(values.technique) : null
  const row = db
    .query<ActiviteDbRow, Array<string | number | null>>(
      `INSERT INTO activites (
         id_fil, module, type, id_dossier,
         id_bail, id_lot, id_reclamation, id_client,
         date_heure, echeance_le, auteur, canal, statut,
         objet, contenu, details,
         cle_idempotence, reference_fournisseur, technique
       ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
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
  send_telemetry(values.type, db)
  return row
}

export const get_activite_row_with_db = (db: Database, id: number): ActiviteDbRow | null =>
  db
    .query<ActiviteDbRow, [number]>('SELECT * FROM activites WHERE id_activite = ? LIMIT 1')
    .get(id) ?? null

export const get_activity_with_db = (db: Database, id: number): Activity | null => {
  const row = get_activite_row_with_db(db, id)
  return row ? row_to_activity(row) : null
}

export const get_activity = (id: number): Activity | null => {
  const { db } = readDatastore()
  return get_activity_with_db(db, id)
}

export const get_activity_by_idempotency_key = (key: string): Activity | null => {
  const { db } = readDatastore()
  const row = db
    .query<ActiviteDbRow, [string]>('SELECT * FROM activites WHERE cle_idempotence = ? LIMIT 1')
    .get(key)
  return row ? row_to_activity(row) : null
}

// ---------------------------------------------------------------------------
// Facettes Core Data HLM & état courant des dossiers (sans table cases)
// ---------------------------------------------------------------------------

const table_columns = (db: Database, table: string): Set<string> =>
  new Set(
    (
      db.query<{ name: string }, []>(`PRAGMA table_info("${table.replaceAll('"', '""')}")`).all() ??
      []
    ).map((row) => row.name)
  )

const resolve_client_from_lot = (db: Database, id_lot: string | null): string | null => {
  if (!id_lot) return null
  const patrimoine = table_columns(db, 'patrimoine')
  const baux = table_columns(db, 'baux')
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
    .get(id_lot)
  return row?.id_client ? String(row.id_client) : null
}

const resolve_client_from_bail = (db: Database, id_bail: string | null): string | null => {
  if (!id_bail) return null
  const baux = table_columns(db, 'baux')
  if (!baux.has('id_bail') || !baux.has('id_client')) return null
  const row = db
    .query<{ id_client: string | null }, [string]>(
      'SELECT id_client FROM baux WHERE id_bail = ? LIMIT 1'
    )
    .get(id_bail)
  return row?.id_client ? String(row.id_client) : null
}

export const resolve_activity_facets = (
  db: Database,
  module: ActivityModule,
  targetRef: string
): ActivityFacets => {
  if (
    module === 'automatisations' ||
    module === 'collectes' ||
    module === 'campagnes' ||
    module === 'a_qualifier'
  ) {
    return { id_bail: null, id_lot: null, id_reclamation: null, id_client: null }
  }

  if (module === 'reclamations') {
    const columns = table_columns(db, 'reclamations')
    if (!columns.has('id_reclamation')) {
      return { id_bail: null, id_lot: null, id_reclamation: targetRef, id_client: null }
    }
    const selected = ['id_bail', 'id_lot', 'id_client_declarant'].filter((column) =>
      columns.has(column)
    )
    if (selected.length === 0) {
      return { id_bail: null, id_lot: null, id_reclamation: targetRef, id_client: null }
    }
    const row = db
      .query<Record<string, string | null>, [string]>(
        `SELECT ${selected.map((column) => `"${column}"`).join(', ')}
         FROM reclamations WHERE id_reclamation = ? LIMIT 1`
      )
      .get(targetRef)
    const id_bail = row?.['id_bail'] ? String(row['id_bail']) : null
    const id_lot = row?.['id_lot'] ? String(row['id_lot']) : null
    const directClient = row?.['id_client_declarant'] ? String(row['id_client_declarant']) : null
    return {
      id_bail,
      id_lot,
      id_reclamation: targetRef,
      id_client:
        directClient ?? resolve_client_from_bail(db, id_bail) ?? resolve_client_from_lot(db, id_lot)
    }
  }

  if (module === 'relocation') {
    const patrimoine = table_columns(db, 'patrimoine')
    if (!patrimoine.has('id_lot')) {
      return { id_bail: null, id_lot: targetRef, id_reclamation: null, id_client: null }
    }
    const row = patrimoine.has('id_bail_occupant')
      ? db
          .query<{ id_bail_occupant: string | null }, [string]>(
            'SELECT id_bail_occupant FROM patrimoine WHERE id_lot = ? LIMIT 1'
          )
          .get(targetRef)
      : null
    const id_bail = row?.id_bail_occupant ? String(row.id_bail_occupant) : null
    return {
      id_bail,
      id_lot: targetRef,
      id_reclamation: null,
      id_client: resolve_client_from_bail(db, id_bail)
    }
  }

  // impayes, bail, assurances -> targetRef is id_bail
  const columns = table_columns(db, 'baux')
  if (!columns.has('id_bail')) {
    return { id_bail: targetRef, id_lot: null, id_reclamation: null, id_client: null }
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
    id_lot: row?.['id_lot_principal'] ? String(row['id_lot_principal']) : null,
    id_reclamation: null,
    id_client: row?.['id_client'] ? String(row['id_client']) : null
  }
}

export type CaseField = 'etape' | 'referents' | 'etiquettes'

export const current_case_field_value = (
  db: Database,
  module: ActivityModule,
  targetRef: string,
  field: CaseField,
  beforeDate?: string
): string | string[] | null => {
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
  if (!row?.details) return field === 'etape' ? null : []
  const parsed = parse_details('changement', row.details)
  return parsed.apres
}

export const current_case_referents = (
  db: Database,
  module: ActivityModule,
  targetRef: string
): string[] => {
  const value = current_case_field_value(db, module, targetRef, 'referents')
  return Array.isArray(value) ? value : []
}

/** CTE SQL réutilisable reconstruisant l’état courant `(id_dossier, etape, referents, etiquettes)` depuis `idx_activites_changements`. */
export const case_states_cte = (module: ActivityModule, cteName = 'case_states'): string => `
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
      AND objet IN ('etape', 'referents', 'etiquettes')
  )
  WHERE rn = 1
  GROUP BY id_dossier
)`

// ---------------------------------------------------------------------------
// Résolution des jetons collaborateurs (@<login> & @agent)
// ---------------------------------------------------------------------------

type OrgLoginIndex = { byLogin: Map<string, string>; byEmail: Map<string, string> }
let orgLoginCache: { version: string; index: OrgLoginIndex } | null = null

export const org_login_index = (db: Database): OrgLoginIndex => {
  const load = (source: Database): OrgLoginIndex => {
    const byLogin = new Map<string, string>()
    const byEmail = new Map<string, string>()
    if (table_columns(source, 'users').has('email')) {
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

export const resolve_actor_handle = (raw: string, index: OrgLoginIndex): string | null => {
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

const extract_text_mentions = (text: string): string[] =>
  [...text.matchAll(MENTION_HANDLE_RE)]
    .map((match) => match[1])
    .filter((token): token is string => Boolean(token))

export const build_interactions = (
  db: Database,
  text: string,
  explicit: readonly string[] = [],
  assignees: readonly string[] = [],
  existing?: TeamInteractions
): TeamInteractions => {
  const index = org_login_index(db)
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

  for (const raw of [...extract_text_mentions(text), ...explicit]) {
    const actor = resolve_actor_handle(raw, index)
    if (!actor) continue
    const prev = existing?.[actor]
    next[actor] = {
      ...next[actor],
      role: 'mention',
      date_heure_lecture: prev?.role ? (prev.date_heure_lecture ?? null) : null
    }
  }

  for (const raw of assignees) {
    const actor = resolve_actor_handle(raw, index)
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
