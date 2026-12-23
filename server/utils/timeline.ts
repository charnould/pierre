import type { Database } from 'bun:sqlite'

import { type ActivityModule, activityTimestamp } from '../../shared/activities'
import {
  coreDataContractForFilename,
  DATASTORE_TABLES,
  parseCoreMeta
} from '../../shared/core-data'
import { computeLeaseStatus } from '../../shared/lease-status'
import { isPiiColumn } from '../../shared/pii'
import { parseRelocationConfig, RELOCATION_DATE_COLUMNS } from '../../shared/relocation'
import type {
  LeaseStatus,
  RelatedLease,
  TimelineAlert,
  TimelineAnchor,
  TimelineCaseTracking,
  TimelineDeadline,
  TimelineEvent,
  TimelineFinances,
  TimelineLease,
  TimelineLot,
  TimelineMonthlyEvolution,
  TimelineOpenApplication,
  TimelineOpenClaim,
  TimelineOpenCommunication,
  TimelineOpenTask,
  TimelineOpenWorkOrder,
  TimelinePaymentMarker,
  TimelineResponse
} from '../../shared/timeline'
import { FIELDS as CARL_FIELDS } from './carl'
import { readOttoCoreMetaBytesInDb } from './knowledge/knowledge-sources'
import { FIELDS as MARIO_FIELDS } from './mario'
import { parseQualificationOutput } from './qualify-model'
import { queryLotRotationLeaseIds } from './relocation/sql'

export const MAX_TIMELINE_EVENTS = 2_000

const RECENT_COMM_DAYS = 30
const RECENT_REJECT_DAYS = 60
const INSURANCE_HORIZON_DAYS = 60
const INSURANCE_ALERT_DAYS = 40
const MORATORIUM_ALERT_DAYS = 30
const INBOUND_EXCERPT_MAX = 200

export type TimelineOptions = {
  anchor: TimelineAnchor
  includeLedger?: boolean
  allowedModules?: ReadonlySet<ActivityModule>
  asOf?: string
  /** Optional `YYYY-MM-DD` lower bound applied ONLY to `evenements[]`. */
  since?: string
  /** Desktop session only: attaches `id_activite` to activity events and open tasks. */
  includeDesktopMeta?: boolean
}

type SqlRow = Record<string, unknown>

type ActivityTimelineRow = {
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
}

type RankedEvent = {
  event: TimelineEvent
  order: number
}

// ---------------------------------------------------------------------------
// 1. Declarative Core Data HLM v1.0 mappings (zero renaming, zero PII)
// ---------------------------------------------------------------------------

const LEASE_OBSERVED_DATES: ReadonlyArray<
  readonly [column: string, type: string, payloadFields?: readonly string[]]
> = [
  ['signature_bail_le', 'bail.signe', ['id_lot_principal', 'id_candidature', 'type_titulaire']],
  ['debut_bail_le', 'bail.debut'],
  ['etat_des_lieux_entree_realise_le', 'bail.etat_des_lieux_entree'],
  ['conge_recu_le', 'bail.conge_recu', ['motif_fin_bail']],
  ['pre_etat_des_lieux_sortie_realise_le', 'bail.pre_etat_des_lieux_sortie'],
  ['etat_des_lieux_sortie_realise_le', 'bail.etat_des_lieux_sortie'],
  ['fin_juridique_bail_le', 'bail.fin_juridique', ['motif_fin_bail']],
  ['liberation_physique_le', 'bail.liberation_physique', ['motif_fin_bail']]
]

const LEASE_SCHEDULED_PAIRS: ReadonlyArray<readonly [scheduled: string, observed: string]> = [
  ['etat_des_lieux_entree_prevu_le', 'etat_des_lieux_entree_realise_le'],
  ['pre_etat_des_lieux_sortie_prevu_le', 'pre_etat_des_lieux_sortie_realise_le'],
  ['etat_des_lieux_sortie_prevu_le', 'etat_des_lieux_sortie_realise_le']
]

const LEDGER_CATEGORY_EVENT_TYPES: Readonly<Record<string, string>> = {
  rejet_paiement: 'compte.rejet_paiement',
  frais: 'compte.frais',
  regularisation_charges: 'compte.regularisation_charges',
  reparations_locatives: 'compte.reparation_locative',
  materiel_recuperable: 'compte.reparation_locative',
  appel_depot_garantie: 'compte.depot_de_garantie',
  restitution_depot_garantie: 'compte.depot_de_garantie',
  effacement_dette: 'compte.effacement_dette',
  assurance_pour_compte: 'compte.assurance_pour_compte',
  remboursement_locataire: 'compte.remboursement_locataire',
  solde_initial: 'compte.solde_initial'
}

const LEDGER_JOURNAL_CATEGORIES = Object.keys(LEDGER_CATEGORY_EVENT_TYPES)

const CARL_FIELD_SET = new Set<string>(CARL_FIELDS)
const CARL_OMIT = new Set<string>(['sans_objet'])
const MARIO_FIELD_SET = new Set<string>(MARIO_FIELDS)
const MULTILINE_LIST_FIELDS = new Set<string>([
  'motifs_refus_candidat',
  'prestations',
  'ids_lots_annexes'
])
const NUMERIC_FIELDS = new Set<string>([
  'rang_caleol',
  'numero_etage',
  'nombre_de_pieces',
  'surface_en_m2',
  'annee_construction',
  'loyer_mensuel_hors_charges_en_euros',
  'charges_mensuelles_en_euros',
  'montant_engage_ht_en_euros',
  'montant_facture_ht_en_euros',
  'montant_facture_ttc_en_euros'
])
const BOOLEAN_FIELDS = new Set<string>(['est_en_qpv', 'est_avec_ascenseur'])

const PATRIMOINE_LOT_FIELDS = [
  'id_lot',
  'ids_lots_annexes',
  'nature_du_lot',
  'statut_patrimonial',
  'code_commune_insee',
  'code_departement',
  'residence',
  'batiment',
  'entree',
  'numero_etage',
  'nombre_de_pieces',
  'surface_en_m2',
  'annee_construction',
  'classe_dpe',
  'est_en_qpv',
  'est_avec_ascenseur',
  'accessibilite',
  'mode_financement',
  'gestion_hierarchie',
  'loyer_mensuel_hors_charges_en_euros',
  'charges_mensuelles_en_euros'
] as const

const CLAIM_EVENT_FIELDS = [
  'canal_entree',
  'service_en_charge_hierarchie',
  ...CARL_FIELDS,
  'message_initial'
] as const

const WORK_ORDER_EMIS_FIELDS = [
  'id_reclamation',
  'contexte_intervention',
  'nom_prestataire',
  'montant_engage_ht_en_euros',
  'prestations'
] as const

const LEDGER_EVENT_FIELDS = [
  'mois_concerne',
  'libelle_ecriture',
  'compte_comptable',
  'id_bon_travaux'
] as const

const quoteId = (column: string): string => `"${column.replaceAll('"', '""')}"`

const asciiCompare = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0)

const asText = (value: unknown): string | undefined => {
  if (typeof value === 'string') {
    const trimmed = value.trim()
    return trimmed.length > 0 ? trimmed : undefined
  }
  if (typeof value === 'number' && Number.isFinite(value)) return String(value)
  return undefined
}

const asNumber = (value: unknown): number | undefined => {
  if (typeof value === 'number' && Number.isFinite(value)) return value
  if (typeof value === 'string') {
    const trimmed = value.trim()
    if (!trimmed) return undefined
    const parsed = Number(trimmed)
    if (Number.isFinite(parsed)) return parsed
  }
  return undefined
}

const asBoolean = (value: unknown): boolean | undefined => {
  if (typeof value === 'boolean') return value
  if (typeof value === 'number') return value !== 0
  if (typeof value === 'string') {
    const lower = value.trim().toLowerCase()
    if (lower === '1' || lower === 'true' || lower === 'oui') return true
    if (lower === '0' || lower === 'false' || lower === 'non') return false
  }
  return undefined
}

const splitMultilineList = (value: unknown): string[] | undefined => {
  if (Array.isArray(value)) {
    const items = value.map(asText).filter((item): item is string => item !== undefined)
    return items.length > 0 ? items : undefined
  }
  if (typeof value !== 'string') return undefined
  const items = value
    .split('\n')
    .map((item) => item.trim())
    .filter(Boolean)
  return items.length > 0 ? items : undefined
}

