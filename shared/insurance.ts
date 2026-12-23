import { type ModuleActions, parseModuleActions } from './module-actions'
import type { TimelineDateFormat } from './timeline-date-format'

// ---------------------------------------------------------------------------
// 1. Statuts métier, onglets, autonomie & étapes du workflow
// ---------------------------------------------------------------------------

export type InsuranceStatus =
  'a_valider' | 'coordonnees_a_corriger' | 'en_cours' | 'renouvele_auto' | 'renouvele_humain'

export type InsuranceTabId = 'anomalies' | 'en_cours' | 'renouvele'

export function isInsuranceRenewedStatus(status: InsuranceStatus): boolean {
  return status === 'renouvele_auto' || status === 'renouvele_humain'
}

export function insuranceTabForStatus(status: InsuranceStatus): InsuranceTabId {
  if (status === 'a_valider' || status === 'coordonnees_a_corriger') return 'anomalies'
  if (isInsuranceRenewedStatus(status)) return 'renouvele'
  return 'en_cours'
}

export const INSURANCE_STATUS_PRIORITY: Record<InsuranceStatus, number> = {
  a_valider: 0,
  coordonnees_a_corriger: 1,
  en_cours: 2,
  renouvele_humain: 3,
  renouvele_auto: 4
}

export const INSURANCE_STATUS_LABELS: Record<InsuranceStatus, string> = {
  a_valider: 'À valider',
  coordonnees_a_corriger: 'Coordonnées à corriger',
  en_cours: 'En cours',
  renouvele_auto: 'Automatique (PÉPIN)',
  renouvele_humain: 'Validé manuellement'
}

const INSURANCE_WORKFLOW_CHANNELS = ['email', 'rcs', 'courrier', 'lrar'] as const
type InsuranceWorkflowChannel = (typeof INSURANCE_WORKFLOW_CHANNELS)[number]

const INSURANCE_AUTONOMY_MODES = ['assisted', 'auto_validate', 'full_auto'] as const
type InsuranceAutonomy = (typeof INSURANCE_AUTONOMY_MODES)[number]

export type InsuranceWorkflowStep = {
  id: string
  label: string
  channel: InsuranceWorkflowChannel
  day_offset: number
  message_action?: string
}

type InsuranceDecisionActions = {
  on_validate: {
    message_action: string | null
    create_task: string | null
  }
  on_reject: {
    message_action: string | null
    resume_workflow: boolean
    create_task: string | null
  }
}

export type InsuranceConfig = {
  enabled: boolean
  senderEmail: string | null
  window_days: number
  autonomy: InsuranceAutonomy
  workflow: InsuranceWorkflowStep[]
  decisions: InsuranceDecisionActions
  actions: ModuleActions
  tags: string[]
}

export type InsuranceThresholdPair = {
  warning: number
  critical: number
}

export type InsuranceUiSettings = {
  timelineDateFormat: TimelineDateFormat
  expiryThresholds: InsuranceThresholdPair
}

export const DEFAULT_INSURANCE_UI_SETTINGS: InsuranceUiSettings = {
  timelineDateFormat: 'dd/mm',
  expiryThresholds: { warning: 0, critical: 15 }
}

