import type { Database } from 'bun:sqlite'

import { isPiiColumn } from '../../../shared/pii'
import { isRecord } from '../../../shared/primitives'
import { parseRelocationConfig, RELOCATION_DATE_COLUMNS } from '../../../shared/relocation'
import type { LeaseStatus, TimelineEvent, TimelineLot } from '../../../shared/timeline'
import { FIELDS as CARL_FIELDS } from '../carl'
import { FIELDS as MARIO_FIELDS } from '../mario'
import { quoteIdentifier } from '../sql-helpers'

export const RECENT_COMM_DAYS = 30
export const RECENT_REJECT_DAYS = 60
export const INSURANCE_HORIZON_DAYS = 60
export const INSURANCE_ALERT_DAYS = 40
export const MORATORIUM_ALERT_DAYS = 30
export const INBOUND_EXCERPT_MAX = 200

export type SqlRow = Record<string, unknown>

export type ActivityTimelineRow = {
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

export type RankedEvent = {
  event: TimelineEvent
  order: number
}

// ---------------------------------------------------------------------------
// 1. Declarative Core Data HLM v1.0 mappings (zero renaming, zero PII)
// ---------------------------------------------------------------------------

export const LEASE_OBSERVED_DATES: ReadonlyArray<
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

export const LEASE_SCHEDULED_PAIRS: ReadonlyArray<readonly [scheduled: string, observed: string]> =
  [
    ['etat_des_lieux_entree_prevu_le', 'etat_des_lieux_entree_realise_le'],
    ['pre_etat_des_lieux_sortie_prevu_le', 'pre_etat_des_lieux_sortie_realise_le'],
    ['etat_des_lieux_sortie_prevu_le', 'etat_des_lieux_sortie_realise_le']
  ]

export const LEDGER_CATEGORY_EVENT_TYPES: Readonly<Record<string, string>> = {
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

export const LEDGER_JOURNAL_CATEGORIES = Object.keys(LEDGER_CATEGORY_EVENT_TYPES)

const CARL_FIELD_SET = new Set<string>(CARL_FIELDS)
export const CARL_OMIT = new Set<string>(['sans_objet'])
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

export const CLAIM_EVENT_FIELDS = [
  'canal_entree',
  'service_en_charge_hierarchie',
  ...CARL_FIELDS,
  'message_initial'
] as const

export const WORK_ORDER_EMIS_FIELDS = [
  'id_reclamation',
  'contexte_intervention',
  'nom_prestataire',
  'montant_engage_ht_en_euros',
  'prestations'
] as const

export const LEDGER_EVENT_FIELDS = [
  'mois_concerne',
  'libelle_ecriture',
  'compte_comptable',
  'id_bon_travaux'
] as const

export const asText = (value: unknown): string | undefined => {
  if (typeof value === 'string') {
    const trimmed = value.trim()
    return trimmed.length > 0 ? trimmed : undefined
  }
  if (typeof value === 'number' && Number.isFinite(value)) return String(value)
  return undefined
}

export const asNumber = (value: unknown): number | undefined => {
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

export const centsToEur = (cents: number): number => {
  const eur = Math.round(cents) / 100
  return eur === 0 ? 0 : eur
}

export const addDays = (civilDate: string, days: number): string => {
  const year = Number(civilDate.slice(0, 4))
  const month = Number(civilDate.slice(5, 7))
  const day = Number(civilDate.slice(8, 10))
  const utc = new Date(Date.UTC(year, month - 1, day + days))
  return utc.toISOString().slice(0, 10)
}

export const subtractDaysTimestamp = (utcTimestamp: string, days: number): string => {
  const ms = Date.parse(utcTimestamp)
  if (Number.isNaN(ms)) return `${addDays(utcTimestamp.slice(0, 10), -days)}T00:00:00Z`
  return new Date(ms - days * 86_400_000).toISOString().replace(/\.\d{3}Z$/, 'Z')
}

export const truncateText = (text: string, maxLength: number): string => {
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

export const pickErpFields = (row: SqlRow, fields: readonly string[]): Record<string, unknown> => {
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

export const selectExistingColumns = (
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

export const tableColumns = (db: Database, table: string): Set<string> =>
  new Set(
    db
      .query<{ name: string }, []>(`PRAGMA table_info(${quoteIdentifier(table)})`)
      .all()
      .map((row) => row.name)
  )

export const existingTables = (db: Database): Set<string> =>
  new Set(
    db
      .query<{ name: string }, []>("SELECT name FROM sqlite_master WHERE type IN ('table', 'view')")
      .all()
      .map((row) => row.name)
  )

export const parseJsonObject = (raw: string | null): Record<string, unknown> => {
  if (!raw) return {}
  try {
    const parsed: unknown = JSON.parse(raw)
    return isRecord(parsed) ? parsed : {}
  } catch {
    return {}
  }
}

export const compactObject = (input: Record<string, unknown>): Record<string, unknown> => {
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

export const EMPTY_MASK_SET: ReadonlySet<string> = new Set()

export const readManualRelocationDateSet = (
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

export const leasePriority = (status: LeaseStatus): number => {
  if (status === 'actif' || status === 'en_preavis' || status === 'occupant_sans_droit_ni_titre') {
    return 0
  }
  if (status === 'a_venir') return 1
  return 2
}

export const findOccupantLeaseIds = (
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

export const queryLotContext = (
  db: Database,
  patrimoineCols: ReadonlySet<string>,
  communesCols: ReadonlySet<string>,
  idLot: string
): TimelineLot | null => {
  if (!patrimoineCols.has('id_lot')) return null
  const selectCols = selectExistingColumns(patrimoineCols, PATRIMOINE_LOT_FIELDS)
  const row = db
    .query<SqlRow, [string]>(
      `SELECT ${selectCols.map(quoteIdentifier).join(', ')} FROM "patrimoine" WHERE "id_lot" = ? LIMIT 1`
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
          `SELECT ${communeSelect.map(quoteIdentifier).join(', ')} FROM "communes" WHERE "code_commune_insee" = ? LIMIT 1`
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