const centsToEur = (cents: number): number => {
  const eur = Math.round(cents) / 100
  return eur === 0 ? 0 : eur
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  value !== null && typeof value === 'object' && !Array.isArray(value)

const addDays = (civilDate: string, days: number): string => {
  const year = Number(civilDate.slice(0, 4))
  const month = Number(civilDate.slice(5, 7))
  const day = Number(civilDate.slice(8, 10))
  const utc = new Date(Date.UTC(year, month - 1, day + days))
  return utc.toISOString().slice(0, 10)
}

const subtractDaysTimestamp = (utcTimestamp: string, days: number): string => {
  const ms = Date.parse(utcTimestamp)
  if (Number.isNaN(ms)) return `${addDays(utcTimestamp.slice(0, 10), -days)}T00:00:00Z`
  return new Date(ms - days * 86_400_000).toISOString().replace(/\.\d{3}Z$/, 'Z')
}

const truncateText = (text: string, maxLength: number): string => {
  const normalized = text.trim()
  if (normalized.length <= maxLength) return normalized
  return `${normalized.slice(0, maxLength - 1).trimEnd()}…`
}

const parseJsonStringArray = (raw: unknown): string[] | undefined => {
  if (Array.isArray(raw)) {
    const items = raw.map(asText).filter((item): item is string => item !== undefined)
    return items.length > 0 ? items : undefined
  }
  if (typeof raw !== 'string' || !raw.startsWith('[')) return undefined
  try {
    const parsed: unknown = JSON.parse(raw)
    if (!Array.isArray(parsed)) return undefined
    const items = parsed.map(asText).filter((item): item is string => item !== undefined)
    return items.length > 0 ? items : undefined
  } catch {
    return undefined
  }
}

const pickErpFields = (row: SqlRow, fields: readonly string[]): Record<string, unknown> => {
  const out: Record<string, unknown> = {}
  for (const field of fields) {
    if (isPiiColumn(field)) continue
    const raw = row[field]
    if (raw === null || raw === undefined) continue
    if (MARIO_FIELD_SET.has(field)) {
      const list = parseJsonStringArray(raw)
      if (list) out[field] = list
      continue
    }
    if (MULTILINE_LIST_FIELDS.has(field)) {
      const list = splitMultilineList(raw)
      if (list) out[field] = list
      continue
    }
    if (BOOLEAN_FIELDS.has(field)) {
      const bool = asBoolean(raw)
      if (bool !== undefined) out[field] = bool
      continue
    }
    if (NUMERIC_FIELDS.has(field)) {
      const num = asNumber(raw)
      if (num !== undefined) out[field] = num
      continue
    }
    const text = asText(raw)
    if (!text) continue
    if (CARL_FIELD_SET.has(field) && text === 'sans_objet') continue
    out[field] = text
  }
  return out
}

const selectExistingColumns = (
  available: ReadonlySet<string>,
  requested: Iterable<string>
): string[] => {
  const seen = new Set<string>()
  const columns: string[] = []
  for (const col of requested) {
    if (seen.has(col) || !available.has(col) || isPiiColumn(col)) continue
    seen.add(col)
    columns.push(col)
  }
  return columns
}

const tableColumns = (db: Database, table: string): Set<string> =>
  new Set(
    db
      .query<{ name: string }, []>(`PRAGMA table_info(${quoteId(table)})`)
      .all()
      .map((row) => row.name)
  )

const existingTables = (db: Database): Set<string> =>
  new Set(
    db
      .query<{ name: string }, []>("SELECT name FROM sqlite_master WHERE type IN ('table', 'view')")
      .all()
      .map((row) => row.name)
  )

const parseJsonObject = (raw: string | null): Record<string, unknown> => {
  if (!raw) return {}
  try {
    const parsed: unknown = JSON.parse(raw)
    return isRecord(parsed) ? parsed : {}
  } catch {
    return {}
  }
}

const compactObject = (input: Record<string, unknown>): Record<string, unknown> => {
  const out: Record<string, unknown> = {}
  for (const [key, value] of Object.entries(input)) {
    if (value === null || value === undefined || value === '') continue
    if (Array.isArray(value)) {
      if (value.length === 0) continue
      out[key] = value
      continue
    }
    if (isRecord(value)) {
      const nested = compactObject(value)
      if (Object.keys(nested).length > 0) out[key] = nested
      continue
    }
    out[key] = value
  }
  return out
}

// ---------------------------------------------------------------------------
// 2. Lease status helpers & lot projection
// ---------------------------------------------------------------------------

const EMPTY_MASK_SET: ReadonlySet<string> = new Set()

const readManualRelocationDateSet = (
  db: Database,
  presentTables: ReadonlySet<string>
): Set<string> => {
  const set = new Set<string>()
  if (!presentTables.has('settings')) return set
  const row = db
    .query<{ value: Uint8Array }, []>("SELECT value FROM settings WHERE key = 'relocation' LIMIT 1")
    .get()
  if (!row?.value) return set
  try {
    const parsed = parseRelocationConfig(JSON.parse(new TextDecoder().decode(row.value)))
    for (const col of RELOCATION_DATE_COLUMNS) {
      if (parsed.dateSources[col] === 'pierre') set.add(col)
    }
  } catch {
    // ignore invalid config; ERP stays default source
  }
  return set
}

const leasePriority = (status: LeaseStatus): number => {
  if (status === 'actif' || status === 'en_preavis' || status === 'occupant_sans_droit_ni_titre') {
    return 0
  }
  if (status === 'a_venir') return 1
  return 2
}

const findOccupantLeaseIds = (
  db: Database,
  patrimoineCols: ReadonlySet<string>,
  leaseIds: readonly string[]
): Set<string> => {
  const occupied = new Set<string>()
  if (leaseIds.length === 0 || !patrimoineCols.has('id_bail_occupant')) return occupied
  const placeholders = leaseIds.map(() => '?').join(', ')
  const rows = db
    .query<{ id_bail_occupant: string }, string[]>(
      `SELECT "id_bail_occupant" FROM "patrimoine" WHERE "id_bail_occupant" IN (${placeholders})`
    )
    .all(...leaseIds)
  for (const row of rows) {
    if (row.id_bail_occupant) occupied.add(row.id_bail_occupant)
  }
  return occupied
}

const queryLotContext = (
  db: Database,
  patrimoineCols: ReadonlySet<string>,
  communesCols: ReadonlySet<string>,
  idLot: string
): TimelineLot | null => {
  if (!patrimoineCols.has('id_lot')) return null
  const selectCols = selectExistingColumns(patrimoineCols, PATRIMOINE_LOT_FIELDS)
  const row = db
    .query<SqlRow, [string]>(
      `SELECT ${selectCols.map(quoteId).join(', ')} FROM "patrimoine" WHERE "id_lot" = ? LIMIT 1`
    )
    .get(idLot)
  if (!row) return null

  const fields = pickErpFields(row, PATRIMOINE_LOT_FIELDS)
  const codeCommune = asText(row['code_commune_insee'])
  delete fields['code_commune_insee']

  if (codeCommune && communesCols.has('code_commune_insee')) {
    const communeSelect = selectExistingColumns(communesCols, ['nom_commune', 'code_departement'])
    if (communeSelect.length > 0) {
      const commune = db
        .query<SqlRow, [string]>(
          `SELECT ${communeSelect.map(quoteId).join(', ')} FROM "communes" WHERE "code_commune_insee" = ? LIMIT 1`
        )
        .get(codeCommune)
      if (commune) {
        const nomCommune = asText(commune['nom_commune'])
        const codeDept = asText(commune['code_departement'])
        if (nomCommune) fields['nom_commune'] = nomCommune
        if (codeDept && !fields['code_departement']) fields['code_departement'] = codeDept
      }
    }
  }

  return {
    id_lot: idLot,
    ...fields
  }
}

// ---------------------------------------------------------------------------
// 3. Ledger 1-pass SQL aggregates (`ecritures_locataires`)
// ---------------------------------------------------------------------------

const lastSixMonths = (asOfDate: string): [string, string, string, string, string, string] => {
  const year = Number(asOfDate.slice(0, 4))
  const month = Number(asOfDate.slice(5, 7))
  const months: string[] = []
  for (let offset = 5; offset >= 0; offset -= 1) {
    const total = year * 12 + (month - 1) - offset
    const y = Math.floor(total / 12)
    const m = (total % 12) + 1
    months.push(`${String(y).padStart(4, '0')}-${String(m).padStart(2, '0')}`)
  }
  return months as [string, string, string, string, string, string]
}

const CENTS_SQL = 'ROUND("variation_dette_ttc_en_euros" * 100)'

type LeaseLedgerAggregateRow = {
  total_count: number
  due_cents: number | null
  future_cents: number | null
  future_count: number | null
  prior_cents: number | null
  has_categories: number | null
  last_tenant_payment: string | null
  last_apl_payment: string | null
  [key: string]: number | string | null
}

const parsePaymentMarker = (raw: string | null): TimelinePaymentMarker | null => {
  if (!raw) return null
  const sep = raw.indexOf('|')
  if (sep <= 0) return null
  const date = raw.slice(0, sep)
  const cents = Number(raw.slice(sep + 1))
  if (!date || !Number.isFinite(cents)) return null
  return { date, variation_dette_en_euros: centsToEur(cents) }
}

const queryLeaseFinances = (
  db: Database,
  ecrituresCols: ReadonlySet<string>,
  idBail: string,
  asOfDate: string,
  monthlyRentCc: number | null
): TimelineFinances | null => {
  const months = lastSixMonths(asOfDate)
  const starts = months.map((m) => `${m}-01`) as [string, string, string, string, string, string]
  const hasCategoryCol = ecrituresCols.has('categorie_ecriture')

  const monthSelectParts: string[] = []
  const monthParams: string[] = []
  for (let i = 0; i < 6; i += 1) {
    const cond =
      i < 5
        ? `"exigible_le" >= ? AND "exigible_le" < ?`
        : `"exigible_le" >= ? AND "exigible_le" <= ?`
    const start = starts[i]!
    const end = i < 5 ? starts[i + 1]! : asOfDate
    monthSelectParts.push(
      `SUM(CASE WHEN ${cond} AND "variation_dette_ttc_en_euros" > 0 THEN ${CENTS_SQL} ELSE 0 END) AS m${i}_deb`,
      `SUM(CASE WHEN ${cond} AND "variation_dette_ttc_en_euros" < 0 THEN ${CENTS_SQL} ELSE 0 END) AS m${i}_cred`,
      `SUM(CASE WHEN ${cond} THEN ${CENTS_SQL} ELSE 0 END) AS m${i}_net`
    )
    monthParams.push(start, end, start, end, start, end)
    if (hasCategoryCol) {
      monthSelectParts.push(
        `SUM(CASE WHEN ${cond} AND "categorie_ecriture" = 'encaissement_locataire' THEN ${CENTS_SQL} ELSE 0 END) AS m${i}_loc`,
        `SUM(CASE WHEN ${cond} AND "categorie_ecriture" = 'caf_apl' THEN ${CENTS_SQL} ELSE 0 END) AS m${i}_apl`
      )
      monthParams.push(start, end, start, end)
    }
  }

  const categorySelectSql = hasCategoryCol
    ? `,
       SUM(CASE WHEN "categorie_ecriture" IS NOT NULL AND trim("categorie_ecriture") != '' THEN 1 ELSE 0 END) AS has_categories,
       MAX(CASE WHEN "exigible_le" <= ? AND "categorie_ecriture" = 'encaissement_locataire' THEN "exigible_le" || '|' || CAST(${CENTS_SQL} AS INTEGER) END) AS last_tenant_payment,
       MAX(CASE WHEN "exigible_le" <= ? AND "categorie_ecriture" = 'caf_apl' THEN "exigible_le" || '|' || CAST(${CENTS_SQL} AS INTEGER) END) AS last_apl_payment`
    : `,
       0 AS has_categories,
       NULL AS last_tenant_payment,
       NULL AS last_apl_payment`

  const params: string[] = [
    asOfDate,
    asOfDate,
    asOfDate,
    starts[0],
    ...monthParams,
    ...(hasCategoryCol ? [asOfDate, asOfDate] : []),
    idBail
  ]

  const row = db
    .query<LeaseLedgerAggregateRow, string[]>(
      `SELECT
         COUNT(*) AS total_count,
         SUM(CASE WHEN "exigible_le" <= ? THEN ${CENTS_SQL} ELSE 0 END) AS due_cents,
         SUM(CASE WHEN "exigible_le" > ? THEN ${CENTS_SQL} ELSE 0 END) AS future_cents,
         SUM(CASE WHEN "exigible_le" > ? AND "variation_dette_ttc_en_euros" IS NOT NULL THEN 1 ELSE 0 END) AS future_count,
         SUM(CASE WHEN "exigible_le" < ? THEN ${CENTS_SQL} ELSE 0 END) AS prior_cents,
         ${monthSelectParts.join(',\n         ')}
         ${categorySelectSql}
       FROM "ecritures_locataires"
       WHERE "id_bail" = ?
         AND "exigible_le" >= '0'
         AND "exigible_le" < ':'`
    )
    .get(...params)

  if (!row || row.total_count === 0) return null

  const hasCategories = (row.has_categories ?? 0) > 0
  let runningCents = row.prior_cents ?? 0
  const evolution_mensuelle: TimelineMonthlyEvolution[] = months.map((mois, index) => {
    const deb = Number(row[`m${index}_deb`] ?? 0)
    const cred = Number(row[`m${index}_cred`] ?? 0)
    const net = Number(row[`m${index}_net`] ?? 0)
    runningCents += net
    const entry: TimelineMonthlyEvolution = {
      mois,
      debits_en_euros: centsToEur(deb),
      credits_en_euros: centsToEur(cred),
      ...(hasCategories
        ? {
            dont_locataire_en_euros: centsToEur(Number(row[`m${index}_loc`] ?? 0)),
            dont_apl_en_euros: centsToEur(Number(row[`m${index}_apl`] ?? 0))
          }
        : {}),
      variation_en_euros: centsToEur(net),
      solde_en_euros: centsToEur(runningCents)
    }
    return entry
  })

  const solde = centsToEur(row.due_cents ?? 0)
  const futureCount = row.future_count ?? 0
  const equivalentMois =
    solde > 0 && monthlyRentCc && monthlyRentCc > 0
      ? Math.round((solde / monthlyRentCc) * 10) / 10
      : undefined

  return {
    solde_exigible_en_euros: solde,
    ...(futureCount > 0 ? { echeances_futures_en_euros: centsToEur(row.future_cents ?? 0) } : {}),
    ...(equivalentMois !== undefined ? { equivalent_mois_loyer: equivalentMois } : {}),
    ...(hasCategories
      ? {
          dernier_encaissement_locataire: parsePaymentMarker(row.last_tenant_payment),
          dernier_versement_apl: parsePaymentMarker(row.last_apl_payment)
        }
      : {}),
    evolution_mensuelle
  }
}

const queryRelatedBalances = (
  db: Database,
  relatedIds: readonly string[],
  asOfDate: string
): Map<string, number | null> => {
  const balances = new Map<string, number | null>()
  for (const id of relatedIds) balances.set(id, null)
  if (relatedIds.length === 0) return balances
  const placeholders = relatedIds.map(() => '?').join(', ')
  const rows = db
    .query<{ id_bail: string; row_count: number; due_cents: number | null }, string[]>(
      `SELECT "id_bail", COUNT(*) AS row_count, SUM(CASE WHEN "exigible_le" <= ? THEN ${CENTS_SQL} ELSE 0 END) AS due_cents
       FROM "ecritures_locataires"
       WHERE "id_bail" IN (${placeholders})
         AND "exigible_le" >= '0'
         AND "exigible_le" < ':'
       GROUP BY "id_bail"`
    )
    .all(asOfDate, ...relatedIds)
  for (const row of rows) {
    balances.set(row.id_bail, row.row_count > 0 ? centsToEur(row.due_cents ?? 0) : null)
  }
  return balances
}

// ---------------------------------------------------------------------------
// 4. Activity projection (17 public columns only — ZERO PII, ZERO technique)
// ---------------------------------------------------------------------------

const compactCaseFilePublicDetails = (
  row: ActivityTimelineRow,
  details: Record<string, unknown>,
  includeActiveFields: boolean
): Record<string, unknown> => {
  const { chronologie: _chronologie, historique_statuts: _history, ...rest } = details
  const cleaned = compactObject(rest)
  if (row.contenu?.trim()) {
    const diag = isRecord(cleaned['diagnostic']) ? { ...cleaned['diagnostic'] } : {}
    diag['observations_bailleur'] = row.contenu.trim()
    cleaned['diagnostic'] = diag
  }
  const history = Array.isArray(details['historique_statuts'])
    ? (details['historique_statuts'] as Array<{ statut?: string; date_heure?: string }>)
    : []
  const lastHistoryAt = history.at(-1)?.date_heure
  return {
    ...(includeActiveFields && row.statut ? { statut: row.statut } : {}),
    cree_le: history[0]?.date_heure ?? row.date_heure,
    ...(includeActiveFields && lastHistoryAt && lastHistoryAt !== row.date_heure
      ? { modifie_le: lastHistoryAt }
      : {}),
    ...cleaned
  }
}

const lastStatusTimestamp = (details: Record<string, unknown>): string | undefined => {
  const history = Array.isArray(details['historique_statuts'])
    ? (details['historique_statuts'] as Array<{ date_heure?: unknown }>)
    : []
  const last = history.at(-1)?.date_heure
  return typeof last === 'string' && last.length > 0 ? last : undefined
}

const assignThreadLabels = (rows: readonly ActivityTimelineRow[]): Map<number, string> => {
  const counts = new Map<number, number>()
  const ordered = [...rows].sort(
    (a, b) => asciiCompare(a.date_heure, b.date_heure) || a.id_activite - b.id_activite
  )
  for (const row of ordered) {
    if ((row.type === 'message_sortant' || row.type === 'message_entrant') && row.id_fil !== null) {
      counts.set(row.id_fil, (counts.get(row.id_fil) ?? 0) + 1)
    }
  }
  const labels = new Map<number, string>()
  let seq = 1
  for (const row of ordered) {
    if (
      (row.type === 'message_sortant' || row.type === 'message_entrant') &&
      row.id_fil !== null &&
      (counts.get(row.id_fil) ?? 0) >= 2 &&
      !labels.has(row.id_fil)
    ) {
      labels.set(row.id_fil, `F${seq}`)
      seq += 1
    }
  }
  return labels
}

const projectActivityRows = (input: {
  rows: readonly ActivityTimelineRow[]
  activeCaseFileRow: ActivityTimelineRow | null
  asOf: string
  asOfDate: string
  includeDesktopMeta: boolean
}): {
  events: RankedEvent[]
  openTasks: TimelineOpenTask[]
  openComms: TimelineOpenCommunication[]
  caseTrackingByKey: Map<string, TimelineCaseTracking>
  moratoriumEndDate?: string
} => {
  const { rows, activeCaseFileRow, asOf, asOfDate, includeDesktopMeta } = input
  const events: RankedEvent[] = []
  const openTasks: TimelineOpenTask[] = []
  const openComms: TimelineOpenCommunication[] = []
  const caseTrackingByKey = new Map<string, TimelineCaseTracking>()

  // Deduplicate activeCaseFileRow if already inside rows
  const allRows =
    activeCaseFileRow && !rows.some((r) => r.id_activite === activeCaseFileRow.id_activite)
      ? [...rows, activeCaseFileRow]
      : [...rows]

  const orderedAsc = [...allRows].sort(
    (a, b) => asciiCompare(a.date_heure, b.date_heure) || a.id_activite - b.id_activite
  )
  const threadLabels = assignThreadLabels(orderedAsc)
  const recentCutoff = subtractDaysTimestamp(asOf, RECENT_COMM_DAYS)

  // Track latest message timestamps per thread for unresolved-failure / unanswered-inbound detection
  const latestNonFailedOutboundByThread = new Map<number, string>()
  const latestOutboundByThread = new Map<number, string>()
  for (const row of orderedAsc) {
    if (row.type !== 'message_sortant' || row.id_fil === null) continue
    const prevOut = latestOutboundByThread.get(row.id_fil)
    if (!prevOut || row.date_heure > prevOut) {
      latestOutboundByThread.set(row.id_fil, row.date_heure)
    }
    if (row.statut !== 'echoue' && row.statut !== 'impossible') {
      const prevOk = latestNonFailedOutboundByThread.get(row.id_fil)
      if (!prevOk || row.date_heure > prevOk) {
        latestNonFailedOutboundByThread.set(row.id_fil, row.date_heure)
      }
    }
  }

  let moratoriumEndDate: string | undefined

  const emitCaseFileChronology = (
    row: ActivityTimelineRow,
    details: Record<string, unknown>
  ): void => {
    const chronologie = Array.isArray(details['chronologie'])
      ? (details['chronologie'] as Array<{
          realisee_le?: unknown
          libelle_action?: unknown
          commentaire?: unknown
        }>)
      : []
    for (const entry of chronologie) {
      const date = asText(entry.realisee_le)
      const action = asText(entry.libelle_action)
      if (!date || !action || date.slice(0, 10) > asOfDate) continue
      const commentaire = asText(entry.commentaire)
      events.push({
        order: row.id_activite,
        event: {
          date,
          type: 'dossier_impayes.action',
          module: row.module as ActivityModule,
          acteur: row.auteur,
          ref: row.id_dossier,
          action,
          ...(commentaire ? { commentaire } : {})
        }
      })
    }
  }

  for (const row of orderedAsc) {
    const details = parseJsonObject(row.details)
    const module = row.module as ActivityModule
    const desktopId = includeDesktopMeta ? { id_activite: row.id_activite } : {}

    if (row.type === 'changement') {
      // Reconstruct current case tracking (`etape`, `referents`, `etiquettes`) in chronological order
      if (row.objet === 'etape' || row.objet === 'referents' || row.objet === 'etiquettes') {
        const key = `${row.module}\0${row.id_dossier}`
        const current = caseTrackingByKey.get(key) ?? {}
        const apres = details['apres']
        if (row.objet === 'etape') {
          const val = asText(apres)
          if (val) current.etape = val
          else delete current.etape
        } else if (row.objet === 'referents') {
          const list = Array.isArray(apres)
            ? apres.filter((v): v is string => typeof v === 'string' && v.trim().length > 0)
            : []
          if (list.length > 0) current.referents = list
          else delete current.referents
        } else if (row.objet === 'etiquettes') {
          const list = Array.isArray(apres)
            ? apres.filter((v): v is string => typeof v === 'string' && v.trim().length > 0)
            : []
          if (list.length > 0) current.etiquettes = list
          else delete current.etiquettes
        }
        caseTrackingByKey.set(key, current)
      }

      events.push({
        order: row.id_activite,
        event: {
          date: row.date_heure,
          type: 'changement',
          module,
          acteur: row.auteur,
          ref: row.id_dossier,
          ...desktopId,
          ...(row.objet ? { objet: row.objet } : {}),
          avant: details['avant'] ?? null,
          apres: details['apres'] ?? null,
          ...(row.contenu ? { contenu: row.contenu } : {})
        }
      })
      continue
    }

    if (row.type === 'note') {
      if (row.statut === 'signale') continue
      events.push({
        order: row.id_activite,
        event: {
          date: row.date_heure,
          type: 'note',
          module,
          acteur: row.auteur,
          ref: row.id_dossier,
          ...desktopId,
          ...(row.contenu ? { contenu: row.contenu } : {})
        }
      })
      continue
    }

    if (row.type === 'tache') {
      const assignes = Array.isArray(details['assignes'])
        ? details['assignes'].filter((v): v is string => typeof v === 'string')
        : []
      if (row.statut === 'ouvert') {
        const overdue = row.echeance_le != null && row.echeance_le < asOfDate
        openTasks.push({
          ...desktopId,
          module,
          ref: row.id_dossier,
          objet: row.objet ?? '',
          assignes,
          cree_le: row.date_heure,
          ...(row.echeance_le ? { echeance_le: row.echeance_le } : {}),
          ...(overdue ? { en_retard: true } : {}),
          ...(row.contenu ? { contenu: row.contenu } : {})
        })
      } else {
        const eventType = row.statut === 'ignore' ? 'tache.ignore' : 'tache.termine'
        events.push({
          order: row.id_activite,
          event: {
            date: row.date_heure,
            type: eventType,
            module,
            acteur: row.auteur,
            ref: row.id_dossier,
            ...desktopId,
            ...(row.objet ? { objet: row.objet } : {}),
            ...(assignes.length > 0 ? { assignes } : {}),
            ...(row.echeance_le ? { echeance_le: row.echeance_le } : {}),
            ...(row.contenu ? { contenu: row.contenu } : {}),
            ...(typeof details['resultat'] === 'string' ? { resultat: details['resultat'] } : {}),
            ...(typeof details['motif'] === 'string' ? { motif: details['motif'] } : {})
          }
        })
      }
      continue
    }

    if (row.type === 'dossier_impayes') {
      emitCaseFileChronology(row, details)
      if (row.statut === 'brouillon' || row.statut === 'finalise') {
        const key = `${row.module}\0${row.id_dossier}`
        const current = caseTrackingByKey.get(key) ?? {}
        current.dossier = compactCaseFilePublicDetails(row, details, true)
        caseTrackingByKey.set(key, current)

        const bailPart = isRecord(details['bail']) ? details['bail'] : null
        if (bailPart && bailPart['situation_banque_de_france'] === 'moratoire') {
          const end = asText(bailPart['date_fin_moratoire'])
          if (end) moratoriumEndDate = end
        }
      } else {
        events.push({
          order: row.id_activite,
          event: {
            date: row.date_heure,
            type: 'dossier_impayes.cloture',
            module,
            acteur: row.auteur,
            ref: row.id_dossier,
            ...desktopId,
            ...compactCaseFilePublicDetails(row, details, false)
          }
        })
      }
      continue
    }

    if (row.type === 'message_sortant') {
      const fil = row.id_fil !== null ? threadLabels.get(row.id_fil) : undefined
      const statutLe = lastStatusTimestamp(details)
      const { historique_statuts: _history, ...publicDetails } = details

      if (row.statut === 'soumis' || row.statut === 'envoye') {
        openComms.push({
          etat: 'en_transit',
          date: row.date_heure,
          module,
          ref: row.id_dossier,
          ...(fil ? { fil } : {}),
          canal: row.canal ?? 'email',
          acteur: row.auteur,
          ...(typeof details['action'] === 'string' ? { action: details['action'] } : {})
        })
      } else if (
        (row.statut === 'echoue' || row.statut === 'impossible') &&
        row.date_heure >= recentCutoff
      ) {
        const laterResolved =
          row.id_fil !== null &&
          (latestNonFailedOutboundByThread.get(row.id_fil) ?? '') > row.date_heure
        if (!laterResolved) {
          openComms.push({
            etat: 'echoue_non_resolu',
            date: statutLe ?? row.date_heure,
            module,
            ref: row.id_dossier,
            ...(fil ? { fil } : {}),
            canal: row.canal ?? 'email',
            acteur: row.auteur,
            ...(typeof details['action'] === 'string' ? { action: details['action'] } : {}),
            ...(typeof details['motif_echec'] === 'string'
              ? { motif_echec: details['motif_echec'] }
              : {})
          })
        }
      }

      events.push({
        order: row.id_activite,
        event: {
          date: row.date_heure,
          type: 'message_sortant',
          module,
          ...(fil ? { fil } : {}),
          acteur: row.auteur,
          ref: row.id_dossier,
          ...desktopId,
          ...(row.canal ? { canal: row.canal } : {}),
          ...(row.statut ? { statut: row.statut } : {}),
          ...(statutLe ? { statut_le: statutLe } : {}),
          ...(row.objet ? { objet: row.objet } : {}),
          ...(row.contenu ? { contenu: row.contenu } : {}),
          ...compactObject(publicDetails)
        }
      })
      continue
    }

    if (row.type === 'message_entrant') {
      const fil = row.id_fil !== null ? threadLabels.get(row.id_fil) : undefined
      const isAutoReply = details['est_reponse_automatique'] === true
      if (!isAutoReply && row.date_heure >= recentCutoff) {
        const laterReply =
          row.id_fil !== null && (latestOutboundByThread.get(row.id_fil) ?? '') > row.date_heure
        if (!laterReply) {
          openComms.push({
            etat: 'entrant_sans_reponse',
            date: row.date_heure,
            module,
            ref: row.id_dossier,
            ...(fil ? { fil } : {}),
            canal: row.canal ?? 'email',
            acteur: row.auteur,
            ...(row.contenu ? { extrait: truncateText(row.contenu, INBOUND_EXCERPT_MAX) } : {})
          })
        }
      }

      events.push({
        order: row.id_activite,
        event: {
          date: row.date_heure,
          type: 'message_entrant',
          module,
          ...(fil ? { fil } : {}),
          acteur: row.auteur,
          ref: row.id_dossier,
          ...desktopId,
          ...(row.canal ? { canal: row.canal } : {}),
          ...(row.objet ? { objet: row.objet } : {}),
          ...(row.contenu ? { contenu: row.contenu } : {}),
          ...compactObject(details)
        }
      })
      continue
    }

    if (row.type === 'attestation_assurance') {
      events.push({
        order: row.id_activite,
        event: {
          date: row.date_heure,
          type: 'attestation_assurance',
          module,
          acteur: row.auteur,
          ref: row.id_dossier,
          ...desktopId,
          ...(row.statut ? { statut: row.statut } : {}),
          ...(row.objet ? { objet: row.objet } : {}),
          ...(row.contenu ? { contenu: row.contenu } : {}),
          ...compactObject(details)
        }
      })
      continue
    }

    // Other public activity types (collecte, campagne, automatisation)
    events.push({
      order: row.id_activite,
      event: {
        date: row.date_heure,
        type: row.type,
        module,
        acteur: row.auteur,
        ref: row.id_dossier,
        ...desktopId,
        ...(row.canal ? { canal: row.canal } : {}),
        ...(row.statut ? { statut: row.statut } : {}),
        ...(row.objet ? { objet: row.objet } : {}),
        ...(row.contenu ? { contenu: row.contenu } : {}),
        ...compactObject(details)
      }
    })
  }

  openTasks.sort(
    (a, b) =>
      asciiCompare(a.echeance_le ?? '9999-12-31', b.echeance_le ?? '9999-12-31') ||
      asciiCompare(a.cree_le, b.cree_le) ||
      asciiCompare(a.ref, b.ref)
  )
  openComms.sort((a, b) => asciiCompare(a.date, b.date) || asciiCompare(a.ref, b.ref))

  return { events, openTasks, openComms, caseTrackingByKey, moratoriumEndDate }
}

// ---------------------------------------------------------------------------
// 5. Client lease resolver & Core metadata freshness
// ---------------------------------------------------------------------------

export function resolveLeaseIdForClient(db: Database, rawIdClient: string): string | null {
  const idClient = rawIdClient.trim()
  if (!idClient) return null
  const bauxCols = tableColumns(db, 'baux')
  if (!bauxCols.has('id_client') || !bauxCols.has('id_bail')) return null
  const selectCols = selectExistingColumns(bauxCols, [
    'id_bail',
    'debut_bail_le',
    'conge_recu_le',
    'fin_juridique_bail_le',
    'liberation_physique_le'
  ])
  const rows = db
    .query<SqlRow, [string]>(
      `SELECT ${selectCols.map(quoteId).join(', ')} FROM "baux" WHERE "id_client" = ?`
    )
    .all(idClient)
  if (rows.length === 0) return null

  const asOfDate = activityTimestamp().slice(0, 10)
  const patCols = tableColumns(db, 'patrimoine')
  const occupied = findOccupantLeaseIds(
    db,
    patCols,
    rows.map((r) => asText(r['id_bail'])).filter((v): v is string => Boolean(v))
  )

  rows.sort((a, b) => {
    const idA = asText(a['id_bail']) ?? ''
    const idB = asText(b['id_bail']) ?? ''
    const statusA = computeLeaseStatus(
      {
        debut_bail_le: asText(a['debut_bail_le']),
        conge_recu_le: asText(a['conge_recu_le']),
        fin_juridique_bail_le: asText(a['fin_juridique_bail_le']),
        liberation_physique_le: asText(a['liberation_physique_le'])
      },
      asOfDate,
      occupied.has(idA)
    )
    const statusB = computeLeaseStatus(
      {
        debut_bail_le: asText(b['debut_bail_le']),
        conge_recu_le: asText(b['conge_recu_le']),
        fin_juridique_bail_le: asText(b['fin_juridique_bail_le']),
        liberation_physique_le: asText(b['liberation_physique_le'])
      },
      asOfDate,
      occupied.has(idB)
    )
    const rankDiff = leasePriority(statusA) - leasePriority(statusB)
    if (rankDiff !== 0) return rankDiff
    const debutDiff = asciiCompare(
      asText(b['debut_bail_le']) ?? '',
      asText(a['debut_bail_le']) ?? ''
    )
    if (debutDiff !== 0) return debutDiff
    return asciiCompare(idA, idB)
  })

  return asText(rows[0]?.['id_bail']) ?? null
}

const readErpFreshness = (
  db: Database,
  presentTables: ReadonlySet<string>
): { donnees_erp_au?: Record<string, string>; tables_absentes?: string[] } => {
  const absent = DATASTORE_TABLES.filter((table) => !presentTables.has(table))
  let donnees_erp_au: Record<string, string> | undefined
  if (presentTables.has('settings')) {
    const rawMeta = readOttoCoreMetaBytesInDb(db)
    if (rawMeta) {
      const parsed = parseCoreMeta(rawMeta)
      if (parsed.ok) {
        const out: Record<string, string> = {}
        for (const [filename, stamp] of Object.entries(parsed.meta.extractions)) {
          const contract = coreDataContractForFilename(filename)
          if (contract) out[contract.table] = stamp.slice(0, 10)
        }
        if (Object.keys(out).length > 0) donnees_erp_au = out
      }
    }
  }
  return {
    ...(donnees_erp_au ? { donnees_erp_au } : {}),
    ...(absent.length > 0 ? { tables_absentes: absent } : {})
  }
}

// ---------------------------------------------------------------------------
// 6. Main entry point (`getTimeline`)
// ---------------------------------------------------------------------------

const compareRankedEvents = (a: RankedEvent, b: RankedEvent): number =>
  asciiCompare(a.event.date, b.event.date) ||
  asciiCompare(a.event.type, b.event.type) ||
  asciiCompare(a.event.ref, b.event.ref) ||
  a.order - b.order

export function getTimeline(db: Database, options: TimelineOptions): TimelineResponse | null {
  const anchorId = options.anchor.id.trim()
  if (!anchorId) return null
  const anchor: TimelineAnchor = { type: options.anchor.type, id: anchorId }
  const asOf = options.asOf ?? activityTimestamp()
  const asOfDate = asOf.slice(0, 10)
  const includeLedger = options.includeLedger === true
  const includeDesktopMeta = options.includeDesktopMeta === true
  const allowedModules = options.allowedModules
  const since = options.since?.trim() || undefined

  const startedTx = !db.inTransaction
  if (startedTx) db.run('BEGIN DEFERRED')

  try {
    const present = existingTables(db)
    const { donnees_erp_au, tables_absentes } = readErpFreshness(db, present)

    const bauxCols = present.has('baux') ? tableColumns(db, 'baux') : new Set<string>()
    const patCols = present.has('patrimoine') ? tableColumns(db, 'patrimoine') : new Set<string>()
    const communesCols = present.has('communes') ? tableColumns(db, 'communes') : new Set<string>()
    const candCols = present.has('candidatures')
      ? tableColumns(db, 'candidatures')
      : new Set<string>()
    const recCols = present.has('reclamations')
      ? tableColumns(db, 'reclamations')
      : new Set<string>()
    const hasModelQuals = present.has('model_qualifications')
    const travauxCols = present.has('bons_travaux')
      ? tableColumns(db, 'bons_travaux')
      : new Set<string>()
    const ecrituresCols =
      includeLedger && present.has('ecritures_locataires')
        ? tableColumns(db, 'ecritures_locataires')
        : new Set<string>()
    const activitesCols = present.has('activites')
      ? tableColumns(db, 'activites')
      : new Set<string>()

    const bauxLeCols = [...bauxCols].filter((col) => col.endsWith('_le') && !isPiiColumn(col))
    const bauxSelectCols = selectExistingColumns(bauxCols, [
      'id_bail',
      'id_client',
      'id_lot_principal',
      'id_candidature',
      'type_titulaire',
      'motif_fin_bail',
      ...bauxLeCols
    ])

    // -----------------------------------------------------------------------
    // Step A — Resolve anchor target (`bail` | `reclamation` | `lot`)
    // -----------------------------------------------------------------------
    let leaseRow: SqlRow | null = null
    let relatedLeaseRows: SqlRow[] = []
    let lotAllLeases: SqlRow[] = []
    const currentRotationLeaseIds = new Set<string>()
    let targetLotId: string | null = null
    let targetClaimRow: SqlRow | null = null
    let lotModel: TimelineLot | null = null

    const fetchLeaseById = (id: string): SqlRow | null => {
      if (!bauxCols.has('id_bail')) return null
      return (
        db
          .query<SqlRow, [string]>(
            `SELECT ${bauxSelectCols.map(quoteId).join(', ')} FROM "baux" WHERE "id_bail" = ? LIMIT 1`
          )
          .get(id) ?? null
      )
    }

    const fetchRelatedLeasesByClient = (idClient: string, excludeBail: string): SqlRow[] => {
      if (!bauxCols.has('id_client')) return []
      const relCols = selectExistingColumns(bauxCols, [
        'id_bail',
        'id_lot_principal',
        'debut_bail_le',
        'conge_recu_le',
        'fin_juridique_bail_le',
        'liberation_physique_le',
        'motif_fin_bail'
      ])
      return db
        .query<SqlRow, [string, string]>(
          `SELECT ${relCols.map(quoteId).join(', ')}
           FROM "baux"
           WHERE "id_client" = ? AND "id_bail" != ?`
        )
        .all(idClient, excludeBail)
    }

    const fetchClaimById = (id: string): SqlRow | null => {
      if (!recCols.has('id_reclamation')) return null
      const baseCols = selectExistingColumns(recCols, [
        'id_reclamation',
        'id_bail',
        'id_lot',
        'id_client_declarant',
        'date_heure_creation',
        'date_heure_cloture',
        'canal_entree',
        'service_en_charge_hierarchie',
        'message_initial',
        ...(hasModelQuals ? [] : CARL_FIELDS)
      ])
      const selectSql = [
        ...baseCols.map((col) => `r.${quoteId(col)}`),
        ...(hasModelQuals ? ['q."output" AS "_carl_output"'] : [])
      ].join(', ')
      const carlJoin = hasModelQuals
        ? 'LEFT JOIN "model_qualifications" q ON q."model" = \'carl\' AND q."item_id" = r."id_reclamation"'
        : ''
      return (
        db
          .query<SqlRow, [string]>(
            `SELECT ${selectSql} FROM "reclamations" r ${carlJoin} WHERE r."id_reclamation" = ? LIMIT 1`
          )
          .get(id) ?? null
      )
    }

    if (anchor.type === 'bail') {
      leaseRow = fetchLeaseById(anchor.id)
      if (!leaseRow) return null
      targetLotId = asText(leaseRow['id_lot_principal']) ?? null
      const idClient = asText(leaseRow['id_client'])
      if (idClient) relatedLeaseRows = fetchRelatedLeasesByClient(idClient, anchor.id)
    } else if (anchor.type === 'reclamation') {
      targetClaimRow = fetchClaimById(anchor.id)
      if (!targetClaimRow) return null
      const claimBail = asText(targetClaimRow['id_bail'])
      if (claimBail) {
        leaseRow = fetchLeaseById(claimBail)
        if (leaseRow) {
          targetLotId =
            asText(leaseRow['id_lot_principal']) ?? asText(targetClaimRow['id_lot']) ?? null
          const idClient = asText(leaseRow['id_client'])
          if (idClient) relatedLeaseRows = fetchRelatedLeasesByClient(idClient, claimBail)
        }
      }
      if (!targetLotId) targetLotId = asText(targetClaimRow['id_lot']) ?? null
    } else {
      // anchor.type === 'lot'
      lotModel = queryLotContext(db, patCols, communesCols, anchor.id)
      if (!lotModel) return null
      targetLotId = anchor.id

      // Find occupant lease via patrimoine.id_bail_occupant or baux.id_lot_principal
      const patOccupant = patCols.has('id_bail_occupant')
        ? db
            .query<{ id_bail_occupant: string | null }, [string]>(
              'SELECT "id_bail_occupant" FROM "patrimoine" WHERE "id_lot" = ? LIMIT 1'
            )
            .get(anchor.id)?.id_bail_occupant
        : null
      const lotLeases = bauxCols.has('id_lot_principal')
        ? db
            .query<SqlRow, [string]>(
              `SELECT ${bauxSelectCols.map(quoteId).join(', ')} FROM "baux" WHERE "id_lot_principal" = ?`
            )
            .all(anchor.id)
        : []
      const occupantSet = new Set<string>(patOccupant ? [patOccupant] : [])
      const sortedLotLeases = [...lotLeases].sort((a, b) => {
        const idA = asText(a['id_bail']) ?? ''
        const idB = asText(b['id_bail']) ?? ''
        const statusA = computeLeaseStatus(
          {
            debut_bail_le: asText(a['debut_bail_le']),
            conge_recu_le: asText(a['conge_recu_le']),
            fin_juridique_bail_le: asText(a['fin_juridique_bail_le']),
            liberation_physique_le: asText(a['liberation_physique_le'])
          },
          asOfDate,
          occupantSet.has(idA)
        )
        const statusB = computeLeaseStatus(
          {
            debut_bail_le: asText(b['debut_bail_le']),
            conge_recu_le: asText(b['conge_recu_le']),
            fin_juridique_bail_le: asText(b['fin_juridique_bail_le']),
            liberation_physique_le: asText(b['liberation_physique_le'])
          },
          asOfDate,
          occupantSet.has(idB)
        )
        return (
          leasePriority(statusA) - leasePriority(statusB) ||
          asciiCompare(asText(b['debut_bail_le']) ?? '', asText(a['debut_bail_le']) ?? '') ||
          asciiCompare(idA, idB)
        )
      })

      if (patOccupant) {
        const found =
          sortedLotLeases.find((r) => asText(r['id_bail']) === patOccupant) ??
          fetchLeaseById(patOccupant)
        if (found) leaseRow = found
      }
      if (!leaseRow && sortedLotLeases.length > 0) {
        const best = sortedLotLeases[0]!
        const bestStatus = computeLeaseStatus(
          {
            debut_bail_le: asText(best['debut_bail_le']),
            conge_recu_le: asText(best['conge_recu_le']),
            fin_juridique_bail_le: asText(best['fin_juridique_bail_le']),
            liberation_physique_le: asText(best['liberation_physique_le'])
          },
          asOfDate,
          false
        )
        if (bestStatus !== 'termine') leaseRow = best
      }
      const primaryId = leaseRow ? asText(leaseRow['id_bail']) : null
      relatedLeaseRows = sortedLotLeases.filter((r) => asText(r['id_bail']) !== primaryId)
      lotAllLeases = sortedLotLeases
      if (leaseRow && primaryId && !lotAllLeases.some((r) => asText(r['id_bail']) === primaryId)) {
        lotAllLeases = [leaseRow, ...lotAllLeases]
      }
      const rotationSelection = queryLotRotationLeaseIds(db, anchor.id, asOfDate)
      if (rotationSelection.inScope) {
        if (rotationSelection.b_out_id) currentRotationLeaseIds.add(rotationSelection.b_out_id)
        if (rotationSelection.b_in_id) currentRotationLeaseIds.add(rotationSelection.b_in_id)
      }
    }

    if (!lotModel && targetLotId) {
      lotModel = queryLotContext(db, patCols, communesCols, targetLotId)
    }

    const leaseId = leaseRow ? (asText(leaseRow['id_bail']) ?? null) : null
    const allLeaseIds = [
      ...(leaseId ? [leaseId] : []),
      ...relatedLeaseRows.map((r) => asText(r['id_bail'])).filter((v): v is string => Boolean(v))
    ]
    const occupantLeases = findOccupantLeaseIds(db, patCols, allLeaseIds)

    const allEvents: RankedEvent[] = []
    const deadlines: TimelineDeadline[] = []
    const openClaimsRaw: SqlRow[] = []
    const openWorkOrders: TimelineOpenWorkOrder[] = []
    const openApplications: TimelineOpenApplication[] = []
    const workOrderIdsByClaim = new Map<string, string[]>()

    // -----------------------------------------------------------------------
    // Step B — Lease events, status & scheduled deadlines
    // -----------------------------------------------------------------------
    const projectLeaseRow = (
      row: SqlRow,
      id: string,
      opts: { emitDeadlines: boolean; maskCols: ReadonlySet<string> }
    ): LeaseStatus => {
      const debut = asText(row['debut_bail_le'])
      const conge = asText(row['conge_recu_le'])
      const finJuridique = asText(row['fin_juridique_bail_le'])
      const liberation = asText(row['liberation_physique_le'])
      const assurance = asText(row['echeance_assurance_habitation_le'])

      const status = computeLeaseStatus(
        {
          debut_bail_le: debut,
          conge_recu_le: conge,
          fin_juridique_bail_le: finJuridique,
          liberation_physique_le: liberation
        },
        asOfDate,
        occupantLeases.has(id)
      )

      // Observed lease events (<= asOfDate)
      for (const [col, type, payloadFields] of LEASE_OBSERVED_DATES) {
        if (opts.maskCols.has(col)) continue
        const val = asText(row[col])
        if (!val) continue
        if (val.slice(0, 10) <= asOfDate) {
          const extra = payloadFields ? pickErpFields(row, payloadFields) : {}
          allEvents.push({
            order: 0,
            event: {
              date: val,
              type,
              acteur: 'erp',
              ref: id,
              ...extra
            }
          })
        } else if (
          opts.emitDeadlines &&
          (col === 'debut_bail_le' || col === 'fin_juridique_bail_le')
        ) {
          deadlines.push({ date: val, type: col, ref: id })
        }
      }

      // Scheduled pairs (*_prevu_le without realized counterpart)
      const handledScheduledCols = new Set<string>([
        'echeance_assurance_habitation_le',
        ...LEASE_OBSERVED_DATES.map(([col]) => col)
      ])
      for (const [scheduledCol, observedCol] of LEASE_SCHEDULED_PAIRS) {
        handledScheduledCols.add(scheduledCol)
        if (!opts.emitDeadlines || opts.maskCols.has(scheduledCol)) continue
        const scheduledVal = asText(row[scheduledCol])
        const observedVal = opts.maskCols.has(observedCol) ? undefined : asText(row[observedCol])
        if (scheduledVal && (!observedVal || observedVal.slice(0, 10) > asOfDate)) {
          deadlines.push({
            date: scheduledVal,
            type: scheduledCol,
            ref: id,
            ...(scheduledVal.slice(0, 10) < asOfDate ? { en_retard: true } : {})
          })
        }
      }

      // Insurance deadline on active / en_preavis leases within 60-day horizon
      if (
        opts.emitDeadlines &&
        assurance &&
        (status === 'actif' || status === 'en_preavis') &&
        assurance.slice(0, 10) <= addDays(asOfDate, INSURANCE_HORIZON_DAYS)
      ) {
        deadlines.push({
          date: assurance,
          type: 'echeance_assurance_habitation_le',
          ref: id,
          ...(assurance.slice(0, 10) < asOfDate ? { en_retard: true } : {})
        })
      }

      // Any extra *_prevu_le / *_prevue_le / echeance_*_le columns on baux
      for (const col of bauxLeCols) {
        if (handledScheduledCols.has(col) || opts.maskCols.has(col)) continue
        const val = asText(row[col])
        if (!val) continue
        if (col.includes('_prevu') || col.startsWith('echeance_') || val.slice(0, 10) > asOfDate) {
          if (opts.emitDeadlines) {
            deadlines.push({
              date: val,
              type: col,
              ref: id,
              ...(val.slice(0, 10) < asOfDate ? { en_retard: true } : {})
            })
          }
        } else {
          allEvents.push({
            order: 0,
            event: {
              date: val,
              type: `bail.${col.replace(/_le$/, '')}`,
              acteur: 'erp',
              ref: id
            }
          })
        }
      }

      return status
    }

    let leaseStatusValue: LeaseStatus | null = null
    if (anchor.type === 'lot') {
      const manualDateSet = readManualRelocationDateSet(db, present)
      for (const row of lotAllLeases) {
        const id = asText(row['id_bail'])
        if (!id) continue
        const statusPre = computeLeaseStatus(
          {
            debut_bail_le: asText(row['debut_bail_le']),
            conge_recu_le: asText(row['conge_recu_le']),
            fin_juridique_bail_le: asText(row['fin_juridique_bail_le']),
            liberation_physique_le: asText(row['liberation_physique_le'])
          },
          asOfDate,
          occupantLeases.has(id)
        )
        const isCurrentPair = currentRotationLeaseIds.has(id)
        const status = projectLeaseRow(row, id, {
          emitDeadlines: statusPre !== 'termine' || isCurrentPair,
          maskCols: isCurrentPair ? manualDateSet : EMPTY_MASK_SET
        })
        if (id === leaseId) leaseStatusValue = status
      }
    } else if (leaseRow && leaseId) {
      leaseStatusValue = projectLeaseRow(leaseRow, leaseId, {
        emitDeadlines: true,
        maskCols: EMPTY_MASK_SET
      })
    }

    // -----------------------------------------------------------------------
    // Step C — Candidatures
    // -----------------------------------------------------------------------
    const candidatureRows: SqlRow[] = []
    if (candCols.has('id_candidature')) {
      const candSelectCols = selectExistingColumns(candCols, [
        'id_candidature',
        'id_lot',
        'contingent_reservataire',
        'proposition_emise_le',
        'proposition_expire_le',
        'visite_logement_prevue_le',
        'visite_logement_realisee_le',
        'acceptation_candidat_le',
        'refus_candidat_le',
        'motifs_refus_candidat',
        'inscription_caleol_le',
        'seance_caleol_prevue_le',
        'seance_caleol_tenue_le',
        'decision_caleol',
        'rang_caleol'
      ])
      const seenCand = new Set<string>()
      const addCandRows = (rows: SqlRow[]) => {
        for (const r of rows) {
          const id = asText(r['id_candidature'])
          if (!id || seenCand.has(id)) continue
          seenCand.add(id)
          candidatureRows.push(r)
        }
      }
      const leaseCandId = leaseRow ? asText(leaseRow['id_candidature']) : undefined
      if (leaseCandId) {
        addCandRows(
          db
            .query<SqlRow, [string]>(
              `SELECT ${candSelectCols.map(quoteId).join(', ')} FROM "candidatures" WHERE "id_candidature" = ?`
            )
            .all(leaseCandId)
        )
      }
      if (anchor.type === 'lot' && candCols.has('id_lot')) {
        addCandRows(
          db
            .query<SqlRow, [string]>(
              `SELECT ${candSelectCols.map(quoteId).join(', ')} FROM "candidatures" WHERE "id_lot" = ?`
            )
            .all(anchor.id)
        )
      }

      for (const row of candidatureRows) {
        const ref = asText(row['id_candidature'])
        if (!ref) continue
        const idLot = asText(row['id_lot'])
        const baseLot = idLot ? { id_lot: idLot } : {}

        const propEmise = asText(row['proposition_emise_le'])
        const visiteReal = asText(row['visite_logement_realisee_le'])
        const accepte = asText(row['acceptation_candidat_le'])
        const refuse = asText(row['refus_candidat_le'])
        const inscritCaleol = asText(row['inscription_caleol_le'])
        const seanceTenue = asText(row['seance_caleol_tenue_le'])
        const decision = asText(row['decision_caleol'])

        if (propEmise && propEmise.slice(0, 10) <= asOfDate) {
          allEvents.push({
            order: 0,
            event: {
              date: propEmise,
              type: 'candidature.proposition_emise',
              acteur: 'erp',
              ref,
              ...baseLot,
              ...pickErpFields(row, ['contingent_reservataire'])
            }
          })
        }
        if (visiteReal && visiteReal.slice(0, 10) <= asOfDate) {
          allEvents.push({
            order: 0,
            event: {
              date: visiteReal,
              type: 'candidature.visite_realisee',
              acteur: 'erp',
              ref,
              ...baseLot
            }
          })
        }
        if (accepte && accepte.slice(0, 10) <= asOfDate) {
          allEvents.push({
            order: 0,
            event: {
              date: accepte,
              type: 'candidature.acceptee_candidat',
              acteur: 'erp',
              ref,
              ...baseLot
            }
          })
        }
        if (refuse && refuse.slice(0, 10) <= asOfDate) {
          allEvents.push({
            order: 0,
            event: {
              date: refuse,
              type: 'candidature.refusee_candidat',
              acteur: 'erp',
              ref,
              ...baseLot,
              ...pickErpFields(row, ['contingent_reservataire', 'motifs_refus_candidat'])
            }
          })
        }
        if (inscritCaleol && inscritCaleol.slice(0, 10) <= asOfDate) {
          allEvents.push({
            order: 0,
            event: {
              date: inscritCaleol,
              type: 'candidature.inscrite_caleol',
              acteur: 'erp',
              ref,
              ...baseLot
            }
          })
        }
        if (seanceTenue && seanceTenue.slice(0, 10) <= asOfDate) {
          allEvents.push({
            order: 0,
            event: {
              date: seanceTenue,
              type: 'candidature.decision_caleol',
              acteur: 'erp',
              ref,
              ...baseLot,
              ...pickErpFields(row, ['contingent_reservataire', 'decision_caleol', 'rang_caleol'])
            }
          })
        }

        const isClosed =
          Boolean(refuse && refuse.slice(0, 10) <= asOfDate) ||
          Boolean(seanceTenue && seanceTenue.slice(0, 10) <= asOfDate && decision)
        if (!isClosed && anchor.type === 'lot' && idLot) {
          const propExpire = asText(row['proposition_expire_le'])
          const visitePrevue = asText(row['visite_logement_prevue_le'])
          const seancePrevue = asText(row['seance_caleol_prevue_le'])
          const rang = asNumber(row['rang_caleol'])
          const contingent = asText(row['contingent_reservataire'])
          openApplications.push({
            id_candidature: ref,
            id_lot: idLot,
            ...(contingent ? { contingent_reservataire: contingent } : {}),
            ...(propEmise ? { proposition_emise_le: propEmise } : {}),
            ...(propExpire ? { proposition_expire_le: propExpire } : {}),
            ...(visitePrevue ? { visite_logement_prevue_le: visitePrevue } : {}),
            ...(visiteReal ? { visite_logement_realisee_le: visiteReal } : {}),
            ...(seancePrevue ? { seance_caleol_prevue_le: seancePrevue } : {}),
            ...(decision ? { decision_caleol: decision } : {}),
            ...(rang !== undefined ? { rang_caleol: rang } : {})
          })
          if (propExpire) {
            deadlines.push({
              date: propExpire,
              type: 'proposition_expire_le',
              ref,
              ...(propExpire.slice(0, 10) < asOfDate ? { en_retard: true } : {})
            })
          }
          if (visitePrevue && !visiteReal) {
            deadlines.push({
              date: visitePrevue,
              type: 'visite_logement_prevue_le',
              ref,
              ...(visitePrevue.slice(0, 10) < asOfDate ? { en_retard: true } : {})
            })
          }
          if (seancePrevue && !seanceTenue) {
            deadlines.push({
              date: seancePrevue,
              type: 'seance_caleol_prevue_le',
              ref,
              ...(seancePrevue.slice(0, 10) < asOfDate ? { en_retard: true } : {})
            })
          }
        }
      }
    }

    // -----------------------------------------------------------------------
    // Step D — Bons de travaux
    // -----------------------------------------------------------------------
    if (travauxCols.has('id_bon_travaux')) {
      const workCols = selectExistingColumns(travauxCols, [
        'id_bon_travaux',
        'id_reclamation',
        'id_bail',
        'id_lot',
        'contexte_intervention',
        'nom_prestataire',
        'montant_engage_ht_en_euros',
        'montant_facture_ht_en_euros',
        'montant_facture_ttc_en_euros',
        'prestations',
        'bon_emis_le',
        'debut_travaux_prevu_le',
        'debut_travaux_reel_le',
        'fin_travaux_prevue_le',
        'fin_travaux_reelle_le',
        'facturation_soldee_le',
        ...(hasModelQuals ? [] : MARIO_FIELDS)
      ])
      const workSelectSql = [
        ...workCols.map((col) => `b.${quoteId(col)}`),
        ...(hasModelQuals ? ['m."output" AS "_mario_output"'] : [])
      ].join(', ')
      const marioJoin = hasModelQuals
        ? 'LEFT JOIN "model_qualifications" m ON m."model" = \'mario\' AND m."item_id" = b."id_bon_travaux"'
        : ''
      const seenWork = new Set<string>()
      const workRows: SqlRow[] = []
      const addWork = (rows: SqlRow[]) => {
        for (const r of rows) {
          const id = asText(r['id_bon_travaux'])
          if (!id || seenWork.has(id)) continue
          seenWork.add(id)
          workRows.push(r)
        }
      }
      if (leaseId && travauxCols.has('id_bail')) {
        addWork(
          db
            .query<SqlRow, [string]>(
              `SELECT ${workSelectSql} FROM "bons_travaux" b ${marioJoin} WHERE b."id_bail" = ?`
            )
            .all(leaseId)
        )
      }
      if (anchor.type === 'reclamation' && !leaseId && travauxCols.has('id_reclamation')) {
        addWork(
          db
            .query<SqlRow, [string]>(
              `SELECT ${workSelectSql} FROM "bons_travaux" b ${marioJoin} WHERE b."id_reclamation" = ?`
            )
            .all(anchor.id)
        )
      }
      if (anchor.type === 'lot' && travauxCols.has('id_lot')) {
        addWork(
          db
            .query<SqlRow, [string]>(
              `SELECT ${workSelectSql} FROM "bons_travaux" b ${marioJoin} WHERE b."id_lot" = ?`
            )
            .all(anchor.id)
        )
      }

      for (const row of workRows) {
        const ref = asText(row['id_bon_travaux'])
        if (!ref) continue
        const recRef = asText(row['id_reclamation'])
        if (recRef) {
          const list = workOrderIdsByClaim.get(recRef) ?? []
          list.push(ref)
          workOrderIdsByClaim.set(recRef, list)
        }

        const marioFields = hasModelQuals
          ? parseQualificationOutput(row['_mario_output'])
          : pickErpFields(row, MARIO_FIELDS)
        const emisLe = asText(row['bon_emis_le'])
        const debutReel = asText(row['debut_travaux_reel_le'])
        const finReelle = asText(row['fin_travaux_reelle_le'])
        const soldeLe = asText(row['facturation_soldee_le'])

        if (emisLe && emisLe.slice(0, 10) <= asOfDate) {
          allEvents.push({
            order: 0,
            event: {
              date: emisLe,
              type: 'bon_travaux.emis',
              acteur: 'erp',
              ref,
              ...pickErpFields(row, WORK_ORDER_EMIS_FIELDS),
              ...marioFields
            }
          })
        }
        if (debutReel && debutReel.slice(0, 10) <= asOfDate) {
          allEvents.push({
            order: 0,
            event: {
              date: debutReel,
              type: 'bon_travaux.demarre',
              acteur: 'erp',
              ref,
              ...(recRef ? { id_reclamation: recRef } : {})
            }
          })
        }
        if (finReelle && finReelle.slice(0, 10) <= asOfDate) {
          allEvents.push({
            order: 0,
            event: {
              date: finReelle,
              type: 'bon_travaux.termine',
              acteur: 'erp',
              ref,
              ...pickErpFields(row, [
                'id_reclamation',
                'montant_facture_ht_en_euros',
                'montant_facture_ttc_en_euros'
              ])
            }
          })
        }
        if (soldeLe && soldeLe.slice(0, 10) <= asOfDate) {
          allEvents.push({
            order: 0,
            event: {
              date: soldeLe,
              type: 'bon_travaux.solde',
              acteur: 'erp',
              ref,
              ...pickErpFields(row, [
                'id_reclamation',
                'montant_facture_ht_en_euros',
                'montant_facture_ttc_en_euros'
              ])
            }
          })
        }

        const isCompleted = Boolean(finReelle && finReelle.slice(0, 10) <= asOfDate)
        const isSettled = Boolean(soldeLe && soldeLe.slice(0, 10) <= asOfDate)
        if (!isCompleted && !isSettled && (!emisLe || emisLe.slice(0, 10) <= asOfDate)) {
          const finPrevue = asText(row['fin_travaux_prevue_le'])
          const overdue = Boolean(finPrevue && finPrevue.slice(0, 10) < asOfDate)
          const debutPrevu = asText(row['debut_travaux_prevu_le'])
          openWorkOrders.push({
            id_bon_travaux: ref,
            ...pickErpFields(row, [
              'id_reclamation',
              'contexte_intervention',
              'nom_prestataire',
              'montant_engage_ht_en_euros',
              'montant_facture_ht_en_euros',
              'montant_facture_ttc_en_euros',
              'prestations'
            ]),
            ...marioFields,
            ...(emisLe ? { bon_emis_le: emisLe } : {}),
            ...(debutPrevu ? { debut_travaux_prevu_le: debutPrevu } : {}),
            ...(debutReel && debutReel.slice(0, 10) <= asOfDate
              ? { debut_travaux_reel_le: debutReel }
              : {}),
            ...(finPrevue ? { fin_travaux_prevue_le: finPrevue } : {}),
            ...(overdue ? { en_retard: true } : {})
          })
        }
      }
    }

    // -----------------------------------------------------------------------
    // Step E — Réclamations (+ CARL)
    // -----------------------------------------------------------------------
    if (recCols.has('id_reclamation')) {
      const baseCols = selectExistingColumns(recCols, [
        'id_reclamation',
        'date_heure_creation',
        'date_heure_cloture',
        'canal_entree',
        'service_en_charge_hierarchie',
        'message_initial',
        ...(hasModelQuals ? [] : CARL_FIELDS)
      ])
      const selectSql = [
        ...baseCols.map((col) => `r.${quoteId(col)}`),
        ...(hasModelQuals ? ['q."output" AS "_carl_output"'] : [])
      ].join(', ')
      const carlJoin = hasModelQuals
        ? 'LEFT JOIN "model_qualifications" q ON q."model" = \'carl\' AND q."item_id" = r."id_reclamation"'
        : ''

      const seenClaims = new Set<string>()
      const claimRows: SqlRow[] = []
      const addClaims = (rows: SqlRow[]) => {
        for (const r of rows) {
          const id = asText(r['id_reclamation'])
          if (!id || seenClaims.has(id)) continue
          seenClaims.add(id)
          claimRows.push(r)
        }
      }
      if (targetClaimRow) addClaims([targetClaimRow])
      if (leaseId && recCols.has('id_bail')) {
        addClaims(
          db
            .query<SqlRow, [string]>(
              `SELECT ${selectSql} FROM "reclamations" r ${carlJoin} WHERE r."id_bail" = ?`
            )
            .all(leaseId)
        )
      }
      if (anchor.type === 'lot' && recCols.has('id_lot')) {
        addClaims(
          db
            .query<SqlRow, [string]>(
              `SELECT ${selectSql} FROM "reclamations" r ${carlJoin} WHERE r."id_lot" = ?`
            )
            .all(anchor.id)
        )
      }

      for (const row of claimRows) {
        const ref = asText(row['id_reclamation'])
        if (!ref) continue
        const createdAt = asText(row['date_heure_creation'])
        const closedAt = asText(row['date_heure_cloture'])

        if (createdAt && createdAt <= asOf) {
          allEvents.push({
            order: 0,
            event: {
              date: createdAt,
              type: 'reclamation.creee',
              acteur: 'erp',
              ref,
              ...pickErpFields(row, CLAIM_EVENT_FIELDS),
              ...parseQualificationOutput(row['_carl_output'], CARL_OMIT)
            }
          })
        }
        if (closedAt && closedAt <= asOf) {
          allEvents.push({
            order: 0,
            event: {
              date: closedAt,
              type: 'reclamation.cloturee',
              acteur: 'erp',
              ref
            }
          })
        } else if (!createdAt || createdAt <= asOf) {
          openClaimsRaw.push(row)
        }
      }
    }

    // -----------------------------------------------------------------------
    // Step F — Activites (17 public columns ONLY — ZERO PII, ZERO technique)
    // -----------------------------------------------------------------------
    const allowedList = allowedModules ? [...allowedModules] : null
    const canReadActivities =
      activitesCols.has('id_activite') && (allowedList === null || allowedList.length > 0)
    const activityRows: ActivityTimelineRow[] = []
    let activeCaseFileRow: ActivityTimelineRow | null = null

    if (canReadActivities) {
      const moduleFilter =
        allowedList !== null ? ` AND module IN (${allowedList.map(() => '?').join(', ')})` : ''
      const modParams = allowedList ?? []
      const seenAct = new Set<number>()
      const addAct = (rows: ActivityTimelineRow[]) => {
        for (const r of rows) {
          if (seenAct.has(r.id_activite)) continue
          seenAct.add(r.id_activite)
          activityRows.push(r)
        }
      }
      const colsSql = `id_activite, id_fil, module, type, id_dossier, id_bail, id_lot, id_reclamation, id_client,
                       date_heure, echeance_le, auteur, canal, statut, objet, contenu, details`

      // (a) Active dossier_impayes on idx_activites_dossier_impayes_actif (never truncated)
      const canReadImpayes = allowedList === null || allowedList.includes('impayes')
      if (leaseId && canReadImpayes) {
        activeCaseFileRow =
          db
            .query<ActivityTimelineRow, [string, string]>(
              `SELECT ${colsSql}
               FROM activites
               WHERE id_bail = ?
                 AND type = 'dossier_impayes'
                 AND statut IN ('brouillon', 'finalise')
                 AND date_heure <= ?
               LIMIT 1`
            )
            .get(leaseId, asOf) ?? null
      }

      // (b) Main anchor activity query (bounded at MAX_TIMELINE_EVENTS + 1)
      const limit = MAX_TIMELINE_EVENTS + 1
      let hitActivityCap = false
      if (leaseId) {
        const fetched = db
          .query<ActivityTimelineRow, Array<string | number>>(
            `SELECT ${colsSql}
             FROM activites
             WHERE id_bail = ?
               AND date_heure <= ?
               AND type != 'brouillon_ia'${moduleFilter}
             ORDER BY date_heure DESC, id_activite DESC
             LIMIT ?`
          )
          .all(leaseId, asOf, ...modParams, limit)
        if (fetched.length >= limit) hitActivityCap = true
        addAct(fetched)
      } else if (anchor.type === 'reclamation') {
        const canReadRec = allowedList === null || allowedList.includes('reclamations')
        if (canReadRec) {
          const fetched = db
            .query<ActivityTimelineRow, Array<string | number>>(
              `SELECT ${colsSql}
               FROM activites
               WHERE module = 'reclamations'
                 AND id_dossier = ?
                 AND date_heure <= ?
                 AND type != 'brouillon_ia'
               ORDER BY date_heure DESC, id_activite DESC
               LIMIT ?`
            )
            .all(anchor.id, asOf, limit)
          if (fetched.length >= limit) hitActivityCap = true
          addAct(fetched)
        }
      }
      if (anchor.type === 'lot') {
        const fetched = db
          .query<ActivityTimelineRow, Array<string | number>>(
            `SELECT ${colsSql}
             FROM activites
             WHERE id_lot = ?
               AND date_heure <= ?
               AND type != 'brouillon_ia'${moduleFilter}
             ORDER BY date_heure DESC, id_activite DESC
             LIMIT ?`
          )
          .all(anchor.id, asOf, ...modParams, limit)
        if (fetched.length >= limit) hitActivityCap = true
        addAct(fetched)
      }

      // (c) Open-task safety net only if the cap was hit
      if (hitActivityCap && leaseId) {
        addAct(
          db
            .query<ActivityTimelineRow, string[]>(
              `SELECT ${colsSql}
               FROM activites
               WHERE type = 'tache'
                 AND statut = 'ouvert'
                 AND id_bail = ?
                 AND date_heure <= ?${moduleFilter}`
            )
            .all(leaseId, asOf, ...modParams)
        )
      }
    }

    const {
      events: activityEvents,
      openTasks,
      openComms,
      caseTrackingByKey,
      moratoriumEndDate
    } = projectActivityRows({
      rows: activityRows,
      activeCaseFileRow,
      asOf,
      asOfDate,
      includeDesktopMeta
    })
    allEvents.push(...activityEvents)

    if (moratoriumEndDate && leaseId) {
      deadlines.push({
        date: moratoriumEndDate,
        type: 'date_fin_moratoire',
        ref: leaseId,
        ...(moratoriumEndDate.slice(0, 10) < asOfDate ? { en_retard: true } : {})
      })
    }

    // -----------------------------------------------------------------------
    // Step G — Finances (`ecritures_locataires`, only when includeLedger)
    // -----------------------------------------------------------------------
    let finances: TimelineFinances | null | undefined
    let relatedBalances: Map<string, number | null> | undefined
    let recentPaymentReject: { ref: string; date: string } | null = null
    let extraOmittedLedger = 0

    if (
      includeLedger &&
      leaseId &&
      ecrituresCols.has('id_bail') &&
      ecrituresCols.has('exigible_le')
    ) {
      const loyerHc = lotModel?.loyer_mensuel_hors_charges_en_euros ?? null
      const charges = lotModel?.charges_mensuelles_en_euros ?? 0
      const monthlyRentCc = loyerHc !== null ? loyerHc + charges : null
      finances = queryLeaseFinances(db, ecrituresCols, leaseId, asOfDate, monthlyRentCc)

      const relatedIds = relatedLeaseRows
        .map((r) => asText(r['id_bail']))
        .filter((v): v is string => Boolean(v))
      relatedBalances = queryRelatedBalances(db, relatedIds, asOfDate)

      if (ecrituresCols.has('categorie_ecriture')) {
        const selectCols = selectExistingColumns(ecrituresCols, [
          'id_ecriture',
          'exigible_le',
          'categorie_ecriture',
          'variation_dette_ttc_en_euros',
          ...LEDGER_EVENT_FIELDS
        ])
        const catPlaceholders = LEDGER_JOURNAL_CATEGORIES.map(() => '?').join(', ')
        const ledgerLimit = MAX_TIMELINE_EVENTS + 1
        const ledgerRows = db
          .query<SqlRow, Array<string | number>>(
            `SELECT ${selectCols.map(quoteId).join(', ')}
             FROM "ecritures_locataires"
             WHERE "id_bail" = ?
               AND "exigible_le" >= '0'
               AND "exigible_le" <= ?
               AND "categorie_ecriture" IN (${catPlaceholders})
             ORDER BY "exigible_le" DESC
             LIMIT ?`
          )
          .all(leaseId, asOfDate, ...LEDGER_JOURNAL_CATEGORIES, ledgerLimit)

        if (ledgerRows.length > MAX_TIMELINE_EVENTS) {
          extraOmittedLedger = ledgerRows.length - MAX_TIMELINE_EVENTS
        }
        const recentRejectCutoff = addDays(asOfDate, -RECENT_REJECT_DAYS)
        for (const row of ledgerRows.slice(0, MAX_TIMELINE_EVENTS)) {
          const cat = asText(row['categorie_ecriture'])
          const date = asText(row['exigible_le'])
          const type = cat ? LEDGER_CATEGORY_EVENT_TYPES[cat] : undefined
          if (!type || !date) continue
          const ref = asText(row['id_ecriture']) ?? leaseId
          const variation = asNumber(row['variation_dette_ttc_en_euros'])
          if (
            cat === 'rejet_paiement' &&
            date.slice(0, 10) >= recentRejectCutoff &&
            (!recentPaymentReject || date > recentPaymentReject.date)
          ) {
            recentPaymentReject = { ref, date }
          }
          allEvents.push({
            order: 0,
            event: {
              date,
              type,
              acteur: 'erp',
              ref,
              ...(variation !== undefined ? { variation_dette_ttc_en_euros: variation } : {}),
              ...pickErpFields(row, LEDGER_EVENT_FIELDS)
            }
          })
        }
      }
    }

    // -----------------------------------------------------------------------
    // Step H — Assemble Layer 2 (`bail`, `autres_baux`, `en_cours`)
    // -----------------------------------------------------------------------
    let bail: TimelineLease | undefined
    if (leaseRow && leaseId && leaseStatusValue) {
      const suivi: Record<string, TimelineCaseTracking> = {}
      const leaseModules: ActivityModule[] = ['impayes', 'relocation', 'assurances', 'bail']
      for (const mod of leaseModules) {
        if (allowedModules && !allowedModules.has(mod)) continue
        const entry = caseTrackingByKey.get(`${mod}\0${leaseId}`)
        if (entry && Object.keys(entry).length > 0) suivi[mod] = entry
      }

      const idClient = asText(leaseRow['id_client'])
      const idLotPrincipal = asText(leaseRow['id_lot_principal'])
      const idCandidature = asText(leaseRow['id_candidature'])
      const typeTitulaire = asText(leaseRow['type_titulaire'])
      const debut = asText(leaseRow['debut_bail_le'])
      const assurance = asText(leaseRow['echeance_assurance_habitation_le'])
      const conge = asText(leaseRow['conge_recu_le'])
      const finJuridique = asText(leaseRow['fin_juridique_bail_le'])
      const liberation = asText(leaseRow['liberation_physique_le'])
      const motifFin = asText(leaseRow['motif_fin_bail'])

      bail = {
        id_bail: leaseId,
        ...(idClient ? { id_client: idClient } : {}),
        ...(idLotPrincipal ? { id_lot_principal: idLotPrincipal } : {}),
        ...(idCandidature ? { id_candidature: idCandidature } : {}),
        ...(typeTitulaire ? { type_titulaire: typeTitulaire } : {}),
        statut: leaseStatusValue,
        ...(debut ? { debut_bail_le: debut } : {}),
        ...(assurance ? { echeance_assurance_habitation_le: assurance } : {}),
        ...(conge ? { conge_recu_le: conge } : {}),
        ...(finJuridique ? { fin_juridique_bail_le: finJuridique } : {}),
        ...(liberation ? { liberation_physique_le: liberation } : {}),
        ...(motifFin ? { motif_fin_bail: motifFin } : {}),
        ...(includeLedger && finances !== undefined ? { finances } : {}),
        ...(Object.keys(suivi).length > 0 ? { suivi } : {})
      }
    }

    const autres_baux: RelatedLease[] = relatedLeaseRows
      .map((row): RelatedLease | null => {
        const id = asText(row['id_bail'])
        if (!id) return null
        const debut = asText(row['debut_bail_le'])
        const conge = asText(row['conge_recu_le'])
        const finJuridique = asText(row['fin_juridique_bail_le'])
        const liberation = asText(row['liberation_physique_le'])
        const idLot = asText(row['id_lot_principal'])
        const motifFin = asText(row['motif_fin_bail'])
        const statut = computeLeaseStatus(
          {
            debut_bail_le: debut,
            conge_recu_le: conge,
            fin_juridique_bail_le: finJuridique,
            liberation_physique_le: liberation
          },
          asOfDate,
          occupantLeases.has(id)
        )
        return {
          id_bail: id,
          ...(idLot ? { id_lot_principal: idLot } : {}),
          statut,
          ...(debut ? { debut_bail_le: debut } : {}),
          ...(finJuridique ? { fin_juridique_bail_le: finJuridique } : {}),
          ...(liberation ? { liberation_physique_le: liberation } : {}),
          ...(motifFin ? { motif_fin_bail: motifFin } : {}),
          ...(includeLedger && relatedBalances
            ? { solde_exigible_en_euros: relatedBalances.get(id) ?? null }
            : {})
        }
      })
      .filter((r): r is RelatedLease => r !== null)
      .sort(
        (a, b) =>
          asciiCompare(b.debut_bail_le ?? '', a.debut_bail_le ?? '') ||
          asciiCompare(a.id_bail, b.id_bail)
      )

    const canReadRecSuivi = !allowedModules || allowedModules.has('reclamations')
    const openClaims: TimelineOpenClaim[] = openClaimsRaw
      .sort((a, b) => {
        if (anchor.type === 'reclamation') {
          const aIsTarget = asText(a['id_reclamation']) === anchor.id ? 0 : 1
          const bIsTarget = asText(b['id_reclamation']) === anchor.id ? 0 : 1
          if (aIsTarget !== bIsTarget) return aIsTarget - bIsTarget
        }
        return (
          asciiCompare(
            asText(a['date_heure_creation']) ?? '',
            asText(b['date_heure_creation']) ?? ''
          ) || asciiCompare(asText(a['id_reclamation']) ?? '', asText(b['id_reclamation']) ?? '')
        )
      })
      .map((row) => {
        const id = asText(row['id_reclamation'])!
        const createdAt = asText(row['date_heure_creation']) ?? ''
        const linkedWork = workOrderIdsByClaim.get(id)
        const tracking = canReadRecSuivi ? caseTrackingByKey.get(`reclamations\0${id}`) : undefined
        const claimSuivi = tracking
          ? {
              ...(tracking.etape ? { etape: tracking.etape } : {}),
              ...(tracking.referents ? { referents: tracking.referents } : {}),
              ...(tracking.etiquettes ? { etiquettes: tracking.etiquettes } : {})
            }
          : undefined
        return {
          id_reclamation: id,
          date_heure_creation: createdAt,
          ...pickErpFields(row, CLAIM_EVENT_FIELDS),
          ...parseQualificationOutput(row['_carl_output'], CARL_OMIT),
          ...(linkedWork && linkedWork.length > 0
            ? { bons_travaux_lies: [...linkedWork].sort(asciiCompare) }
            : {}),
          ...(claimSuivi && Object.keys(claimSuivi).length > 0 ? { suivi: claimSuivi } : {})
        }
      })

    openWorkOrders.sort(
      (a, b) =>
        asciiCompare(
          a.fin_travaux_prevue_le ?? '9999-12-31',
          b.fin_travaux_prevue_le ?? '9999-12-31'
        ) || asciiCompare(a.id_bon_travaux, b.id_bon_travaux)
    )
    deadlines.sort(
      (a, b) =>
        asciiCompare(a.date, b.date) || asciiCompare(a.type, b.type) || asciiCompare(a.ref, b.ref)
    )

    // -----------------------------------------------------------------------
    // Step I — Layer 1 deterministic `alertes[]` (zero extra SQL)
    // -----------------------------------------------------------------------
    const alertes: TimelineAlert[] = []

    if (bail && leaseStatusValue === 'occupant_sans_droit_ni_titre') {
      alertes.push({
        code: 'occupant_sans_droit_ni_titre',
        ref: bail.id_bail,
        ...(bail.fin_juridique_bail_le ? { depuis_le: bail.fin_juridique_bail_le } : {})
      })
    }
    if (
      bail?.echeance_assurance_habitation_le &&
      (leaseStatusValue === 'actif' || leaseStatusValue === 'en_preavis')
    ) {
      const insDate = bail.echeance_assurance_habitation_le.slice(0, 10)
      if (insDate < asOfDate) {
        alertes.push({
          code: 'assurance_expiree',
          ref: bail.id_bail,
          depuis_le: bail.echeance_assurance_habitation_le
        })
      } else if (
        leaseStatusValue === 'actif' &&
        insDate <= addDays(asOfDate, INSURANCE_ALERT_DAYS)
      ) {
        alertes.push({
          code: 'assurance_a_renouveler',
          ref: bail.id_bail,
          echeance_le: bail.echeance_assurance_habitation_le
        })
      }
    }
    for (const claim of openClaims) {
      if (claim.integrite_physique === 'menacee') {
        alertes.push({
          code: 'integrite_physique_menacee',
          ref: claim.id_reclamation,
          depuis_le: claim.date_heure_creation
        })
      }
    }
    for (const dl of deadlines) {
      if (dl.en_retard && dl.type !== 'echeance_assurance_habitation_le') {
        alertes.push({
          code: 'jalon_depasse',
          ref: dl.ref,
          depuis_le: dl.date,
          detail: dl.type
        })
      }
    }
    for (const wo of openWorkOrders) {
      if (wo.en_retard && wo.fin_travaux_prevue_le) {
        alertes.push({
          code: 'bon_travaux_en_retard',
          ref: wo.id_bon_travaux,
          depuis_le: wo.fin_travaux_prevue_le
        })
      }
    }
    for (const task of openTasks) {
      if (task.en_retard && task.echeance_le) {
        alertes.push({
          code: 'tache_en_retard',
          ref: task.ref,
          depuis_le: task.echeance_le
        })
      }
    }
    for (const comm of openComms) {
      if (comm.etat === 'echoue_non_resolu') {
        alertes.push({
          code: 'communication_echouee',
          ref: comm.ref,
          depuis_le: comm.date,
          detail: comm.canal
        })
      } else if (comm.etat === 'entrant_sans_reponse') {
        alertes.push({
          code: 'message_locataire_sans_reponse',
          ref: comm.ref,
          depuis_le: comm.date,
          detail: comm.canal
        })
      }
    }
    if (bail && finances && finances.evolution_mensuelle.length === 6) {
      const evo = finances.evolution_mensuelle
      const m4 = evo[4]!
      const m5 = evo[5]!
      if (m4.dont_apl_en_euros === 0 && m5.dont_apl_en_euros === 0) {
        let lastAplIndex = -1
        for (let i = 0; i <= 3; i += 1) {
          if ((evo[i]!.dont_apl_en_euros ?? 0) < 0) lastAplIndex = i
        }
        if (lastAplIndex >= 0) {
          alertes.push({
            code: 'apl_non_percue_recemment',
            ref: bail.id_bail,
            depuis_le: `${evo[lastAplIndex + 1]!.mois}-01`
          })
        }
      }
    }
    if (recentPaymentReject) {
      alertes.push({
        code: 'rejet_paiement_recent',
        ref: recentPaymentReject.ref,
        depuis_le: recentPaymentReject.date
      })
    }
    if (
      bail &&
      moratoriumEndDate &&
      moratoriumEndDate.slice(0, 10) <= addDays(asOfDate, MORATORIUM_ALERT_DAYS)
    ) {
      alertes.push({
        code: 'moratoire_bdf_proche_ou_echu',
        ref: bail.id_bail,
        echeance_le: moratoriumEndDate
      })
    }

    // -----------------------------------------------------------------------
    // Step J — Sort, `?depuis=` filter & cap `evenements[]` at 2 000
    // -----------------------------------------------------------------------
    allEvents.sort(compareRankedEvents)
    let omitted = extraOmittedLedger
    let filtered = allEvents
    if (since) {
      const before = filtered.length
      filtered = filtered.filter((entry) => entry.event.date.slice(0, 10) >= since)
      omitted += before - filtered.length
    }
    if (filtered.length > MAX_TIMELINE_EVENTS) {
      omitted += filtered.length - MAX_TIMELINE_EVENTS
      filtered = filtered.slice(-MAX_TIMELINE_EVENTS)
    }

    const evenements = filtered.map((entry) => entry.event)
    const couverture =
      since || omitted > 0
        ? {
            depuis: evenements[0]?.date ?? since ?? asOfDate,
            evenements_omis: omitted
          }
        : undefined

    return {
      a_la_date: asOf,
      cible: anchor,
      ...(donnees_erp_au ? { donnees_erp_au } : {}),
      ...(tables_absentes ? { tables_absentes } : {}),
      ...(couverture ? { couverture } : {}),
      ...(alertes.length > 0 ? { alertes } : {}),
      ...(lotModel ? { lot: lotModel } : {}),
      ...(bail ? { bail } : {}),
      ...(autres_baux.length > 0 ? { autres_baux } : {}),
      en_cours: {
        echeances: deadlines,
        communications: openComms,
        reclamations: openClaims,
        bons_travaux: openWorkOrders,
        taches: openTasks,
        ...(openApplications.length > 0 ? { candidatures: openApplications } : {})
      },
      evenements
    }
  } finally {
    if (startedTx && db.inTransaction) db.run('ROLLBACK')
  }
}