export const DEFAULT_INSURANCE_CONFIG: InsuranceConfig = {
  enabled: true,
  senderEmail: 'assurances@pierre-habitat.fr',
  window_days: 40,
  autonomy: 'assisted',
  workflow: [
    {
      id: 'email_1',
      label: 'Email 1 — Demande initiale',
      channel: 'email',
      day_offset: -40,
      message_action: 'email_1'
    },
    {
      id: 'email_2',
      label: 'Email 2 — Première relance',
      channel: 'email',
      day_offset: -25,
      message_action: 'email_2'
    },
    {
      id: 'rcs_1',
      label: 'RCS 1 — Relance mobile',
      channel: 'rcs',
      day_offset: -10,
      message_action: 'rcs_1'
    },
    {
      id: 'rcs_2',
      label: 'RCS 2 — Rappel jour d’échéance',
      channel: 'rcs',
      day_offset: 0,
      message_action: 'rcs_2'
    },
    {
      id: 'courrier_1',
      label: 'Courrier postal — Relance écrite',
      channel: 'courrier',
      day_offset: 15
    },
    {
      id: 'lrar_1',
      label: 'LRAR — Mise en demeure (art. 7 g)',
      channel: 'lrar',
      day_offset: 30
    }
  ],
  decisions: {
    on_validate: {
      message_action: 'validation',
      create_task: null
    },
    on_reject: {
      message_action: 'refus',
      resume_workflow: true,
      create_task: null
    }
  },
  actions: {
    dossier: [
      'Appeler le locataire',
      'Vérifier l’attestation reçue',
      'Envoyer une mise en demeure LRAR',
      'Corriger les coordonnées dans l’ERP'
    ],
    lot: ['Mettre en pause les relances', 'Relancer l’attestation d’assurance']
  },
  tags: ['Mise en demeure', 'Assurance pour compte', 'Relance téléphonique']
}

export const DEFAULT_INSURANCE_MESSAGES: readonly string[] = [
  `---
group: Relances
action: email_1
to: locataire
label: Email 1 — Demande initiale
subject: Renouvellement de votre attestation d'assurance habitation ({{ id_bail }})
---
Bonjour {{ nom_locataire }},

Votre attestation d’assurance habitation pour le logement situé {{ adresse }} ({{ commune }}, lot {{ id_lot }}) arrive à échéance le {{ date_echeance }}.

Conformément à votre contrat de location, merci de nous transmettre votre nouvelle attestation d’assurance couvrant les risques locatifs en répondant directement à cet e-mail ou via le lien suivant : {{ lien_depot }}.

Cordialement,
{{ nom_organisme }}`,
  `---
group: Relances
action: email_2
to: locataire
label: Email 2 — Première relance
subject: Relance — Attestation d'assurance habitation attendue ({{ id_bail }})
---
Bonjour {{ nom_locataire }},

Sauf erreur de notre part, nous n’avons pas encore reçu votre attestation d’assurance habitation renouvelée pour le logement {{ adresse }} ({{ commune }}), dont l’échéance est fixée au {{ date_echeance }}.

Merci de nous la faire parvenir au plus vite en répondant à cet e-mail ou sur {{ lien_depot }}.

Cordialement,
{{ nom_organisme }}`,
  JSON.stringify(
    {
      group: 'Relances',
      action: 'rcs_1',
      label: 'RCS 1 — Relance mobile',
      body: '{{ nom_organisme }} : bonjour {{ nom_locataire }}, votre attestation d’assurance habitation pour {{ adresse }} arrive à échéance le {{ date_echeance }}. Envoyez-nous une photo ou un PDF ici ou sur {{ lien_depot }}.',
      sms_fallback:
        '{{ nom_organisme }} : votre attestation d’assurance habitation expire le {{ date_echeance }}. Déposez-la sur {{ lien_depot }}.',
      choices: [
        { type: 'reply', label: 'Envoyer mon attestation' },
        { type: 'reply', label: 'J’ai besoin d’aide' }
      ]
    },
    null,
    2
  ),
  JSON.stringify(
    {
      group: 'Relances',
      action: 'rcs_2',
      label: 'RCS 2 — Rappel jour d’échéance',
      body: '{{ nom_organisme }} : bonjour {{ nom_locataire }}, votre attestation d’assurance habitation pour {{ adresse }} arrive à échéance aujourd’hui ({{ date_echeance }}). Sans justificatif, nous devrons engager une relance écrite. Transmettez votre attestation sur {{ lien_depot }}.',
      sms_fallback:
        '{{ nom_organisme }} : échéance d’assurance habitation aujourd’hui ({{ date_echeance }}). Déposez votre attestation sur {{ lien_depot }}.',
      choices: [
        { type: 'reply', label: 'Envoyer mon attestation' },
        { type: 'reply', label: 'Être rappelé' }
      ]
    },
    null,
    2
  ),
  `---
group: Décisions
action: validation
to: locataire
label: Confirmation de validation
subject: Votre attestation d'assurance habitation a bien été enregistrée ({{ id_bail }})
---
Bonjour {{ nom_locataire }},

Nous avons bien reçu et validé votre nouvelle attestation d’assurance habitation pour le logement {{ adresse }} ({{ commune }}). Votre dossier est désormais à jour.

Merci pour votre réactivité.

Cordialement,
{{ nom_organisme }}`,
  `---
group: Décisions
action: refus
to: locataire
label: Refus et demande de nouvelle pièce
subject: Nouvelle attestation d'assurance habitation requise ({{ id_bail }})
---
Bonjour {{ nom_locataire }},

Le document transmis pour votre logement {{ adresse }} ({{ commune }}) n’a pas pu être validé pour le motif suivant :
{{ motif }}

Merci de nous transmettre une attestation d’assurance habitation (risques locatifs) conforme en répondant à cet e-mail ou via {{ lien_depot }}.

Cordialement,
{{ nom_organisme }}`
]

