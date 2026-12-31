import { z } from 'zod'

import { DESKTOP_AGENT_ACTOR } from './agent-identity'
import type { InsuranceAttestationStatus, InsuranceAttestationTechnique } from './insurance'
import { RcsChoiceSchema, type RcsContenu } from './rcs-message'
import { RELOCATION_DATE_COLUMNS } from './relocation'
import {
  type RepaymentCaseFile,
  RepaymentCaseFileFormPiiSchema,
  RepaymentCaseFilePublicDetailsSchema
} from './repayment-case-file'

// ---------------------------------------------------------------------------
// 1. Vocabulaire canonique (français snake_case sans accent)
// ---------------------------------------------------------------------------

export const ACTIVITY_MODULES = [
  'impayes',
  'reclamations',
  'bail',
  'relocation',
  'assurances',
  'campagnes',
  'automatisations',
  'collectes',
  'a_qualifier'
] as const
export type ActivityModule = (typeof ACTIVITY_MODULES)[number]

export const OUTBOUND_COMMUNICATION_MODULES = [
  'impayes',
  'reclamations',
  'relocation',
  'assurances'
] as const satisfies readonly ActivityModule[]
type OutboundCommunicationModule = (typeof OUTBOUND_COMMUNICATION_MODULES)[number]

export const COMMUNICATION_CHANNELS = [
  'rcs',
  'sms',
  'email',
  'courrier_simple',
  'lettre_recommandee_avec_accuse_de_reception',
  'envoi_recommande_electronique',
  'lettre_recommandee_electronique',
  'erp'
] as const
export type CommunicationChannel = (typeof COMMUNICATION_CHANNELS)[number]

const COMMUNICATION_CHANNEL_LABELS: Record<CommunicationChannel, string> = {
  rcs: 'RCS',
  sms: 'SMS',
  email: 'Courriel',
  courrier_simple: 'courrier postal simple',
  lettre_recommandee_avec_accuse_de_reception: 'lettre recommandée avec accusé de réception (LRAR)',
  envoi_recommande_electronique: 'envoi recommandé électronique (ERE)',
  lettre_recommandee_electronique: 'lettre recommandée électronique (LRE)',
  erp: 'ERP'
}

export function communicationChannelLabel(channel: CommunicationChannel): string {
  return COMMUNICATION_CHANNEL_LABELS[channel]
}

export const ACTIVITY_TYPES = [
  'note',
  'tache',
  'message_sortant',
  'message_entrant',
  'changement',
  'dossier_impayes',
  'campagne',
  'automatisation',
  'collecte',
  'brouillon_ia',
  'attestation_assurance'
] as const
export type ActivityType = (typeof ACTIVITY_TYPES)[number]

export const TASK_STATUSES = ['ouvert', 'termine', 'ignore'] as const
export type TaskStatus = (typeof TASK_STATUSES)[number]

export type OutboundStatus =
  | 'a_envoyer'
  | 'soumis'
  | 'envoye'
  | 'distribue'
  | 'lu'
  | 'echoue'
  | 'impossible'
  | 'importe'
  | 'hors_envoi'

export const TERMINAL_OUTBOUND_STATUSES: ReadonlySet<OutboundStatus> = new Set([
  'lu',
  'echoue',
  'impossible',
  'importe',
  'hors_envoi'
])

export type CaseFileStatus = 'brouillon' | 'finalise' | 'cloture'

export type AiDraftStatus = 'brouillon' | 'finalise'

export type CampaignStatus = 'en_cours' | 'reussi' | 'partiel' | 'echoue'

export const EXTERNAL_ROLES = [
  'locataire',
  'candidat',
  'caf',
  'travailleur_social',
  'garant',
  'prestataire',
  'assureur',
  'commissaire_de_justice',
  'tiers'
] as const
export type ExternalRole = (typeof EXTERNAL_ROLES)[number]

const SYSTEM_ACTORS = ['erp', 'campagne', 'automatisation', 'systeme'] as const

// ---------------------------------------------------------------------------
// 2. Identités sans préfixe & dates
// ---------------------------------------------------------------------------

const ACTOR_LOGIN_RE = /^[a-z0-9._-]+$/
export const ACTOR_HANDLE_RE = /^@[a-z0-9._-]+$/
export const MENTION_HANDLE_RE = /@([a-z0-9._-]+)/gi

