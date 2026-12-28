import { formatMarioValue } from './mario-labels'
import { type ModuleActions, parseModuleActions } from './module-actions'
import { asciiCompare } from './primitives'
import type { TimelineDateFormat } from './timeline-date-format'

// ---------------------------------------------------------------------------
// 1. Constantes, catalogue de dates & configurations par défaut
// ---------------------------------------------------------------------------

const RELOCATION_OUTGOING_DATE_COLUMNS = [
  'pre_etat_des_lieux_sortie_prevu_le',
  'pre_etat_des_lieux_sortie_realise_le',
  'etat_des_lieux_sortie_prevu_le',
  'etat_des_lieux_sortie_realise_le'
] as const

const RELOCATION_INCOMING_DATE_COLUMNS = [
  'signature_bail_le',
  'etat_des_lieux_entree_prevu_le',
  'etat_des_lieux_entree_realise_le'
] as const

export const RELOCATION_DATE_COLUMNS = [
  ...RELOCATION_OUTGOING_DATE_COLUMNS,
  ...RELOCATION_INCOMING_DATE_COLUMNS
] as const

export type RelocationDateColumn = (typeof RELOCATION_DATE_COLUMNS)[number]
type RelocationDateSource = 'erp' | 'pierre'

const RELOCATION_DATE_COLUMN_SET: ReadonlySet<string> = new Set(RELOCATION_DATE_COLUMNS)

export function isRelocationDateColumn(value: string): value is RelocationDateColumn {
  return RELOCATION_DATE_COLUMN_SET.has(value)
}

export type RelocationStatus = 'vacant' | 'en_preavis' | 'bail_signe'

export const RELOCATION_TECH_MILESTONES = ['VCO', 'ELS'] as const
export const RELOCATION_ATTR_MILESTONES = ['INS', 'CAL', 'SIG'] as const
export type RelocationMilestoneCode =
  (typeof RELOCATION_TECH_MILESTONES)[number] | (typeof RELOCATION_ATTR_MILESTONES)[number]

export const RELOCATION_HIDEABLE_MILESTONES = ['VCO'] as const
export type RelocationHideableMilestone = (typeof RELOCATION_HIDEABLE_MILESTONES)[number]

export type RelocationMilestoneState = {
  etat: 'realise' | 'planifie' | 'absent'
  date: string | null
}

export type RelocationConfig = {
  dateSources: Partial<Record<RelocationDateColumn, RelocationDateSource>>
  buckets: readonly string[]
  actions: ModuleActions
  tags: readonly string[]
  senderEmail?: string | null
}

export const DEFAULT_RELOCATION_CONFIG: RelocationConfig = {
  dateSources: {},
  buckets: [],
  actions: {
    dossier: [
      'Planifier la visite-conseil',
      'Planifier l’état des lieux de sortie',
      'Relancer le prestataire travaux',
      'Relancer le réservataire',
      'Contacter un candidat',
      'Planifier une visite',
      'Inscrire en CALEOL',
      'Planifier la signature du bail',
      'Planifier l’état des lieux d’entrée'
    ],
    lot: []
  },
  tags: ['Prioritaire', 'Sinistre', 'Attente diagnostic', 'Litige sortant', 'Logement encombré'],
  senderEmail: null
}

export type RelocationThresholdPair = {
  warning: number
  critical: number
}

export type RelocationUiSettings = {
  hiddenMilestones: RelocationHideableMilestone[]
  timelineDateFormat: TimelineDateFormat
  vacancyThresholds: {
    days: RelocationThresholdPair
    lossEuros: RelocationThresholdPair
  }
}

export const DEFAULT_RELOCATION_UI_SETTINGS: RelocationUiSettings = {
  hiddenMilestones: [],
  timelineDateFormat: 'dd/mm',
  vacancyThresholds: {
    days: { warning: 15, critical: 30 },
    lossEuros: { warning: 400, critical: 1000 }
  }
}

// ---------------------------------------------------------------------------
// 2. Types HTTP `GET /relocation` (lignes métier snake_case, enveloppe camelCase)
// ---------------------------------------------------------------------------