// ---------------------------------------------------------------------------
// 2. Types HTTP `GET /insurance` & `GET /insurance/:id_bail`
// ---------------------------------------------------------------------------

type InsuranceCheckStatus = 'pass' | 'warn' | 'fail'

type InsuranceCheck = {
  cle: string
  libelle: string
  statut: InsuranceCheckStatus
}

export type InsuranceAttestationStatus = 'a_valider' | 'valide' | 'rejete' | 'rouvert'

export type InsuranceAttestationDetails = {
  piece_id?: string
  source: 'pepin' | 'humain'
  assureur?: string | null
  couverture_debut_le?: string | null
  couverture_fin_le?: string | null
  confiance?: number
  controles: InsuranceCheck[]
}

export type InsuranceAttestationTechnique = {
  attendu?: {
    titulaire: string
    adresse: string
    echeance: string
  }
  lu?: {
    titulaire?: string | null
    adresse?: string | null
    assureur?: string | null
    police?: string | null
    periode?: string | null
  }
  motif?: string | null
  signaux?: string[]
}

export type InsuranceAttestationSnapshot = {
  id_activite: number
  date_heure: string
  auteur: string
  statut: InsuranceAttestationStatus
  details: InsuranceAttestationDetails
  technique: InsuranceAttestationTechnique | null
}

type InsuranceWorkflowStepRef = {
  id: string
  code: string
  label: string
  date: string | null
}

export type InsuranceWorkflowProgress = {
  derniere: InsuranceWorkflowStepRef | null
  prochaine: InsuranceWorkflowStepRef | null
  en_pause: boolean
}

export type InsuranceCaseRow = {
  id_bail: string
  id_client: string | null
  id_lot_principal: string
  noms_titulaires: string | null
  adresse_voie: string | null
  nom_commune: string | null
  gestion_hierarchie: string | null
  echeance_assurance_habitation_le: string | null
  /** Écart signé en jours (`today - échéance`, miroir de `vac/j`) : négatif avant échéance, positif après expiration. */
  jours_expiration: number | null
  statut: InsuranceStatus
  workflow: InsuranceWorkflowProgress
  assureur: string | null
  couverture_fin_le: string | null
  derniere_activite: string | null
  referents: string[]
  etiquettes: string[]
  [extra: `extra_${string}`]: string | number | boolean | null | undefined
}

export type InsuranceCaseDetail = InsuranceCaseRow & {
  en_pause: boolean
  emails_titulaires: string | null
  telephones_titulaires: string | null
  piece_id: string | null
  attestation: InsuranceAttestationSnapshot | null
}