const UTC_TIMESTAMP_RE = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z$/

export function isCivilDate(value: unknown): value is string {
  if (typeof value !== 'string') return false
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value)
  if (!match) return false
  const year = Number(match[1])
  const month = Number(match[2])
  const day = Number(match[3])
  const utc = new Date(Date.UTC(year, month - 1, day))
  return (
    utc.getUTCFullYear() === year && utc.getUTCMonth() === month - 1 && utc.getUTCDate() === day
  )
}

export function activityTimestamp(date: Date = new Date()): string {
  return date.toISOString().replace(/\.\d{3}Z$/, 'Z')
}

export function loginFromEmail(email: string): string {
  const trimmed = email.trim().toLowerCase().replace(/^@/, '')
  const at = trimmed.indexOf('@')
  return at === -1 ? trimmed : trimmed.slice(0, at)
}

export function isValidUserLogin(login: string): boolean {
  return ACTOR_LOGIN_RE.test(login) && login !== 'agent'
}

export function actorToken(email: string): string {
  const login = loginFromEmail(email)
  if (!ACTOR_LOGIN_RE.test(login)) {
    throw new Error(`Invalid login derived from email: ${email}`)
  }
  return `@${login}`
}

export function isHumanActor(token: string): boolean {
  return ACTOR_HANDLE_RE.test(token) && token !== DESKTOP_AGENT_ACTOR
}

export function isValidActor(token: string): boolean {
  return (
    ACTOR_HANDLE_RE.test(token) ||
    (EXTERNAL_ROLES as readonly string[]).includes(token) ||
    (SYSTEM_ACTORS as readonly string[]).includes(token)
  )
}

export function isActivityType(value: string): value is ActivityType {
  return (ACTIVITY_TYPES as readonly string[]).includes(value)
}

export function isActivityModule(value: string): value is ActivityModule {
  return (ACTIVITY_MODULES as readonly string[]).includes(value)
}

export function isCommunicationChannel(value: string): value is CommunicationChannel {
  return (COMMUNICATION_CHANNELS as readonly string[]).includes(value)
}

export function isMessageType(type: string): boolean {
  return type === 'message_sortant' || type === 'message_entrant'
}

// ---------------------------------------------------------------------------
// 3. Schémas Zod `.strict()` des 10 types & enveloppe interne `technique`
// ---------------------------------------------------------------------------

const nonEmptyText = z.string().trim().min(1)
const utcTimestamp = z.string().regex(UTC_TIMESTAMP_RE, 'Horodatage UTC invalide')
const actorHandle = z.string().regex(ACTOR_HANDLE_RE, 'Jeton acteur interne invalide')

const StatusHistoryEntrySchema = z
  .object({
    statut: nonEmptyText,
    date_heure: utcTimestamp
  })
  .strict()
export type StatusHistoryEntry = z.infer<typeof StatusHistoryEntrySchema>

const NoteDetailsSchema = z.null()

const TaskDetailsSchema = z
  .object({
    assignes: z.array(actorHandle),
    resultat: nonEmptyText.optional(),
    motif: nonEmptyText.optional(),
    historique_statuts: z.array(StatusHistoryEntrySchema).min(1).optional()
  })
  .strict()

const OutboundMessageDetailsSchema = z
  .object({
    destinataire: z.enum(EXTERNAL_ROLES),
    action: nonEmptyText.optional(),
    origine: z.enum(['ia_validee', 'ia_modifiee', 'humain']).optional(),
    id_document: nonEmptyText.optional(),
    motif_echec: nonEmptyText.optional(),
    canaux_tentes: z.array(z.enum(COMMUNICATION_CHANNELS)).min(1).optional(),
    choix_rcs: z.array(RcsChoiceSchema).min(1).optional(),
    document: z.object({ nom: nonEmptyText }).strict().optional(),
    consentement: z
      .object({
        reference: nonEmptyText,
        accorde_le: nonEmptyText,
        source: nonEmptyText
      })
      .strict()
      .optional(),
    bascule_depuis: z.literal('rcs').optional(),
    historique_statuts: z.array(StatusHistoryEntrySchema).min(1).optional()
  })
  .strict()

const InboundMessageDetailsSchema = z
  .object({
    importe_par: actorHandle.optional(),
    est_reponse_automatique: z.literal(true).optional()
  })
  .strict()
  .nullable()