export type RelocationApplication = {
  id_candidature: string
  noms_candidats: string | null
  emails_candidats: string | null
  telephones_candidats: string | null
  contingent_reservataire: string | null
  proposition_emise_le: string
  proposition_expire_le: string | null
  visite_logement_prevue_le: string | null
  visite_logement_realisee_le: string | null
  acceptation_candidat_le: string | null
  refus_candidat_le: string | null
  inscription_caleol_le: string | null
  seance_caleol_prevue_le: string | null
  seance_caleol_tenue_le: string | null
  decision_caleol: string | null
  rang_caleol: number | null
}

export type RelocationWorkOrder = {
  id_bon_travaux: string
  nom_prestataire: string | null
  prestations: string | null
  montant_engage_ht_en_euros: number | null
  montant_facture_ht_en_euros: number | null
  bon_emis_le: string
  debut_travaux_prevu_le: string | null
  fin_travaux_prevue_le: string | null
  debut_travaux_reel_le: string | null
  fin_travaux_reelle_le: string | null
  facturation_soldee_le: string | null
  corps_etat?: string[]
  acte?: string[]
  lieu?: string[]
  espaces?: string[]
  signaux?: string[]
  sous_domaines_carl?: string[]
}

export type RelocationOutgoingLease = {
  id_bail: string
  id_client: string
  noms_titulaires: string | null
  emails_titulaires: string | null
  telephones_titulaires: string | null
  fin_juridique_bail_le: string | null
  liberation_physique_le: string | null
}

export type RelocationIncomingLease = {
  id_bail: string
  id_client: string
  id_candidature: string | null
  noms_titulaires: string | null
  emails_titulaires: string | null
  telephones_titulaires: string | null
  debut_bail_le: string
}

export type RelocationFacets = {
  commercialisation: string[]
  travaux: string[]
  disponibilite_du_logement_le: string[]
}

export type RelocationRotation = {
  id_dossier: string
  id_lot: string
  id_bail_occupant: string | null
  statut_patrimonial: string | null
  statut: RelocationStatus
  etape: string | null
  derniere_activite: string | null
  referents: string[]
  etiquettes: string[]
  code_commune_insee: string | null
  nom_commune: string | null
  batiment: string | null
  residence: string | null
  entree: string | null
  numero_etage: number | null
  adresse_voie: string | null
  gestion_hierarchie: string | null
  nature_du_lot: string
  nombre_de_pieces: number | null
  surface_en_m2: number | null
  mode_financement: string | null
  loyer_mensuel_hors_charges_en_euros: number | null
  charges_mensuelles_en_euros: number | null
  classe_dpe: string | null
  dpe_realise_le: string | null
  annee_construction: number | null
  est_en_qpv: boolean | null
  est_avec_ascenseur: boolean | null
  accessibilite: string | null
  id_rpls: string | null
  id_bail: string | null
  locataire_sortant: string | null
  locataire_entrant: string | null
  debut_bail_le: string | null
  bail_sortant: RelocationOutgoingLease | null
  bail_entrant: RelocationIncomingLease | null
  jours_de_vacance: number | null
  perte_vacance_en_euros: number | null
  montant_travaux_ht_en_euros: number | null
  montant_travaux_ht_par_m2: number | null
  duree_travaux_en_jours: number | null
  disponibilite_calculee_le: string | null
  disponibilite_manuelle_le: string | null
  disponibilite_du_logement_le: string | null
  jours_conflit_entree: number | null
  candidatures: RelocationApplication[]
  travaux: RelocationWorkOrder[]
  jalons: Record<RelocationMilestoneCode, RelocationMilestoneState>
  facettes: RelocationFacets
  [extra: `extra_${string}`]: unknown
}

export type RelocationResponse = {
  today: string
  missingTables: Array<'patrimoine' | 'baux'>
  rotations: RelocationRotation[]
}

// ---------------------------------------------------------------------------
// 3. Validation de la configuration organisme (`settings['relocation']`)
// ---------------------------------------------------------------------------

const ALLOWED_CONFIG_KEYS = new Set(['dateSources', 'buckets', 'actions', 'tags', 'senderEmail'])
const EMAIL_ADDRESS_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/