export type InsuranceResponse = {
  today: string
  windowDays: number
  enabled: boolean
  cases: InsuranceCaseRow[]
}

// ---------------------------------------------------------------------------
// 3. Validation de la configuration organisme (`settings['insurance']`)
// ---------------------------------------------------------------------------

const ALLOWED_CONFIG_KEYS = new Set([
  'enabled',
  'senderEmail',
  'window_days',
  'autonomy',
  'workflow',
  'decisions',
  'actions',
  'tags'
])
const ALLOWED_STEP_KEYS = new Set(['id', 'label', 'channel', 'day_offset', 'message_action'])
const ALLOWED_DECISIONS_KEYS = new Set(['on_validate', 'on_reject'])
const ALLOWED_ON_VALIDATE_KEYS = new Set(['message_action', 'create_task'])
const ALLOWED_ON_REJECT_KEYS = new Set(['message_action', 'resume_workflow', 'create_task'])
const WORKFLOW_ID_RE = /^[a-z0-9_]+$/
const EMAIL_ADDRESS_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/

function parseOptionalNullableString(value: unknown, label: string): string | null {
  if (value === undefined || value === null) return null
  if (typeof value !== 'string') throw new Error(`${label} doit être une chaîne ou null.`)
  const trimmed = value.trim()
  return trimmed.length > 0 ? trimmed : null
}

function parseUniqueStringArray(value: unknown, label: string): string[] {
  if (!Array.isArray(value)) throw new Error(`${label} doit être un tableau.`)
  const seen = new Set<string>()
  return value.map((entry, index) => {
    if (typeof entry !== 'string' || !entry.trim()) {
      throw new Error(`${label}[${index}] requis.`)
    }
    const trimmed = entry.trim()
    if (seen.has(trimmed)) throw new Error(`${label} « ${trimmed} » en double.`)
    seen.add(trimmed)
    return trimmed
  })
}

function parseWorkflowSteps(raw: unknown): InsuranceWorkflowStep[] {
  if (!Array.isArray(raw)) throw new Error('insurance.workflow doit être un tableau.')
  if (raw.length < 1 || raw.length > 20) {
    throw new Error('insurance.workflow doit contenir entre 1 et 20 étapes.')
  }
  const seenIds = new Set<string>()
  return raw.map((entry, index) => {
    const prefix = `insurance.workflow[${index}]`
    if (entry == null || typeof entry !== 'object' || Array.isArray(entry)) {
      throw new Error(`${prefix} doit être un objet.`)
    }
    const record = entry as Record<string, unknown>
    for (const key of Object.keys(record)) {
      if (!ALLOWED_STEP_KEYS.has(key)) throw new Error(`${prefix}.${key} : clé inconnue.`)
    }

    if (typeof record['id'] !== 'string' || !WORKFLOW_ID_RE.test(record['id'].trim())) {
      throw new Error(`${prefix}.id invalide (attendu ^[a-z0-9_]+$).`)
    }
    const id = record['id'].trim()
    if (seenIds.has(id)) throw new Error(`${prefix}.id « ${id} » en double.`)
    seenIds.add(id)

    if (typeof record['label'] !== 'string' || !record['label'].trim()) {
      throw new Error(`${prefix}.label requis.`)
    }
    const label = record['label'].trim()

    const channel = record['channel']
    if (
      typeof channel !== 'string' ||
      !(INSURANCE_WORKFLOW_CHANNELS as readonly string[]).includes(channel)
    ) {
      throw new Error(`${prefix}.channel doit être email, rcs, courrier ou lrar.`)
    }
    const typedChannel = channel as InsuranceWorkflowChannel

    const dayOffset = record['day_offset']
    if (
      typeof dayOffset !== 'number' ||
      !Number.isInteger(dayOffset) ||
      dayOffset < -120 ||
      dayOffset > 180
    ) {
      throw new Error(`${prefix}.day_offset doit être un entier entre -120 et 180.`)
    }

    const needsMessageAction = typedChannel === 'email' || typedChannel === 'rcs'
    const rawAction = record['message_action']
    if (needsMessageAction) {
      if (typeof rawAction !== 'string' || !rawAction.trim()) {
        throw new Error(`${prefix}.message_action requis pour le canal ${typedChannel}.`)
      }
      return {
        id,
        label,
        channel: typedChannel,
        day_offset: dayOffset,
        message_action: rawAction.trim()
      }
    }

    if (rawAction !== undefined && rawAction !== null && rawAction !== '') {
      throw new Error(`${prefix}.message_action interdit pour le canal ${typedChannel}.`)
    }
    return {
      id,
      label,
      channel: typedChannel,
      day_offset: dayOffset
    }
  })
}