const ChangeValueSchema = z.union([z.null(), z.string(), z.array(z.string())])

const ChangeDetailsSchema = z
  .object({
    avant: ChangeValueSchema,
    apres: ChangeValueSchema
  })
  .strict()

const RepaymentCaseFileDetailsSchema = RepaymentCaseFilePublicDetailsSchema.extend({
  historique_statuts: z.array(StatusHistoryEntrySchema).min(1).optional()
}).strict()

const CampaignDetailsSchema = z
  .object({
    id_commande_client: nonEmptyText.optional(),
    source: nonEmptyText,
    mode: z.enum(['envoi', 'hors_envoi']),
    totaux: z
      .object({
        total: z.number().int().min(0),
        en_file: z.number().int().min(0).optional(),
        sans_canal: z.number().int().min(0).optional(),
        appliques: z.number().int().min(0).optional(),
        reussis: z.number().int().min(0).optional(),
        echecs: z.number().int().min(0).optional()
      })
      .strict()
  })
  .strict()

const AutomationDetailsSchema = z.null()

const IntakeFileSchema = z
  .object({
    id_document: nonEmptyText,
    champ: nonEmptyText,
    nom_fichier: nonEmptyText,
    type_mime: nonEmptyText,
    taille_octets: z.number().int().min(0)
  })
  .strict()

const IntakeDetailsSchema = z
  .object({
    id_soumission: nonEmptyText.optional(),
    valeurs: z
      .record(
        z.string(),
        z.union([z.null(), z.string(), z.number(), z.boolean(), z.array(z.string())])
      )
      .optional(),
    fichiers: z.array(IntakeFileSchema).min(1).optional()
  })
  .strict()
  .nullable()

const AiDraftEvaluationSchema = z
  .object({
    note: z.number().int().min(1).max(5).nullable(),
    commentaire: z.string().nullable().optional(),
    par: actorHandle,
    le: utcTimestamp
  })
  .strict()

const AiDraftDetailsSchema = z
  .object({
    competence: nonEmptyText,
    mission: z.enum(['reponse', 'synthese', 'autre']),
    contenu_original: z.string().optional(),
    evaluation: AiDraftEvaluationSchema.optional()
  })
  .strict()

const InsuranceCheckSchema = z
  .object({
    cle: nonEmptyText,
    libelle: nonEmptyText,
    statut: z.enum(['pass', 'warn', 'fail'])
  })
  .strict()

const InsuranceAttestationDetailsSchema = z
  .object({
    id_document: nonEmptyText.optional(),
    source: z.enum(['pepin', 'humain']),
    assureur: z.string().nullable().optional(),
    couverture_debut_le: z.string().nullable().optional(),
    couverture_fin_le: z.string().nullable().optional(),
    confiance: z.number().min(0).max(1).optional(),
    controles: z.array(InsuranceCheckSchema)
  })
  .strict()

export const ACTIVITY_DETAILS_SCHEMAS = {
  note: NoteDetailsSchema,
  tache: TaskDetailsSchema,
  message_sortant: OutboundMessageDetailsSchema,
  message_entrant: InboundMessageDetailsSchema,
  changement: ChangeDetailsSchema,
  dossier_impayes: RepaymentCaseFileDetailsSchema,
  campagne: CampaignDetailsSchema,
  automatisation: AutomationDetailsSchema,
  collecte: IntakeDetailsSchema,
  brouillon_ia: AiDraftDetailsSchema,
  attestation_assurance: InsuranceAttestationDetailsSchema
} as const

type ActivityDetailsByType = {
  [K in ActivityType]: z.infer<(typeof ACTIVITY_DETAILS_SCHEMAS)[K]>
}

// ---------------------------------------------------------------------------
// 4. Enveloppe interne `technique` (jamais exposée au LLM)
// ---------------------------------------------------------------------------

const TeamInteractionSchema = z
  .object({
    role: z.enum(['mention', 'assignation']).optional(),
    date_heure_lecture: utcTimestamp.nullable().optional(),
    reaction: nonEmptyText.optional(),
    date_heure_reaction: utcTimestamp.optional(),
    date_heure_lecture_reaction: utcTimestamp.nullable().optional()
  })
  .strict()
type TeamInteraction = z.infer<typeof TeamInteractionSchema>
export type TeamInteractions = Record<string, TeamInteraction>