function parseUniqueStringArray(value: unknown, label: string, allowEmpty: boolean): string[] {
  if (!Array.isArray(value)) throw new Error(`${label} doit être un tableau.`)
  if (!allowEmpty && value.length === 0) throw new Error(`${label} requis.`)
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

export function parseRelocationConfig(raw: unknown): RelocationConfig {
  if (raw == null || typeof raw !== 'object' || Array.isArray(raw)) {
    throw new Error('relocation doit être un objet JSON.')
  }
  const record = raw as Record<string, unknown>
  for (const key of Object.keys(record)) {
    if (!ALLOWED_CONFIG_KEYS.has(key)) {
      throw new Error(`relocation.${key} : clé inconnue.`)
    }
  }

  const dateSources: Partial<Record<RelocationDateColumn, RelocationDateSource>> = {}
  if (record['dateSources'] !== undefined) {
    const rawSources = record['dateSources']
    if (rawSources == null || typeof rawSources !== 'object' || Array.isArray(rawSources)) {
      throw new Error('relocation.dateSources doit être un objet.')
    }
    for (const [col, source] of Object.entries(rawSources as Record<string, unknown>)) {
      if (!isRelocationDateColumn(col)) {
        throw new Error(`relocation.dateSources.${col} : colonne non autorisée.`)
      }
      if (source !== 'erp' && source !== 'pierre') {
        throw new Error(`relocation.dateSources.${col} doit être "erp" ou "pierre".`)
      }
      dateSources[col] = source
    }
  }

  const actions =
    record['actions'] !== undefined
      ? parseModuleActions(record['actions'], 'relocation')
      : DEFAULT_RELOCATION_CONFIG.actions

  const buckets =
    record['buckets'] !== undefined
      ? parseUniqueStringArray(record['buckets'], 'relocation.buckets', true)
      : [...DEFAULT_RELOCATION_CONFIG.buckets]

  const tags =
    record['tags'] !== undefined
      ? parseUniqueStringArray(record['tags'], 'relocation.tags', true)
      : [...DEFAULT_RELOCATION_CONFIG.tags]

  let senderEmail: string | null = null
  if (record['senderEmail'] !== undefined && record['senderEmail'] !== null) {
    if (typeof record['senderEmail'] !== 'string') {
      throw new Error('relocation.senderEmail invalide.')
    }
    const trimmed = record['senderEmail'].trim()
    if (trimmed) {
      if (!EMAIL_ADDRESS_RE.test(trimmed)) {
        throw new Error('relocation.senderEmail invalide.')
      }
      senderEmail = trimmed
    }
  }

  return {
    dateSources,
    buckets,
    actions,
    tags,
    senderEmail
  }
}

export const DEFAULT_RELOCATION_BUCKET = 'En cours' as const

export function effectiveRelocationBuckets(buckets: readonly string[]): readonly string[] {
  return [
    DEFAULT_RELOCATION_BUCKET,
    ...buckets.filter((bucket) => bucket !== DEFAULT_RELOCATION_BUCKET)
  ]
}

export function resolveRelocationBucket(
  stored: string | null | undefined,
  buckets: readonly string[]
): string {
  const effective = effectiveRelocationBuckets(buckets)
  const value = typeof stored === 'string' ? stored.trim() : ''
  if (value && effective.includes(value)) return value
  return DEFAULT_RELOCATION_BUCKET
}

// ---------------------------------------------------------------------------
// 4. Clé de rotation (`<id_lot>::<id_bail|initial>`)
// ---------------------------------------------------------------------------

export function rotationIdFor(idLot: string, outgoingLeaseId: string | null): string {
  return `${idLot}::${outgoingLeaseId ?? 'initial'}`
}

export function parseRelocationTargetRef(
  targetRef: string
): { id_lot: string; suffix: string } | null {
  const trimmed = targetRef.trim()
  const idx = trimmed.indexOf('::')
  if (idx <= 0 || trimmed.lastIndexOf('::') !== idx) return null
  const unitId = trimmed.slice(0, idx)
  const suffix = trimmed.slice(idx + 2)
  if (!unitId || !suffix || unitId !== unitId.trim() || suffix !== suffix.trim()) return null
  return { id_lot: unitId, suffix }
}

export function isRelocationTargetRef(targetRef: string): boolean {
  return parseRelocationTargetRef(targetRef) !== null
}

// ---------------------------------------------------------------------------
// 5. Fonctions pures métier (détection, rattachement, dates, indicateurs, facettes)
// ---------------------------------------------------------------------------

const MS_PER_DAY = 86_400_000

function civilDateToUtcMs(isoDate: string): number {
  const y = Number(isoDate.slice(0, 4))
  const m = Number(isoDate.slice(5, 7))
  const d = Number(isoDate.slice(8, 10))
  return Date.UTC(y, m - 1, d)
}

export function differenceInCalendarDays(later: string, earlier: string): number {
  return Math.round((civilDateToUtcMs(later) - civilDateToUtcMs(earlier)) / MS_PER_DAY)
}

export function isInCurrentRotation(
  date: string,
  outgoingLease: {
    debut_bail_le: string
    conge_recu_le?: string | null
  } | null,
  incomingLease: { debut_bail_le: string } | null
): boolean {
  const d = date.slice(0, 10)
  const afterOut =
    outgoingLease == null ||
    (outgoingLease.conge_recu_le
      ? d >= outgoingLease.conge_recu_le.slice(0, 10)
      : d > outgoingLease.debut_bail_le.slice(0, 10))
  const beforeIn = incomingLease == null || d <= incomingLease.debut_bail_le.slice(0, 10)
  return afterOut && beforeIn
}

export function resolveRelocationDate(
  column: RelocationDateColumn,
  config: RelocationConfig,
  erpValue: string | null,
  pierreValue: string | null
): string | null {
  return config.dateSources[column] === 'pierre' ? pierreValue : erpValue
}

export function classifyRotationStatus(input: {
  hasIncomingLease: boolean
  hasOccupantLease: boolean
}): RelocationStatus {
  if (input.hasIncomingLease) return 'bail_signe'
  if (!input.hasOccupantLease) return 'vacant'
  return 'en_preavis'
}

function compareNullableDesc(a: number | null, b: number | null): number {
  if (a === b) return 0
  if (a == null) return 1
  if (b == null) return -1
  return b - a
}

export function compareRelocationRotations(a: RelocationRotation, b: RelocationRotation): number {
  const daysDiff = compareNullableDesc(a.jours_de_vacance, b.jours_de_vacance)
  if (daysDiff !== 0) return daysDiff

  const lossDiff = compareNullableDesc(a.perte_vacance_en_euros, b.perte_vacance_en_euros)
  if (lossDiff !== 0) return lossDiff

  return asciiCompare(a.id_lot, b.id_lot)
}

// ---------------------------------------------------------------------------
// 6. Table de vérité native : candidatures, travaux, 6 jalons & facettes
// ---------------------------------------------------------------------------

export type ApplicationKind = 'attribuee' | 'active' | 'close'

function isApplicationAttributed(
  c: Pick<RelocationApplication, 'id_candidature' | 'decision_caleol'>,
  incomingLeaseCandidatureId: string | null
): boolean {
  return (
    c.decision_caleol === 'attribue' ||
    c.decision_caleol === 'attribue_sous_reserve' ||
    (incomingLeaseCandidatureId != null && incomingLeaseCandidatureId === c.id_candidature)
  )
}

export function classifyApplication(
  c: Pick<
    RelocationApplication,
    'id_candidature' | 'decision_caleol' | 'refus_candidat_le' | 'proposition_expire_le'
  >,
  today: string,
  incomingLeaseCandidatureId: string | null
): ApplicationKind {
  if (isApplicationAttributed(c, incomingLeaseCandidatureId)) return 'attribuee'
  if (
    c.refus_candidat_le != null ||
    c.decision_caleol === 'non_attribue' ||
    c.decision_caleol === 'rejete_irrecevable' ||
    (c.proposition_expire_le != null && c.proposition_expire_le.slice(0, 10) < today)
  ) {
    return 'close'
  }
  return 'active'
}

export function isApplicationVisited(
  c: Pick<RelocationApplication, 'visite_logement_realisee_le'>
): boolean {
  return c.visite_logement_realisee_le != null
}

const APPLICATION_GROUP_RANK: Record<ApplicationKind, number> = {
  attribuee: 0,
  active: 1,
  close: 2
}

export function sortApplications<T extends RelocationApplication>(
  apps: readonly T[],
  today: string,
  incomingLeaseCandidatureId: string | null
): T[] {
  return [...apps].toSorted((a, b) => {
    const groupDiff =
      APPLICATION_GROUP_RANK[classifyApplication(a, today, incomingLeaseCandidatureId)] -
      APPLICATION_GROUP_RANK[classifyApplication(b, today, incomingLeaseCandidatureId)]
    if (groupDiff !== 0) return groupDiff
    const visitedDiff = Number(isApplicationVisited(a)) - Number(isApplicationVisited(b))
    if (visitedDiff !== 0) return visitedDiff
    return (
      asciiCompare(a.proposition_emise_le, b.proposition_emise_le) ||
      asciiCompare(a.id_candidature, b.id_candidature)
    )
  })
}

export type WorkOrderKind = 'termine' | 'en_retard' | 'en_cours' | 'en_attente'

export function classifyWorkOrder(
  t: Pick<
    RelocationWorkOrder,
    | 'fin_travaux_reelle_le'
    | 'facturation_soldee_le'
    | 'fin_travaux_prevue_le'
    | 'debut_travaux_reel_le'
  >,
  today: string
): WorkOrderKind {
  if (t.fin_travaux_reelle_le != null || t.facturation_soldee_le != null) return 'termine'
  if (t.fin_travaux_prevue_le != null && t.fin_travaux_prevue_le.slice(0, 10) < today) {
    return 'en_retard'
  }
  if (t.debut_travaux_reel_le != null) return 'en_cours'
  return 'en_attente'
}

export function sortWorkOrders<T extends RelocationWorkOrder>(orders: readonly T[]): T[] {
  return [...orders].toSorted(
    (a, b) =>
      asciiCompare(
        a.debut_travaux_prevu_le ?? a.bon_emis_le,
        b.debut_travaux_prevu_le ?? b.bon_emis_le
      ) || asciiCompare(a.id_bon_travaux, b.id_bon_travaux)
  )
}

export function workOrderTitle(
  t: Pick<RelocationWorkOrder, 'corps_etat' | 'nom_prestataire' | 'id_bon_travaux'>
): string {
  const marioTrades = (t.corps_etat ?? []).map(formatMarioValue).filter(Boolean)
  if (marioTrades.length > 0) return marioTrades.join(' · ')
  return t.nom_prestataire ?? t.id_bon_travaux
}

function minDate(values: readonly (string | null | undefined)[]): string | null {
  let min: string | null = null
  for (const val of values) {
    if (!val) continue
    if (min === null || val < min) min = val
  }
  return min
}

export function computeRelocationMilestones(input: {
  resolvedDates: Record<RelocationDateColumn, string | null>
  candidatures: readonly RelocationApplication[]
  b_in: Pick<RelocationIncomingLease, 'id_candidature' | 'debut_bail_le'> | null
  today: string
}): Record<RelocationMilestoneCode, RelocationMilestoneState> {
  const { resolvedDates, candidatures, b_in: incomingLease, today } = input
  const inCandId = incomingLease?.id_candidature ?? null

  const classified = candidatures.map((c) => ({
    c,
    kind: classifyApplication(c, today, inCandId)
  }))

  const vc: RelocationMilestoneState = resolvedDates.pre_etat_des_lieux_sortie_realise_le
    ? {
        etat: 'realise',
        date: resolvedDates.pre_etat_des_lieux_sortie_realise_le
      }
    : resolvedDates.pre_etat_des_lieux_sortie_prevu_le
      ? {
          etat: 'planifie',
          date: resolvedDates.pre_etat_des_lieux_sortie_prevu_le
        }
      : { etat: 'absent', date: null }

  const edls: RelocationMilestoneState = resolvedDates.etat_des_lieux_sortie_realise_le
    ? {
        etat: 'realise',
        date: resolvedDates.etat_des_lieux_sortie_realise_le
      }
    : resolvedDates.etat_des_lieux_sortie_prevu_le
      ? {
          etat: 'planifie',
          date: resolvedDates.etat_des_lieux_sortie_prevu_le
        }
      : { etat: 'absent', date: null }

  const insDate = minDate(
    classified
      .filter((entry) => entry.kind !== 'close')
      .map((entry) => entry.c.inscription_caleol_le)
  )
  const ins: RelocationMilestoneState = insDate
    ? { etat: 'realise', date: insDate }
    : { etat: 'absent', date: null }

  const attributed = classified.filter((entry) => entry.kind === 'attribuee')
  let cal: RelocationMilestoneState
  if (attributed.length > 0 || incomingLease != null) {
    const calDate = minDate(
      attributed.map((entry) => entry.c.seance_caleol_tenue_le ?? entry.c.seance_caleol_prevue_le)
    )
    cal = { etat: 'realise', date: calDate }
  } else {
    const plannedCalDate = minDate(
      classified
        .filter(
          (entry) =>
            entry.kind === 'active' &&
            (entry.c.seance_caleol_prevue_le != null || entry.c.inscription_caleol_le != null)
        )
        .map((entry) => entry.c.seance_caleol_prevue_le ?? entry.c.inscription_caleol_le)
    )
    cal = plannedCalDate
      ? { etat: 'planifie', date: plannedCalDate }
      : { etat: 'absent', date: null }
  }

  const sig: RelocationMilestoneState = resolvedDates.signature_bail_le
    ? { etat: 'realise', date: resolvedDates.signature_bail_le }
    : incomingLease != null
      ? { etat: 'realise', date: incomingLease.debut_bail_le }
      : { etat: 'absent', date: null }

  return { VCO: vc, ELS: edls, INS: ins, CAL: cal, SIG: sig }
}

const MILESTONE_PENDING_FACET: Record<RelocationMilestoneCode, string> = {
  VCO: 'Visite-conseil à faire',
  ELS: 'EDL sortie à faire',
  INS: 'Inscription CALEOL à faire',
  CAL: 'CALEOL en attente',
  SIG: 'Signature bail à faire'
}

export function computeRelocationFacets(input: {
  candidatures: readonly RelocationApplication[]
  travaux: readonly RelocationWorkOrder[]
  jalons: Record<RelocationMilestoneCode, RelocationMilestoneState>
  disponibilite_du_logement_le: string | null
  disponibilite_manuelle_le: string | null
  jours_conflit_entree: number | null
  today: string
  incomingLeaseCandidatureId: string | null
}): RelocationFacets {
  const {
    candidatures,
    travaux,
    jalons,
    disponibilite_du_logement_le: unitAvailabilityOn,
    disponibilite_manuelle_le: manualAvailabilityOn,
    jours_conflit_entree: entryConflictDays,
    today,
    incomingLeaseCandidatureId
  } = input

  const appFacets: string[] = []
  let attributedCount = 0
  let activeCount = 0
  for (const c of candidatures) {
    const kind = classifyApplication(c, today, incomingLeaseCandidatureId)
    if (kind === 'attribuee') attributedCount += 1
    else if (kind === 'active') activeCount += 1
  }
  if (jalons.SIG.etat === 'realise') appFacets.push('Bail signé')
  if (attributedCount > 0) appFacets.push('Attribuée')
  if (activeCount > 0) appFacets.push('En cours')
  if (candidatures.length > 0 && attributedCount === 0 && activeCount === 0) {
    appFacets.push('Refus uniquement')
  }
  if (attributedCount === 0 && activeCount === 0) appFacets.push('Aucune active')
  for (const code of RELOCATION_ATTR_MILESTONES) {
    if (jalons[code].etat !== 'realise') {
      appFacets.push(MILESTONE_PENDING_FACET[code])
    }
  }

  const workFacets: string[] = []
  for (const code of RELOCATION_TECH_MILESTONES) {
    if (jalons[code].etat !== 'realise') {
      workFacets.push(MILESTONE_PENDING_FACET[code])
    }
  }
  if (travaux.length === 0) {
    workFacets.push('Sans travaux')
  } else {
    let overdue = 0
    let running = 0
    let pending = 0
    let done = 0
    for (const wo of travaux) {
      const kind = classifyWorkOrder(wo, today)
      if (kind === 'en_retard') overdue += 1
      else if (kind === 'en_cours') running += 1
      else if (kind === 'en_attente') pending += 1
      else done += 1
    }
    if (overdue > 0) workFacets.push('En retard')
    if (running > 0) workFacets.push('En cours')
    if (pending > 0) workFacets.push('En attente')
    if (done === travaux.length) workFacets.push('Terminés')
  }

  const availFacets: string[] = []
  if (entryConflictDays != null) {
    availFacets.push('Conflit entrée')
    workFacets.push('Conflit entrée')
  }
  if (manualAvailabilityOn != null) {
    availFacets.push('Saisie manuelle')
    workFacets.push('Saisie manuelle')
  }
  if (unitAvailabilityOn == null) availFacets.push('Sans date')

  return {
    commercialisation: appFacets,
    travaux: workFacets,
    disponibilite_du_logement_le: availFacets
  }
}

export function computeRelocationIndicators(input: {
  today: string
  b_out: Pick<RelocationOutgoingLease, 'fin_juridique_bail_le' | 'liberation_physique_le'> | null
  b_in: Pick<RelocationIncomingLease, 'debut_bail_le'> | null
  loyer_mensuel_hors_charges_en_euros: number | null
  charges_mensuelles_en_euros: number | null
  surface_en_m2: number | null
  travaux: readonly RelocationWorkOrder[]
  disponibilite_manuelle_le: string | null
}): {
  jours_de_vacance: number | null
  perte_vacance_en_euros: number | null
  montant_travaux_ht_en_euros: number | null
  montant_travaux_ht_par_m2: number | null
  duree_travaux_en_jours: number | null
  disponibilite_calculee_le: string | null
  disponibilite_du_logement_le: string | null
  jours_conflit_entree: number | null
} {
  const {
    today,
    b_out: outgoingLease,
    b_in: incomingLease,
    loyer_mensuel_hors_charges_en_euros: monthlyRentExclCharges,
    charges_mensuelles_en_euros: monthlyCharges,
    surface_en_m2: areaSqm,
    travaux,
    disponibilite_manuelle_le: manualAvailabilityOn
  } = input

  const liberationRef = outgoingLease
    ? (outgoingLease.liberation_physique_le ?? outgoingLease.fin_juridique_bail_le)
    : null
  const vacancyDays = liberationRef ? differenceInCalendarDays(today, liberationRef) : null

  const monthlyRentCc =
    monthlyRentExclCharges != null ? monthlyRentExclCharges + (monthlyCharges ?? 0) : null
  const vacancyLossEuros =
    vacancyDays != null && vacancyDays > 0 && monthlyRentCc != null && monthlyRentCc > 0
      ? Math.floor((vacancyDays / 30) * monthlyRentCc)
      : null

  let hasWorkAmount = false
  let workTotal = 0
  let computedAvailabilityOn: string | null = null
  for (const t of travaux) {
    const amount = t.montant_facture_ht_en_euros ?? t.montant_engage_ht_en_euros
    if (amount != null && Number.isFinite(amount)) {
      hasWorkAmount = true
      workTotal += amount
    }
    if (
      t.fin_travaux_prevue_le &&
      (computedAvailabilityOn === null || t.fin_travaux_prevue_le > computedAvailabilityOn)
    ) {
      computedAvailabilityOn = t.fin_travaux_prevue_le
    }
  }
  const workAmountExclTaxEuros = travaux.length > 0 && hasWorkAmount ? Math.floor(workTotal) : null
  const workAmountPerSqm =
    workAmountExclTaxEuros != null && areaSqm != null && areaSqm > 0
      ? Math.round(workAmountExclTaxEuros / areaSqm)
      : null

  const unitAvailabilityOn = manualAvailabilityOn ?? computedAvailabilityOn
  const workDurationDays =
    unitAvailabilityOn && liberationRef
      ? Math.max(0, differenceInCalendarDays(unitAvailabilityOn, liberationRef))
      : null
  const entryConflictDays =
    incomingLease &&
    unitAvailabilityOn &&
    unitAvailabilityOn.slice(0, 10) > incomingLease.debut_bail_le.slice(0, 10)
      ? differenceInCalendarDays(unitAvailabilityOn, incomingLease.debut_bail_le)
      : null

  return {
    jours_de_vacance: vacancyDays,
    perte_vacance_en_euros: vacancyLossEuros,
    montant_travaux_ht_en_euros: workAmountExclTaxEuros,
    montant_travaux_ht_par_m2: workAmountPerSqm,
    duree_travaux_en_jours: workDurationDays,
    disponibilite_calculee_le: computedAvailabilityOn,
    disponibilite_du_logement_le: unitAvailabilityOn,
    jours_conflit_entree: entryConflictDays
  }
}