function parseDecisions(raw: unknown): InsuranceDecisionActions {
  if (raw == null || typeof raw !== 'object' || Array.isArray(raw)) {
    throw new Error('insurance.decisions doit être un objet.')
  }
  const record = raw as Record<string, unknown>
  for (const key of Object.keys(record)) {
    if (!ALLOWED_DECISIONS_KEYS.has(key)) {
      throw new Error(`insurance.decisions.${key} : clé inconnue.`)
    }
  }

  let onValidate = { ...DEFAULT_INSURANCE_CONFIG.decisions.on_validate }
  if (record['on_validate'] !== undefined) {
    const val = record['on_validate']
    if (val == null || typeof val !== 'object' || Array.isArray(val)) {
      throw new Error('insurance.decisions.on_validate doit être un objet.')
    }
    const sub = val as Record<string, unknown>
    for (const key of Object.keys(sub)) {
      if (!ALLOWED_ON_VALIDATE_KEYS.has(key)) {
        throw new Error(`insurance.decisions.on_validate.${key} : clé inconnue.`)
      }
    }
    onValidate = {
      message_action:
        'message_action' in sub
          ? parseOptionalNullableString(
              sub['message_action'],
              'insurance.decisions.on_validate.message_action'
            )
          : DEFAULT_INSURANCE_CONFIG.decisions.on_validate.message_action,
      create_task:
        'create_task' in sub
          ? parseOptionalNullableString(
              sub['create_task'],
              'insurance.decisions.on_validate.create_task'
            )
          : DEFAULT_INSURANCE_CONFIG.decisions.on_validate.create_task
    }
  }

  let onReject = { ...DEFAULT_INSURANCE_CONFIG.decisions.on_reject }
  if (record['on_reject'] !== undefined) {
    const val = record['on_reject']
    if (val == null || typeof val !== 'object' || Array.isArray(val)) {
      throw new Error('insurance.decisions.on_reject doit être un objet.')
    }
    const sub = val as Record<string, unknown>
    for (const key of Object.keys(sub)) {
      if (!ALLOWED_ON_REJECT_KEYS.has(key)) {
        throw new Error(`insurance.decisions.on_reject.${key} : clé inconnue.`)
      }
    }
    let resumeWorkflow = DEFAULT_INSURANCE_CONFIG.decisions.on_reject.resume_workflow
    if ('resume_workflow' in sub) {
      if (typeof sub['resume_workflow'] !== 'boolean') {
        throw new Error('insurance.decisions.on_reject.resume_workflow doit être un booléen.')
      }
      resumeWorkflow = sub['resume_workflow']
    }
    onReject = {
      message_action:
        'message_action' in sub
          ? parseOptionalNullableString(
              sub['message_action'],
              'insurance.decisions.on_reject.message_action'
            )
          : DEFAULT_INSURANCE_CONFIG.decisions.on_reject.message_action,
      resume_workflow: resumeWorkflow,
      create_task:
        'create_task' in sub
          ? parseOptionalNullableString(
              sub['create_task'],
              'insurance.decisions.on_reject.create_task'
            )
          : DEFAULT_INSURANCE_CONFIG.decisions.on_reject.create_task
    }
  }

  return { on_validate: onValidate, on_reject: onReject }
}