const DispatchTrackingSchema = z
  .object({
    claimed_at: utcTimestamp.nullable().optional(),
    target: z.enum(['sandbox', 'production']).optional(),
    account: nonEmptyText.optional(),
    product: nonEmptyText.optional(),
    sending_id: nonEmptyText.nullable().optional(),
    document_id: nonEmptyText.nullable().optional(),
    recipient_id: nonEmptyText.nullable().optional(),
    step: z.enum(['created', 'documented', 'addressed', 'submitted']).optional(),
    updated_at: utcTimestamp.optional()
  })
  .strict()

const NoteReportSchema = z
  .object({
    par: actorHandle,
    le: utcTimestamp,
    motif: nonEmptyText.optional()
  })
  .strict()

const InsuranceAttestationTechniqueSchema = z
  .object({
    attendu: z
      .object({
        titulaire: z.string(),
        adresse: z.string(),
        echeance: z.string()
      })
      .strict()
      .optional(),
    lu: z
      .object({
        titulaire: z.string().nullable().optional(),
        adresse: z.string().nullable().optional(),
        assureur: z.string().nullable().optional(),
        police: z.string().nullable().optional(),
        periode: z.string().nullable().optional()
      })
      .strict()
      .optional(),
    motif: z.string().nullable().optional(),
    signaux: z.array(nonEmptyText).optional()
  })
  .strict()

export const TechniquePayloadSchema = z
  .object({
    interactions: z.record(z.string(), TeamInteractionSchema).optional(),
    suivi_envoi: DispatchTrackingSchema.optional(),
    coordonnee_destinataire: z.string().optional(),
    coordonnee_expediteur: z.string().optional(),
    document_sha256: z
      .string()
      .regex(/^[a-f0-9]{64}$/)
      .optional(),
    secours_sms: z.string().optional(),
    formulaire: RepaymentCaseFileFormPiiSchema.optional(),
    attestation: InsuranceAttestationTechniqueSchema.optional(),
    modifie_par: z.string().optional(),
    id_conversation: nonEmptyText.optional(),
    invoque_par: actorHandle.optional(),
    id_automatisation: nonEmptyText.optional(),
    signalement: NoteReportSchema.optional()
  })
  .strict()
export type TechniquePayload = z.infer<typeof TechniquePayloadSchema>

// ---------------------------------------------------------------------------
// 5. Union discriminée `Activity` (API HTTP opérationnelle & Desktop)
// ---------------------------------------------------------------------------

export type Mention = {
  actor: string
  role: 'mention' | 'assignation'
}

type ActivityBase = {
  id: number
  threadId: number | null
  module: ActivityModule
  targetRef: string
  id_bail: string | null
  id_lot: string | null
  id_reclamation: string | null
  id_client: string | null
  occurredAt: string
  updatedAt: string | null
  author: string
  updatedBy: string | null
  dueOn: string | null
  channel: CommunicationChannel | null
  recipient: string | null
  externalId: string | null
  idempotencyKey: string | null
  mentions: Mention[]
}

type NoteReport = {
  by: string
  at: string
  reason: string | null
}

export type NoteActivity = ActivityBase & {
  type: 'note'
  status: 'signale' | null
  report?: NoteReport | null
  subject: null
  content: string
  details: null
}

export type TaskActivity = ActivityBase & {
  type: 'tache'
  status: TaskStatus
  dueOn: string | null
  subject: string
  content: string | null
  details: ActivityDetailsByType['tache']
}

export type OutboundMessageActivity = ActivityBase & {
  type: 'message_sortant'
  status: OutboundStatus
  subject: string | null
  content: string | null
  details: ActivityDetailsByType['message_sortant']
}

export type InboundMessageActivity = ActivityBase & {
  type: 'message_entrant'
  status: null
  channel: CommunicationChannel
  subject: string | null
  content: string
  details: ActivityDetailsByType['message_entrant']
}

export type ChangeActivity = ActivityBase & {
  type: 'changement'
  status: null
  subject: string
  content: string | null
  details: ActivityDetailsByType['changement']
}

export type RepaymentCaseFileActivity = ActivityBase & {
  type: 'dossier_impayes'
  status: CaseFileStatus
  subject: string | null
  content: string | null
  details: ActivityDetailsByType['dossier_impayes']
  caseFile: RepaymentCaseFile
}

type CampaignActivity = ActivityBase & {
  type: 'campagne'
  status: CampaignStatus
  subject: string
  content: null
  details: ActivityDetailsByType['campagne']
}

type AutomationActivity = ActivityBase & {
  type: 'automatisation'
  status: null
  subject: string
  content: string
  details: null
}

export type IntakeActivity = ActivityBase & {
  type: 'collecte'
  status: null
  subject: string
  content: string | null
  details: ActivityDetailsByType['collecte']
}

export type AiDraftActivity = ActivityBase & {
  type: 'brouillon_ia'
  status: AiDraftStatus
  subject: string
  content: string
  details: ActivityDetailsByType['brouillon_ia']
}

type InsuranceAttestationActivity = ActivityBase & {
  type: 'attestation_assurance'
  status: InsuranceAttestationStatus
  subject: string | null
  content: string | null
  details: ActivityDetailsByType['attestation_assurance']
  attestation?: InsuranceAttestationTechnique | null
}

export type Activity =
  | NoteActivity
  | TaskActivity
  | OutboundMessageActivity
  | InboundMessageActivity
  | ChangeActivity
  | RepaymentCaseFileActivity
  | CampaignActivity
  | AutomationActivity
  | IntakeActivity
  | AiDraftActivity
  | InsuranceAttestationActivity

type InboxBoost = {
  reactor: string
  emoji: string
  reactedAt: string
}

type ActivityViewerMeta = {
  my: Mention | null
  read: boolean
  reaction: string | null
  reactions: Record<string, string>
  boost?: InboxBoost | null
}

export type ActivityListItem = Activity & ActivityViewerMeta

export function mentionOf(mentions: readonly Mention[], actor: string): Mention | null {
  return mentions.find((mention) => mention.actor === actor) ?? null
}

// ---------------------------------------------------------------------------
// 6. Contrats HTTP opérationnels (`/activities`, `/communications/*`)
// ---------------------------------------------------------------------------

export type HistoricalStageChange = {
  etape: string
  date: string
  note?: string
}

export const ACTIVITY_CHANGE_FIELDS = [
  'etape',
  'referents',
  'etiquettes',
  'pause',
  'disponibilite_du_logement_le',
  ...RELOCATION_DATE_COLUMNS
] as const
export type ActivityChangeField = (typeof ACTIVITY_CHANGE_FIELDS)[number]

export type CreateActivityBody =
  | {
      module: ActivityModule
      targetRef: string
      type: 'note'
      content: string
      occurredAt?: string
      recipients?: string[]
      idempotencyKey?: string | null
    }
  | {
      module: ActivityModule
      targetRef: string
      type: 'tache'
      status?: 'ouvert' | 'termine'
      subject: string
      dueOn?: string | null
      assignees?: string[]
      content?: string | null
      result?: string | null
      recipients?: string[]
      idempotencyKey?: string | null
    }
  | {
      module: ActivityModule
      targetRef: string
      type: 'changement'
      field: ActivityChangeField
      after: string | string[] | null
      content?: string | null
      occurredAt?: string
      idempotencyKey?: string | null
    }
  | {
      module: 'impayes'
      targetRef: string
      type: 'dossier_impayes'
      caseFile: RepaymentCaseFile
      historicalStages?: HistoricalStageChange[]
      recipients?: string[]
      idempotencyKey?: string | null
    }
  | {
      module: ActivityModule
      targetRef: string
      type: 'brouillon_ia'
      subject: string
      content: string
      competence: string
      mission: 'reponse' | 'synthese' | 'autre'
      channel?: CommunicationChannel | null
      idempotencyKey?: string | null
    }

export type ActivityPatch =
  | { operation: 'editNote'; content: string }
  | {
      operation: 'updateTask'
      subject: string
      assignees: string[]
      dueOn: string
      content?: string | null
    }
  | { operation: 'completeTask'; result?: string }
  | {
      operation: 'reopenTask'
      assignees: string[]
      dueOn: string
      content?: string | null
    }
  | { operation: 'ignoreTask'; reason?: string }
  | {
      operation: 'saveRepaymentCaseFile'
      caseFile: RepaymentCaseFile
      historicalStages?: HistoricalStageChange[]
    }
  | { operation: 'transitionRepaymentCaseFile'; status: 'finalise' | 'cloture' }
  | { operation: 'updateAiDraft'; content?: string; status?: 'finalise' }
  | {
      operation: 'evaluateAiDraft'
      score: number | null
      comment?: string | null
    }
  | { operation: 'setMentionRead'; read: boolean }
  | { operation: 'setBoost'; emoji: string | null }
  | { operation: 'setBoostRead'; reactor: string; read: boolean }
  | { operation: 'reportAiNote'; reason?: string }
  | { operation: 'unreportAiNote' }