export function parseInsuranceConfig(raw: unknown): InsuranceConfig {
  if (raw == null || typeof raw !== 'object' || Array.isArray(raw)) {
    throw new Error('insurance doit être un objet JSON.')
  }
  const record = raw as Record<string, unknown>
  for (const key of Object.keys(record)) {
    if (!ALLOWED_CONFIG_KEYS.has(key)) {
      throw new Error(`insurance.${key} : clé inconnue.`)
    }
  }

  let enabled = DEFAULT_INSURANCE_CONFIG.enabled
  if (record['enabled'] !== undefined) {
    if (typeof record['enabled'] !== 'boolean') {
      throw new Error('insurance.enabled doit être un booléen.')
    }
    enabled = record['enabled']
  }

  let senderEmail: string | null = DEFAULT_INSURANCE_CONFIG.senderEmail
  if (record['senderEmail'] !== undefined) {
    if (record['senderEmail'] === null) {
      senderEmail = null
    } else if (typeof record['senderEmail'] === 'string') {
      const trimmed = record['senderEmail'].trim()
      if (!trimmed) {
        senderEmail = null
      } else {
        if (!EMAIL_ADDRESS_RE.test(trimmed)) {
          throw new Error('insurance.senderEmail invalide.')
        }
        senderEmail = trimmed
      }
    } else {
      throw new Error('insurance.senderEmail invalide.')
    }
  }

  let window_days = DEFAULT_INSURANCE_CONFIG.window_days
  if (record['window_days'] !== undefined) {
    const value = record['window_days']
    if (typeof value !== 'number' || !Number.isInteger(value) || value < 1 || value > 180) {
      throw new Error('insurance.window_days doit être un entier entre 1 et 180.')
    }
    window_days = value
  }

  let autonomy: InsuranceAutonomy = DEFAULT_INSURANCE_CONFIG.autonomy
  if (record['autonomy'] !== undefined) {
    const value = record['autonomy']
    if (
      typeof value !== 'string' ||
      !(INSURANCE_AUTONOMY_MODES as readonly string[]).includes(value)
    ) {
      throw new Error('insurance.autonomy doit être assisted, auto_validate ou full_auto.')
    }
    autonomy = value as InsuranceAutonomy
  }

  const workflow =
    record['workflow'] !== undefined
      ? parseWorkflowSteps(record['workflow'])
      : DEFAULT_INSURANCE_CONFIG.workflow.map((step) => ({ ...step }))

  const decisions =
    record['decisions'] !== undefined
      ? parseDecisions(record['decisions'])
      : {
          on_validate: { ...DEFAULT_INSURANCE_CONFIG.decisions.on_validate },
          on_reject: { ...DEFAULT_INSURANCE_CONFIG.decisions.on_reject }
        }

  const actions =
    record['actions'] !== undefined
      ? parseModuleActions(record['actions'], 'insurance')
      : {
          dossier: [...DEFAULT_INSURANCE_CONFIG.actions.dossier],
          lot: [...DEFAULT_INSURANCE_CONFIG.actions.lot]
        }

  const tags =
    record['tags'] !== undefined
      ? parseUniqueStringArray(record['tags'], 'insurance.tags')
      : [...DEFAULT_INSURANCE_CONFIG.tags]

  return {
    enabled,
    senderEmail,
    window_days,
    autonomy,
    workflow,
    decisions,
    actions,
    tags
  }
}

export function postalWorkflowSteps(
  workflow: readonly InsuranceWorkflowStep[]
): InsuranceWorkflowStep[] {
  return workflow.filter((step) => step.channel === 'courrier' || step.channel === 'lrar')
}