export type GetActivitiesParams = {
  url: string
  module?: ActivityModule
  targetRef?: string
  inbox?: boolean
  unreadOnly?: boolean
  authors?: string[]
  id_client?: string
  id_bail?: string
  id_lot?: string
  id_reclamation?: string
  type?: ActivityType
  taskStatus?: TaskStatus
  assignee?: 'me' | 'other'
  createdBy?: 'me'
  order?: 'due_asc'
  limit?: number
  offset?: number
}

export type GetActivityFeedSyncParams = {
  url: string
  authors: string[]
  unreadOnly: boolean
  inboxLimit: number
  authoredLimit: number
  tasksLimit: number
  etag?: string
}

export type ActivityFeedSyncData = {
  notifications: ActivityListItem[]
  authored: ActivityListItem[]
  tasksMine: ActivityListItem[]
  tasksDelegated: ActivityListItem[]
}

export type ActivityFeedSyncResult =
  | { notModified: true; etag: string }
  | { notModified: false; etag: string; data: ActivityFeedSyncData }

export type CreateActivityPayload = { url: string } & CreateActivityBody
export type PatchActivityPayload = {
  url: string
  id: number
  patch: ActivityPatch
}
export type DeleteActivityPayload = { url: string; id: number }

type SendCommunicationBase = {
  url: string
  idempotencyKey: string
  module: OutboundCommunicationModule
  targetRef: string
  id_bail?: string
}

export type PostalAddress = {
  line1?: string
  line2?: string
  line3?: string
  line4?: string
  line5?: string
  line6: string
  country: string
}

type ElectronicRecipient = {
  email: string
  legalStatus: 'PROFESSIONAL' | 'INDIVIDUAL'
  firstName?: string
  lastName?: string
  company?: string
}

export type MailDocument = {
  name: string
  mediaType:
    'application/pdf' | 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
  contentBase64: string
}

type ConsentProof = {
  reference: string
  grantedAt: string
  source: string
}

type MailContent = {
  subject?: string
  body: string
  action?: string
  destinataire?: ExternalRole
}

export type SendCommunicationPayload = SendCommunicationBase &
  (
    | {
        channel: 'rcs'
        recipient: string
        content: RcsContenu & { destinataire?: ExternalRole }
      }
    | { channel: 'email'; recipient: string; content: MailContent }
    | {
        channel: 'courrier_simple' | 'lettre_recommandee_avec_accuse_de_reception'
        recipient: PostalAddress
        document: MailDocument
        content: MailContent
      }
    | {
        channel: 'envoi_recommande_electronique'
        recipient: ElectronicRecipient
        document: MailDocument
        content: MailContent
      }
    | {
        channel: 'lettre_recommandee_electronique'
        recipient: ElectronicRecipient
        document: MailDocument
        consent?: ConsentProof
        content: MailContent
      }
    | {
        channel: 'erp'
        content: MailContent & {
          origine?: 'ia_validee' | 'ia_modifiee' | 'humain'
          id_document?: string
        }
      }
  )

export type RecordExternalCommunicationPayload = {
  url: string
  idempotencyKey: string
  module: ActivityModule
  targetRef: string
  id_bail?: string
  channel: CommunicationChannel
  occurredAt?: string
} & (
  | {
      direction?: 'sortante'
      recipient?: string
      content: {
        destinataire?: ExternalRole
        subject?: string
        body: string
        action?: string
        choices?: z.infer<typeof RcsChoiceSchema>[]
      }
    }
  | {
      direction: 'entrante'
      content: {
        senderRole?: ExternalRole
        senderAddress?: string
        subject?: string
        body: string
        autoReply?: true
      }
    }
)

export type ActivitiesListResponse = {
  data: ActivityListItem[]
  agentBusy?: boolean
}
export type ActivityResponse = { data: Activity }
export type SendCommunicationResponse =
  ActivityResponse | { error: { code: string; message: string }; data?: Activity }
export type DeleteActivityResponse = { data: { deleted: true } }