// ---------------------------------------------------------------------------
// 4. Résolution pure du workflow & tri métier
// ---------------------------------------------------------------------------

const WORKFLOW_CHANNEL_CODES: Record<InsuranceWorkflowChannel, string> = {
  email: 'EMAIL',
  rcs: 'RCS',
  courrier: 'COURRIER',
  lrar: 'LRAR'
}

function addCivilDays(isoDate: string, days: number): string {
  const y = Number(isoDate.slice(0, 4))
  const m = Number(isoDate.slice(5, 7))
  const d = Number(isoDate.slice(8, 10))
  return new Date(Date.UTC(y, m - 1, d + days)).toISOString().slice(0, 10)
}

function workflowStepShortCode(
  step: InsuranceWorkflowStep,
  workflow: readonly InsuranceWorkflowStep[]
): string {
  const base = WORKFLOW_CHANNEL_CODES[step.channel]
  const sameChannel = workflow.filter((item) => item.channel === step.channel)
  if (sameChannel.length <= 1) return base
  const ordinal = sameChannel.findIndex((item) => item.id === step.id) + 1
  return `${base} ${ordinal}`
}

export function resolveWorkflowProgress(input: {
  workflow: readonly InsuranceWorkflowStep[]
  sentDatesByAction: ReadonlyMap<string, string>
  statut: InsuranceStatus
  en_pause: boolean
  echeance_assurance_habitation_le: string | null
}): InsuranceWorkflowProgress {
  const { workflow, sentDatesByAction, statut, en_pause, echeance_assurance_habitation_le } = input
  let lastIndex = -1
  let lastSentDate: string | null = null

  for (let i = 0; i < workflow.length; i++) {
    const step = workflow[i]
    if (!step) continue
    const sentDate =
      sentDatesByAction.get(step.id) ??
      (step.message_action != null ? sentDatesByAction.get(step.message_action) : undefined)
    if (sentDate !== undefined) {
      lastIndex = i
      lastSentDate = sentDate
    }
  }

  const currentStep = lastIndex >= 0 ? (workflow[lastIndex] ?? null) : null
  const derniere: InsuranceWorkflowStepRef | null = currentStep
    ? {
        id: currentStep.id,
        code: workflowStepShortCode(currentStep, workflow),
        label: currentStep.label,
        date: lastSentDate
      }
    : null

  if (
    statut === 'a_valider' ||
    isInsuranceRenewedStatus(statut) ||
    statut === 'coordonnees_a_corriger' ||
    en_pause
  ) {
    return { derniere, prochaine: null, en_pause }
  }

  const nextStep = workflow[lastIndex + 1] ?? null
  const prochaine: InsuranceWorkflowStepRef | null = nextStep
    ? {
        id: nextStep.id,
        code: workflowStepShortCode(nextStep, workflow),
        label: nextStep.label,
        date: echeance_assurance_habitation_le
          ? addCivilDays(echeance_assurance_habitation_le, nextStep.day_offset)
          : null
      }
    : null

  return { derniere, prochaine, en_pause: false }
}

const asciiCompare = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0)

export function compareInsuranceCases(
  a: Pick<InsuranceCaseRow, 'statut' | 'jours_expiration' | 'id_bail'>,
  b: Pick<InsuranceCaseRow, 'statut' | 'jours_expiration' | 'id_bail'>
): number {
  const statusDiff = INSURANCE_STATUS_PRIORITY[a.statut] - INSURANCE_STATUS_PRIORITY[b.statut]
  if (statusDiff !== 0) return statusDiff

  // Plus en retard (positif élevé ou NULL sans date) en tête, comme vac/j sur Relocation
  const aDays = a.jours_expiration ?? Number.POSITIVE_INFINITY
  const bDays = b.jours_expiration ?? Number.POSITIVE_INFINITY
  if (aDays !== bDays) return bDays - aDays

  return asciiCompare(a.id_bail, b.id_bail)
}
