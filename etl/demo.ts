// Générateur déterministe d’un jeu de référence Core Data HLM v1.0.
// Parc fictif « Pierre Habitat » (~510 logements / ~675 lots), 0 ERROR et 0 WARNING.

import {
  type CONTEXTE_INTERVENTION,
  CONTRACT_BY_TABLE,
  CORE_DATA_SPEC_VERSION,
  type CoreMeta,
  type DatastoreTable,
  type DECISION_CALEOL,
  type NATURE_DU_LOT,
  type STATUT_PATRIMONIAL
} from '../shared/core-data'
import { type Row } from '../shared/csv'
import {
  type BundleData,
  bundleToZipBytes,
  type OutputFormat,
  serializeBundleToFiles,
  type TableData,
  writeBundle
} from './bundle'
import { buildCommunesRows } from './communes'
import { addDays, addMonths, debutForOffset, nearestAnniversaryOffset } from './dates'
import {
  AGENCIES,
  type BuildingDef,
  BUILDINGS,
  CLAIM_CHANNELS,
  CLAIM_TEMPLATES,
  CONTINGENTS,
  FIRST_NAMES,
  type FundingCode,
  HOUSING_SPECS,
  LAST_NAMES,
  MUNICIPALITIES,
  PAYMENT_LABELS,
  PROVIDERS,
  RENT_CENTS_PER_SQM,
  RESIDENCES,
  SECTORS,
  TRADE_SPECS
} from './demo-catalog'

const TIMEZONE = 'Europe/Paris'

const ACCESSIBILITE_LEVELS = ['accessible', 'adaptable', 'adapte'] as const

function accessibiliteOf(id: string, pmr: boolean | null): string {
  if (pmr === null) return ''
  if (!pmr) return 'non_accessible'
  const n = Number(id.slice(4))
  return ACCESSIBILITE_LEVELS[n % 3] ?? 'accessible'
}

const PATRIMOINE_COLUMNS = [
  ...CONTRACT_BY_TABLE.get('patrimoine')!.columns.map((c) => c.name),
  'extra_reference_porte'
] as const

const COMMUNES_COLUMNS = CONTRACT_BY_TABLE.get('communes')!.columns.map((c) => c.name)
const BAUX_COLUMNS = CONTRACT_BY_TABLE.get('baux')!.columns.map((c) => c.name)
const ECRITURES_COLUMNS = CONTRACT_BY_TABLE.get('ecritures_locataires')!.columns.map((c) => c.name)
const RECLAMATIONS_COLUMNS = CONTRACT_BY_TABLE.get('reclamations')!.columns.map((c) => c.name)
const CANDIDATURES_COLUMNS = CONTRACT_BY_TABLE.get('candidatures')!.columns.map((c) => c.name)
const PRESTATIONS_TRAVAUX_COLUMNS = CONTRACT_BY_TABLE.get('prestations_travaux')!.columns.map(
  (c) => c.name
)

type Nature = (typeof NATURE_DU_LOT)[number]
type StatutPatrimonial = (typeof STATUT_PATRIMONIAL)[number]
type TypeTitulaire = 'personne_physique' | 'personne_morale'
type EcritureCategorie =
  | 'loyer_principal'
  | 'loyer_annexe'
  | 'indemnite_occupation'
  | 'provisions_charges'
  | 'regularisation_charges'
  | 'sls'
  | 'rls'
  | 'caf_apl'
  | 'appel_depot_garantie'
  | 'restitution_depot_garantie'
  | 'assurance_pour_compte'
  | 'plan_apurement'
  | 'frais'
  | 'reparations_locatives'
  | 'materiel_recuperable'
  | 'encaissement_locataire'
  | 'remboursement_locataire'
  | 'rejet_paiement'
  | 'effacement_dette'
  | 'annulation_ecriture'
  | 'solde_initial'
  | 'autre'
  | ''
type DecisionCaleol = (typeof DECISION_CALEOL)[number] | ''
type TravauxContexte = (typeof CONTEXTE_INTERVENTION)[number]

const HOUSED = new Set<Nature>(['logement', 'logement_fonction', 'logement_foyer'])
const ANNEXES = new Set<Nature>(['garage', 'parking', 'box', 'cave'])

function rentCategory(nature: Nature): 'loyer_principal' | 'loyer_annexe' {
  return ANNEXES.has(nature) ? 'loyer_annexe' : 'loyer_principal'
}

type Profile =
  | 'current'
  | 'credit'
  | 'low'
  | 'mid'
  | 'high'
  | 'severe'
  | 'rising'
  | 'falling'
  | 'stable'
  | 'apl'
  | 'apl_suspended'
  | 'ex_debt'
  | 'ex_settled'
  | 'incoming'
  | 'opening'
  | 'osdt'
  | 'none'

type BuildingPlace = {
  def: BuildingDef
  residenceName: string
  inseeCode: string
  qpv: boolean
  gestionHierarchy: string
  serviceHierarchy: string
  patrimoineServiceHierarchy: string
}

type Lot = {
  id: string
  building: BuildingPlace
  entree: string
  etage: number
  nature: Nature
  occupant: string
  statut: StatutPatrimonial
  pieces: string
  surface: string
  financement: FundingCode | ''
  loyer: string
  charges: string
  rpls: string
  dpe: string
  dateDpe: string
  pmr: boolean | null
}

type Bail = {
  id: string
  client: string
  lot: string
  annexLots: string[]
  candidature: string
  type: TypeTitulaire
  nom: string
  coNames: string[]
  emails: string[]
  phones: string[]
  signature: string
  debut: string
  ede: string
  conge: string
  preEdl: string
  edlOut: string
  fin: string
  liberation: string
  motif: string
  finAssurance: string
  paymentLabel: (typeof PAYMENT_LABELS)[number]
  profile: Profile
  hasNextBill: boolean
  assuranceLedger: boolean
  commandement: boolean
  spice: boolean
  workRepairId: string
}

type Cand = {
  id: string
  lot: string
  client: string
  sne: string
  contingent: string
  nom: string
  coNames: string[]
  emails: string[]
  phones: string[]
  cree: string
  expire: string
  visite: string
  accepte: string
  refuse: string
  motifs: string[]
  inscrit: string
  caleol: string
  decision: DecisionCaleol
  rang: string
}

type Work = {
  id: string
  building: BuildingPlace
  lot: string
  residence: string
  entree: string
  etage: string
  bail: string
  reclamation: string
  contexte: TravauxContexte
  code: string
  engageHtCents: number
  factureHtCents: number | null
  factureTtcCents: number | null
  soldeLe: string
  providerId: string
  providerName: string
  cree: string
  debutTheorique: string
  finTheorique: string
  debutReel: string
  finReelle: string
  prestations: string
}

type Entry = {
  bail: string
  compte: string
  travaux: string
  mois: string
  date: string
  cents: number
  categorie: EcritureCategorie
  libelle: string
}

type Claim = {
  id: string
  building: BuildingPlace
  lot: string
  residence: string
  batiment: string
  entree: string
  etage: string
  bail: string
  client: string
  cree: string
  cloture: string
  message: string
  canal: string
}

export type CoreData = {
  meta: CoreMeta
  communes: Row[]
  patrimoine: Row[]
  baux: Row[]
  ecritures_locataires: Row[]
  reclamations: Row[]
  candidatures: Row[]
  prestations_travaux: Row[]
}

function pad2(value: number): string {
  return String(value).padStart(2, '0')
}
function pad4(value: number): string {
  return String(value).padStart(4, '0')
}

function createRng(seed: number) {
  let state = seed >>> 0
  function next(): number {
    state = (state + 0x6d2b79f5) >>> 0
    let t = Math.imul(state ^ (state >>> 15), 1 | state)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4_294_967_296
  }
  function int(min: number, max: number): number {
    return min + Math.floor(next() * (max - min + 1))
  }
  function pick<T>(items: readonly T[]): T {
    return items[Math.floor(next() * items.length)]!
  }
  function chance(probability: number): boolean {
    return next() < probability
  }
  return { next, int, pick, chance }
}

function slug(value: string): string {
  return value
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .replace(/[^a-z]/gi, '')
    .toLowerCase()
}

function euros(cents: number): string {
  const sign = cents < 0 ? '-' : ''
  const absolute = Math.abs(cents)
  return `${sign}${Math.floor(absolute / 100)}.${String(absolute % 100).padStart(2, '0')}`
}

function toCents(value: string): number {
  if (!value) return 0
  const negative = value.startsWith('-')
  const [whole, fraction = '0'] = value.replace('-', '').split('.')
  const cents = Number(whole) * 100 + Number(fraction.padEnd(2, '0').slice(0, 2))
  return negative ? -cents : cents
}

function blank(columns: readonly string[], values: Row): Row {
  const row: Row = {}
  for (const column of columns) row[column] = values[column] ?? ''
  return row
}

function monthsOf(from: string, to: string): string[] {
  const months: string[] = []
  let cursor = from.slice(0, 7)
  const end = to.slice(0, 7)
  while (cursor <= end) {
    months.push(cursor)
    cursor = addMonths(`${cursor}-01`, 1).slice(0, 7)
  }
  return months
}

function dpeForYear(year: number, rng: ReturnType<typeof createRng>): string {
  if (year < 1960) return rng.pick(['e', 'f', 'f', 'g'] as const)
  if (year <= 1985) return rng.pick(['d', 'e', 'e', 'f', 'g'] as const)
  if (year <= 2005) return rng.pick(['c', 'd', 'd', 'e'] as const)
  if (year <= 2015) return rng.pick(['b', 'c', 'c'] as const)
  return rng.pick(['a', 'b'] as const)
}

function paidPercent(profile: Profile, index: number, count: number): number {
  const fromEnd = count - 1 - index
  if (profile === 'low') return fromEnd === 0 ? 55 : 100
  if (profile === 'mid') {
    if (fromEnd === 0) return 0
    if (fromEnd === 1) return 45
    return 100
  }
  if (profile === 'high' || profile === 'rising') return fromEnd < 3 ? 0 : 100
  if (profile === 'severe' || profile === 'osdt') return fromEnd < 5 ? 0 : 100
  if (profile === 'ex_debt') return fromEnd < 3 ? 0 : 100
  if (profile === 'falling') return fromEnd < 4 ? 0 : 100
  if (profile === 'stable') return index < 2 ? 0 : 100
  return 100
}

function paymentDay(
  label: (typeof PAYMENT_LABELS)[number],
  rng: ReturnType<typeof createRng>
): number {
  if (label === 'Prélèvement SEPA') return 5
  if (label === 'Virement bancaire') return rng.int(7, 10)
  return rng.int(11, 15)
}

function clampDate(iso: string, max: string): string {
  return iso > max ? max : iso
}

type LineProfile = {
  unite: 'u' | 'm2' | 'ml' | 'h' | 'forfait'
  minQty: number
  maxQty: number
  compte: string
  recuperable: boolean
}

const TRADE_LINE_PROFILES: Record<string, readonly LineProfile[]> = {
  AMI: [{ unite: 'forfait', minQty: 1, maxQty: 1, compte: '611', recuperable: false }],
  PLB: [{ unite: 'forfait', minQty: 1, maxQty: 1, compte: '611', recuperable: false }],
  DPE: [{ unite: 'forfait', minQty: 1, maxQty: 1, compte: '611', recuperable: false }],
  DEL: [{ unite: 'forfait', minQty: 1, maxQty: 1, compte: '611', recuperable: false }],
  DGZ: [{ unite: 'forfait', minQty: 1, maxQty: 1, compte: '611', recuperable: false }],
  DDT: [{ unite: 'u', minQty: 1, maxQty: 1, compte: '611', recuperable: false }],
  NUI: [{ unite: 'forfait', minQty: 1, maxQty: 1, compte: '61522', recuperable: true }],
  PLO: [
    { unite: 'u', minQty: 1, maxQty: 2, compte: '615228', recuperable: true },
    { unite: 'h', minQty: 1, maxQty: 3, compte: '61522', recuperable: false }
  ],
  ELE: [
    { unite: 'u', minQty: 1, maxQty: 4, compte: '61522', recuperable: false },
    { unite: 'h', minQty: 1, maxQty: 3, compte: '61522', recuperable: false }
  ],
  PEI: [
    { unite: 'm2', minQty: 18, maxQty: 52, compte: '61522', recuperable: false },
    { unite: 'm2', minQty: 10, maxQty: 28, compte: '61522', recuperable: false }
  ],
  SOL: [
    { unite: 'm2', minQty: 14, maxQty: 38, compte: '61522', recuperable: false },
    { unite: 'ml', minQty: 8, maxQty: 22, compte: '61522', recuperable: false }
  ],
  MEN: [
    { unite: 'u', minQty: 1, maxQty: 2, compte: '61522', recuperable: false },
    { unite: 'h', minQty: 1, maxQty: 2, compte: '61522', recuperable: true }
  ],
  SER: [{ unite: 'u', minQty: 1, maxQty: 2, compte: '6063', recuperable: true }],
  CHAU: [
    { unite: 'h', minQty: 1, maxQty: 3, compte: '61522', recuperable: false },
    { unite: 'u', minQty: 1, maxQty: 2, compte: '615228', recuperable: true }
  ],
  GRO: [
    { unite: 'forfait', minQty: 1, maxQty: 1, compte: '2132', recuperable: false },
    { unite: 'm2', minQty: 20, maxQty: 80, compte: '2132', recuperable: false }
  ],
  NET: [
    { unite: 'forfait', minQty: 1, maxQty: 1, compte: '61522', recuperable: true },
    { unite: 'h', minQty: 2, maxQty: 6, compte: '61522', recuperable: true }
  ]
}

const TCE_RELOCATION_LINES = [
  {
    label: 'Isolation thermique et remise en peinture murs séjour',
    unite: 'm2',
    minQty: 24,
    maxQty: 48,
    compte: '2132',
    recuperable: false,
    tva: 5.5,
    weight: 0.4
  },
  {
    label: 'Ragréage et pose revêtement sol PVC pièces sèches',
    unite: 'm2',
    minQty: 14,
    maxQty: 32,
    compte: '61522',
    recuperable: false,
    tva: 10,
    weight: 0.22
  },
  {
    label: 'Reprise plinthes et barres de seuil',
    unite: 'ml',
    minQty: 8,
    maxQty: 20,
    compte: '61522',
    recuperable: false,
    tva: 10,
    weight: 0.2
  },
  {
    label: 'Fourniture et pose abattant WC et flexible douche',
    unite: 'u',
    minQty: 1,
    maxQty: 1,
    compte: '615228',
    recuperable: true,
    tva: 20,
    weight: 0.1
  },
  {
    label: 'Forfait déplacement et prise en charge chantier',
    unite: 'forfait',
    minQty: 1,
    maxQty: 1,
    compte: '6063',
    recuperable: false,
    tva: 20,
    weight: 0.08
  }
] as const

function splitCents(total: number, weights: readonly number[]): number[] {
  if (weights.length <= 1) return [total]
  const weightSum = weights.reduce((acc, w) => acc + w, 0)
  const parts = weights.map((w) => Math.floor((total * w) / weightSum))
  const remainder = total - parts.reduce((acc, p) => acc + p, 0)
  let maxIdx = 0
  for (let i = 1; i < weights.length; i++) {
    if (weights[i]! > weights[maxIdx]!) maxIdx = i
  }
  parts[maxIdx] = parts[maxIdx]! + remainder
  return parts
}

function splitFactureWithTva(
  factureHtCents: number | null,
  factureTtcCents: number | null,
  tvas: readonly number[],
  weights: readonly number[]
): { ht: Array<number | null>; ttc: Array<number | null> } {
  if (factureHtCents === null) {
    return { ht: weights.map(() => null), ttc: weights.map(() => null) }
  }
  const htParts = splitCents(factureHtCents, weights)
  if (factureTtcCents === null) {
    return { ht: htParts, ttc: weights.map(() => null) }
  }
  const ttcParts = htParts.map((ht, i) => Math.round(ht * (1 + (tvas[i] ?? 10) / 100)))
  const diff = factureTtcCents - ttcParts.reduce((acc, v) => acc + v, 0)
  if (diff !== 0) {
    let bestIdx = 0
    for (let i = 1; i < htParts.length; i++) {
      if (Math.abs(htParts[i]!) > Math.abs(htParts[bestIdx]!)) bestIdx = i
    }
    ttcParts[bestIdx] = ttcParts[bestIdx]! + diff
  }
  return { ht: htParts, ttc: ttcParts }
}

function expandWorkToPrestations(travaux: readonly Work[], lots: readonly Lot[]): Row[] {
  const workLinesRng = createRng(20260402)
  const lotsByBuilding = new Map<string, Lot[]>()
  for (const lot of lots) {
    if (lot.nature !== 'logement') continue
    let list = lotsByBuilding.get(lot.building.def.id)
    if (!list) {
      list = []
      lotsByBuilding.set(lot.building.def.id, list)
    }
    list.push(lot)
  }

  let tceCount = 0
  let hasMultiLot = false
  let hasDiscount = false
  const rows: Row[] = []

  function emitRow(
    work: Work,
    seq: number,
    line: {
      lot: string
      etage: string
      entree: string
      batiment: string
      residence: string
      label: string
      quantite: string
      unite: string
      compte: string
      recuperable: boolean
      tva: number
      engageHtCents: number
      factureHtCents: number | null
      factureTtcCents: number | null
    }
  ) {
    rows.push(
      blank(PRESTATIONS_TRAVAUX_COLUMNS, {
        id_prestation: `${work.id}-${pad2(seq)}`,
        id_commande: work.id,
        id_lot: line.lot,
        numero_etage: line.etage,
        entree: line.entree,
        batiment: line.batiment,
        residence: line.residence,
        id_bail: work.bail,
        id_reclamation: work.reclamation,
        contexte_intervention: work.contexte,
        libelle_prestation: line.label,
        quantite: line.quantite,
        unite: line.unite,
        compte_comptable: line.compte,
        est_charge_recuperable: line.recuperable ? 'true' : 'false',
        taux_tva_en_pourcent: String(line.tva),
        id_prestataire: work.providerId,
        nom_prestataire: work.providerName,
        montant_engage_ht_en_euros: euros(line.engageHtCents),
        montant_facture_ht_en_euros: line.factureHtCents === null ? '' : euros(line.factureHtCents),
        montant_facture_ttc_en_euros:
          line.factureTtcCents === null ? '' : euros(line.factureTtcCents),
        commande_emise_le: work.cree,
        debut_travaux_prevu_le: work.debutTheorique,
        fin_travaux_prevue_le: work.finTheorique,
        debut_travaux_reel_le: work.debutReel,
        fin_travaux_reelle_le: work.finReelle,
        facturation_soldee_le: work.soldeLe
      })
    )
  }

  for (const work of travaux) {
    const spec = TRADE_SPECS[work.code] ?? TRADE_SPECS['PLO']!
    const baseBatiment = work.lot || work.residence ? '' : work.building.def.name

    // 1. Commandes TCE relocation multi-métiers (TVA mixte 5.5 / 10 / 20, unités m2/ml/u/forfait, comptes PCG/M31)
    if (
      tceCount < 6 &&
      work.contexte === 'relocation' &&
      (work.code === 'PEI' || work.code === 'SOL') &&
      work.engageHtCents >= 60_000
    ) {
      tceCount++
      const weights = TCE_RELOCATION_LINES.map((l) => l.weight)
      const tvas = TCE_RELOCATION_LINES.map((l) => l.tva)
      const engageParts = splitCents(work.engageHtCents, weights)
      const billed = splitFactureWithTva(work.factureHtCents, work.factureTtcCents, tvas, weights)
      TCE_RELOCATION_LINES.forEach((tpl, idx) => {
        emitRow(work, idx + 1, {
          lot: work.lot,
          etage: work.etage,
          entree: work.entree,
          batiment: baseBatiment,
          residence: work.residence,
          label: tpl.label,
          quantite: String(workLinesRng.int(tpl.minQty, tpl.maxQty)),
          unite: tpl.unite,
          compte: tpl.compte,
          recuperable: tpl.recuperable,
          tva: tpl.tva,
          engageHtCents: engageParts[idx]!,
          factureHtCents: billed.ht[idx]!,
          factureTtcCents: billed.ttc[idx]!
        })
      })
      continue
    }

    // 2. Commande multi-lots (3 lots du même bâtiment sous un même id_commande)
    const buildingLots = lotsByBuilding.get(work.building.def.id) ?? []
    if (
      !hasMultiLot &&
      work.soldeLe !== '' &&
      work.bail === '' &&
      work.reclamation === '' &&
      work.code !== 'NUI' &&
      buildingLots.length >= 3
    ) {
      hasMultiLot = true
      const targetLots = buildingLots.slice(0, 3)
      const weights = [0.36, 0.34, 0.3]
      const tvas = [spec.tva, spec.tva, spec.tva]
      const engageParts = splitCents(work.engageHtCents, weights)
      const billed = splitFactureWithTva(work.factureHtCents, work.factureTtcCents, tvas, weights)
      const baseLabel = work.prestations.split('\n')[0] ?? work.prestations
      const profile = (TRADE_LINE_PROFILES[work.code] ?? TRADE_LINE_PROFILES['PLO']!)[0]!
      targetLots.forEach((targetLot, idx) => {
        emitRow(work, idx + 1, {
          lot: targetLot.id,
          etage: '',
          entree: '',
          batiment: '',
          residence: '',
          label: `${baseLabel} (lot ${targetLot.id})`,
          quantite: String(workLinesRng.int(profile.minQty, profile.maxQty)),
          unite: profile.unite,
          compte: profile.compte,
          recuperable: profile.recuperable,
          tva: spec.tva,
          engageHtCents: engageParts[idx]!,
          factureHtCents: billed.ht[idx]!,
          factureTtcCents: billed.ttc[idx]!
        })
      })
      continue
    }

    // 3. Commande soldée incluant une ligne négative de remise commerciale (somme exacte préservée)
    if (
      !hasDiscount &&
      work.soldeLe !== '' &&
      work.factureHtCents !== null &&
      work.factureTtcCents !== null &&
      work.code !== 'NUI' &&
      spec.tva === 10 &&
      work.engageHtCents >= 40_000
    ) {
      hasDiscount = true
      const discountHt = -3500
      const discountTtc = -3850
      const rawLines = work.prestations
        .split('\n')
        .map((l) => l.trim())
        .filter(Boolean)
      const posWeights = rawLines.map((_, idx) => (idx === 0 ? 0.65 : 0.35))
      const posTvas = rawLines.map(() => spec.tva)
      const posEngage = splitCents(work.engageHtCents - discountHt, posWeights)
      const posBilled = splitFactureWithTva(
        work.factureHtCents - discountHt,
        work.factureTtcCents - discountTtc,
        posTvas,
        posWeights
      )
      const profiles = TRADE_LINE_PROFILES[work.code] ?? TRADE_LINE_PROFILES['PLO']!
      rawLines.forEach((label, idx) => {
        const profile = profiles[idx % profiles.length]!
        emitRow(work, idx + 1, {
          lot: work.lot,
          etage: work.etage,
          entree: work.entree,
          batiment: baseBatiment,
          residence: work.residence,
          label,
          quantite: String(workLinesRng.int(profile.minQty, profile.maxQty)),
          unite: profile.unite,
          compte: profile.compte,
          recuperable: profile.recuperable,
          tva: spec.tva,
          engageHtCents: posEngage[idx]!,
          factureHtCents: posBilled.ht[idx]!,
          factureTtcCents: posBilled.ttc[idx]!
        })
      })
      emitRow(work, rawLines.length + 1, {
        lot: work.lot,
        etage: work.etage,
        entree: work.entree,
        batiment: baseBatiment,
        residence: work.residence,
        label: 'Remise commerciale fidélité marché BPU',
        quantite: '-1',
        unite: 'forfait',
        compte: '61522',
        recuperable: false,
        tva: spec.tva,
        engageHtCents: discountHt,
        factureHtCents: discountHt,
        factureTtcCents: discountTtc
      })
      continue
    }

    // 4. Ventilation standard 1..N lignes depuis work.prestations
    const rawLines = work.prestations
      .split('\n')
      .map((l) => l.trim())
      .filter(Boolean)
    const lines = rawLines.length > 0 ? rawLines : [work.prestations]
    const weights = lines.map((_, idx) =>
      lines.length === 1 ? 1 : idx === 0 ? 0.55 + workLinesRng.next() * 0.2 : 0.35
    )
    const tvas = lines.map(() => spec.tva)
    const engageParts = splitCents(work.engageHtCents, weights)
    const billed = splitFactureWithTva(work.factureHtCents, work.factureTtcCents, tvas, weights)
    const profiles = TRADE_LINE_PROFILES[work.code] ?? TRADE_LINE_PROFILES['PLO']!

    lines.forEach((label, idx) => {
      const profile = profiles[idx % profiles.length]!
      emitRow(work, idx + 1, {
        lot: work.lot,
        etage: work.etage,
        entree: work.entree,
        batiment: baseBatiment,
        residence: work.residence,
        label,
        quantite: String(workLinesRng.int(profile.minQty, profile.maxQty)),
        unite: profile.unite,
        compte: profile.compte,
        recuperable: profile.recuperable,
        tva: spec.tva,
        engageHtCents: engageParts[idx]!,
        factureHtCents: billed.ht[idx]!,
        factureTtcCents: billed.ttc[idx]!
      })
    })
  }

  return rows
}

export function generateCoreData(today: string): CoreData {
  const rng = createRng(20260401)
  const residenceById = new Map(RESIDENCES.map((residence) => [residence.id, residence]))
  const extractionStamp = `${today}T06:00:00`
  const yesterday = addDays(today, -1)

  const buildings: BuildingPlace[] = BUILDINGS.map((def) => {
    const residence = residenceById.get(def.residenceId)!
    const sector = SECTORS[residence.sector]
    const agency = AGENCIES[sector.agency]
    const municipality = MUNICIPALITIES[residence.municipality]
    return {
      def,
      residenceName: residence.name,
      inseeCode: municipality.inseeCode,
      qpv: residence.qpv,
      gestionHierarchy: `${agency.name} > ${sector.name}`,
      serviceHierarchy: `direction_relation_client > ${agency.name} > ${sector.name}`,
      patrimoineServiceHierarchy: `direction_patrimoine > ${agency.name} > ${sector.name}`
    }
  })

  // --- Couche 1 : Patrimoine strictement cohérent par bâtiment ---
  const lots: Lot[] = []
  const lotById = new Map<string, Lot>()
  let lotSeq = 1
  let rplsSeq = 1042

  function makeLot(lot: Lot) {
    lots.push(lot)
    lotById.set(lot.id, lot)
  }

  for (const b of buildings) {
    const statut: StatutPatrimonial =
      b.def.role === 'vente'
        ? 'a_vendre'
        : b.def.role === 'rehab'
          ? 'en_rehabilitation'
          : b.def.role === 'demolir'
            ? 'a_demolir'
            : b.def.role === 'livrer'
              ? 'a_livrer'
              : b.def.role === 'hors_exploitation'
                ? 'hors_exploitation'
                : b.def.role === 'sorti'
                  ? 'sorti_du_patrimoine'
                  : 'en_exploitation'
    const unbilled =
      statut === 'a_livrer' || statut === 'hors_exploitation' || statut === 'sorti_du_patrimoine'
    const nature: Nature =
      b.def.role === 'foyer'
        ? 'logement_foyer'
        : b.def.role === 'hors_exploitation'
          ? 'logement_fonction'
          : 'logement'

    for (let u = 0; u < b.def.units; u++) {
      const id = `LOT-${pad4(lotSeq++)}`
      const entree = b.def.entries[u % b.def.entries.length]!
      const etage = u % (b.def.floors + 1)
      const spec = b.def.role === 'foyer' ? HOUSING_SPECS[0] : rng.pick(HOUSING_SPECS)
      const area = spec.baseArea + rng.int(-2, spec.spread)
      const funding: FundingCode | '' = unbilled ? '' : rng.pick(b.def.funding)
      const rate = funding
        ? rng.int(RENT_CENTS_PER_SQM[funding].min, RENT_CENTS_PER_SQM[funding].max)
        : 0
      const rentCents = unbilled ? 0 : Math.round((area * rate) / 10) * 10
      const baseCharges =
        area * 115 +
        (b.def.heating === 'collectif' ? 2800 : 800) +
        (b.def.elevator ? 1200 : 0) +
        rng.int(-300, 400)
      const chargesCents = unbilled ? 0 : Math.max(1500, Math.round(baseCharges / 10) * 10)
      const dpe = unbilled ? '' : dpeForYear(b.def.year, rng)
      const staleDpe = !unbilled && b.def.year < 2005 && rng.chance(0.09)
      const dateDpe = unbilled
        ? ''
        : staleDpe
          ? `${rng.int(2017, 2020)}-${pad2(rng.int(1, 12))}-${pad2(rng.int(1, 28))}`
          : addDays(today, -rng.int(60, 1400))
      const pmrEligible = etage === 0 || b.def.elevator
      const pmr = pmrEligible && rng.chance(0.16)
      const rpls = unbilled ? '' : `0${String(21_000_000 + rplsSeq++).padStart(8, '0')}`

      makeLot({
        id,
        building: b,
        entree,
        etage,
        nature,
        occupant: '',
        statut,
        pieces: String(spec.rooms),
        surface: String(area),
        financement: funding,
        loyer: unbilled ? '' : euros(rentCents),
        charges: unbilled ? '' : euros(chargesCents),
        rpls,
        dpe,
        dateDpe,
        pmr
      })
    }

    const annexNatures = ['garage', 'parking', 'box', 'cave'] as const
    for (let a = 0; a < b.def.annexes; a++) {
      const id = `LOT-${pad4(lotSeq++)}`
      const aNature = annexNatures[a % annexNatures.length]!
      const etage = aNature === 'garage' ? 0 : -1
      const entree = b.def.entries[a % b.def.entries.length]!
      const area = aNature === 'cave' ? rng.int(4, 6) : rng.int(12, 16)
      const rentCents =
        aNature === 'cave'
          ? rng.int(14, 22) * 100
          : aNature === 'parking'
            ? rng.int(28, 38) * 100
            : rng.int(42, 62) * 100

      makeLot({
        id,
        building: b,
        entree,
        etage,
        nature: aNature,
        occupant: '',
        statut: b.def.role === 'demolir' || b.def.role === 'vente' ? statut : 'en_exploitation',
        pieces: '',
        surface: String(area),
        financement: '',
        loyer: unbilled ? '' : euros(rentCents),
        charges: unbilled ? '' : '0.00',
        rpls: '',
        dpe: '',
        dateDpe: '',
        pmr: null
      })
    }

    for (let c = 0; c < (b.def.commerces ?? 0); c++) {
      const id = `LOT-${pad4(lotSeq++)}`
      const area = rng.int(65, 130)
      makeLot({
        id,
        building: b,
        entree: 'A',
        etage: 0,
        nature: 'commerce',
        occupant: '',
        statut: 'en_exploitation',
        pieces: '',
        surface: String(area),
        financement: '',
        loyer: euros(area * rng.int(1150, 1450)),
        charges: euros(area * 120),
        rpls: '',
        dpe: '',
        dateDpe: '',
        pmr: true
      })
    }

    for (let o = 0; o < (b.def.autres ?? 0); o++) {
      const id = `LOT-${pad4(lotSeq++)}`
      const isHorsExploit = b.def.role === 'hors_exploitation'
      makeLot({
        id,
        building: b,
        entree: 'A',
        etage: 0,
        nature: 'autre',
        occupant: '',
        statut: isHorsExploit ? 'hors_exploitation' : 'en_exploitation',
        pieces: '',
        surface: String(rng.int(25, 45)),
        financement: '',
        loyer: isHorsExploit ? '' : euros(rng.int(120, 220) * 100),
        charges: isHorsExploit ? '' : '15.00',
        rpls: '',
        dpe: '',
        dateDpe: '',
        pmr: null
      })
    }
  }

  // --- Vivier de personnes & générateurs ---
  let personSeq = 1
  let leaseSeq = 1
  let clientSeq = 1
  let candSeq = 1
  let workSeq = 1
  let sneSeq = 4128

  function nextPerson() {
    const n = personSeq++
    const first = FIRST_NAMES[(n * 7 + rng.int(0, 3)) % FIRST_NAMES.length]!
    const last = LAST_NAMES[(n * 11 + Math.floor(n / 15)) % LAST_NAMES.length]!
    return {
      name: `${last} ${first}`,
      email: `${slug(first)}.${slug(last)}.${n}@exemple.fr`,
      phone: `+3363998${String(n).padStart(4, '0')}`
    }
  }

  function nextSne(): string {
    return `0210000${String(sneSeq++).padStart(5, '0')}`
  }
  function nextClientId(): string {
    return `CLI-${pad4(clientSeq++)}`
  }
  function nextBailId(): string {
    return `BAIL-${pad4(leaseSeq++)}`
  }

  const baux: Bail[] = []
  const candidatures: Cand[] = []
  const travaux: Work[] = []
  const workById = new Map<string, Work>()
  const claims: Claim[] = []
  const entries: Entry[] = []

  type LeaseOpts = {
    lot: Lot
    debut: string
    profile: Profile
    client?: string
    occupy?: boolean
    fin?: string
    liberation?: string
    conge?: string
    preEdl?: string
    edlOut?: string
    nom?: string
    coNames?: string[]
    emails?: string[]
    phones?: string[]
    type?: TypeTitulaire
    candidature?: string
    signature?: string
    ede?: string
    motif?: string
    finAssurance?: string
    paymentLabel?: (typeof PAYMENT_LABELS)[number]
    hasNextBill?: boolean
    assuranceLedger?: boolean
    commandement?: boolean
    spice?: boolean
  }

  function addLease(opts: LeaseOpts): Bail {
    const p = opts.nom !== undefined ? null : nextPerson()
    const id = nextBailId()
    const defaultSig = clampDate(addDays(opts.debut, -rng.int(7, 21)), today)
    const fin = opts.fin ?? ''
    const occupy = opts.occupy !== undefined ? opts.occupy : opts.debut <= today
    const defaultLiberation = !occupy && fin !== '' && fin <= today ? fin : ''

    const bail: Bail = {
      id,
      client: opts.client ?? nextClientId(),
      lot: opts.lot.id,
      annexLots: [],
      candidature: opts.candidature ?? '',
      type: opts.type ?? 'personne_physique',
      nom: opts.nom ?? p?.name ?? '',
      coNames: opts.coNames ?? [],
      emails: opts.emails !== undefined ? opts.emails : p ? [p.email] : [],
      phones: opts.phones !== undefined ? opts.phones : p ? [p.phone] : [],
      signature: opts.signature ?? defaultSig,
      debut: opts.debut,
      ede: opts.ede ?? (opts.debut <= today ? opts.debut : ''),
      conge: opts.conge ?? '',
      preEdl: opts.preEdl ?? '',
      edlOut: opts.edlOut ?? '',
      fin,
      liberation: opts.liberation !== undefined ? opts.liberation : defaultLiberation,
      motif: opts.motif ?? (fin ? 'conge_locataire' : ''),
      finAssurance: opts.finAssurance ?? '',
      paymentLabel: opts.paymentLabel ?? rng.pick(PAYMENT_LABELS),
      profile: opts.profile,
      hasNextBill: opts.hasNextBill ?? false,
      assuranceLedger: opts.assuranceLedger ?? false,
      commandement: opts.commandement ?? false,
      spice: opts.spice ?? false,
      workRepairId: ''
    }
    baux.push(bail)
    if (occupy) opts.lot.occupant = bail.id
    return bail
  }

  const providersByTrade = new Map<string, (typeof PROVIDERS)[number][]>()
  for (const provider of PROVIDERS) {
    for (const trade of provider.trades) {
      let list = providersByTrade.get(trade)
      if (!list) {
        list = []
        providersByTrade.set(trade, list)
      }
      list.push(provider)
    }
  }
  function pickProvider(code: string) {
    return rng.pick(providersByTrade.get(code) ?? PROVIDERS)
  }

  function addWork(opts: {
    building: BuildingPlace
    lot?: Lot
    residenceOnly?: boolean
    entree?: string
    etage?: string
    bail?: string
    reclamation?: string
    contexte: TravauxContexte
    code: string
    cree: string
    debutTheorique?: string
    finTheorique?: string
    debutReel?: string
    finReelle?: string
    engageHtCents?: number
    billingState?: 'unbilled' | 'partial' | 'settled'
  }): Work {
    const spec = TRADE_SPECS[opts.code] ?? TRADE_SPECS['PLO']!
    const provider = pickProvider(opts.code)
    const engageHtCents = opts.engageHtCents ?? rng.int(spec.minEuros * 100, spec.maxEuros * 100)
    const finished = Boolean(opts.finReelle && opts.finReelle <= today)
    const state =
      opts.billingState ??
      (finished
        ? rng.chance(0.8)
          ? 'settled'
          : 'partial'
        : opts.debutReel
          ? 'partial'
          : 'unbilled')

    let factureHtCents: number | null = null
    let factureTtcCents: number | null = null
    let soldeLe = ''
    if (state === 'settled') {
      factureHtCents = Math.round(engageHtCents * (0.94 + rng.next() * 0.14))
      factureTtcCents = Math.round(factureHtCents * (1 + spec.tva / 100))
      soldeLe = clampDate(addDays(opts.finReelle || opts.cree, rng.int(5, 18)), today)
    } else if (state === 'partial') {
      factureHtCents = Math.round(engageHtCents * 0.4)
      factureTtcCents = Math.round(factureHtCents * (1 + spec.tva / 100))
    }

    const work: Work = {
      id: `BDC-${today.slice(0, 4)}-${pad4(workSeq++)}`,
      building: opts.building,
      lot: opts.lot?.id ?? '',
      residence: opts.residenceOnly ? opts.building.residenceName : '',
      entree: opts.lot || opts.residenceOnly ? '' : (opts.entree ?? ''),
      etage: opts.lot || opts.residenceOnly ? '' : (opts.etage ?? ''),
      bail: opts.bail ?? '',
      reclamation: opts.reclamation ?? '',
      contexte: opts.contexte,
      code: opts.code,
      engageHtCents,
      factureHtCents,
      factureTtcCents,
      soldeLe,
      providerId: provider.id,
      providerName: provider.name,
      cree: opts.cree,
      debutTheorique: opts.debutTheorique ?? '',
      finTheorique: opts.finTheorique ?? '',
      debutReel: opts.debutReel ?? '',
      finReelle: opts.finReelle ?? '',
      prestations: rng.pick(spec.tasks)
    }
    travaux.push(work)
    workById.set(work.id, work)
    return work
  }

  function addCandidate(
    lot: Lot,
    overrides: Partial<Omit<Cand, 'id' | 'lot'>> & { cree: string }
  ): Cand {
    const p = nextPerson()
    const autoCo =
      overrides.nom === undefined && overrides.coNames === undefined && rng.chance(0.25)
    const co = autoCo ? nextPerson() : null
    const cand: Cand = {
      id: `PROP-${today.slice(0, 4)}-${pad4(candSeq++)}`,
      lot: lot.id,
      client: overrides.client ?? '',
      sne: overrides.sne ?? nextSne(),
      contingent: overrides.contingent ?? rng.pick(CONTINGENTS),
      nom: overrides.nom ?? p.name,
      coNames: overrides.coNames ?? (co ? [co.name] : []),
      emails: overrides.emails ?? (co ? [p.email, co.email] : [p.email]),
      phones: overrides.phones ?? (co ? [p.phone, co.phone] : [p.phone]),
      cree: overrides.cree,
      expire: overrides.expire ?? addDays(overrides.cree, 45),
      visite: overrides.visite ?? '',
      accepte: overrides.accepte ?? '',
      refuse: overrides.refuse ?? '',
      motifs: overrides.motifs ?? [],
      inscrit: overrides.inscrit ?? '',
      caleol: overrides.caleol ?? '',
      decision: overrides.decision ?? '',
      rang: overrides.rang ?? ''
    }
    candidatures.push(cand)
    return cand
  }

  // --- Pools de lots disponibles ---
  const usedLots = new Set<string>()
  function take(predicate: (lot: Lot) => boolean): Lot {
    const found = lots.find((lot) => !usedLots.has(lot.id) && predicate(lot))
    if (!found) throw new Error('plus assez de lots dans le pool')
    usedLots.add(found.id)
    return found
  }
  function isStandardHousing(lot: Lot) {
    return lot.nature === 'logement' && lot.statut === 'en_exploitation'
  }

  // =========================================================================
  // SCÉNARIOS RELOCATION (vacants, préavis, baux signés, OSDT, CALEOL)
  // =========================================================================

  function makeOutgoing(
    lot: Lot,
    finDaysOffset: number,
    profile: Profile = 'ex_settled',
    extra?: Partial<LeaseOpts>
  ): Bail {
    const fin = addDays(today, finDaysOffset)
    const duration = rng.int(750, 3200)
    const noticeDays = rng.chance(0.4) ? 30 : 90
    const occupied = fin >= today
    return addLease({
      lot,
      debut: addDays(fin, -duration),
      fin,
      liberation: occupied ? '' : fin,
      conge: clampDate(addDays(fin, -noticeDays), today),
      preEdl: addDays(fin, -rng.int(12, 25)),
      edlOut: fin <= today ? fin : '',
      profile,
      occupy: occupied,
      ...extra
    })
  }

  function addRelocationWorks(
    lot: Lot,
    outgoing: Bail,
    mode: 'mixed' | 'all_states' | 'conflict' | 'diagnostics',
    inDebut?: string
  ) {
    const year = lot.building.def.year
    if (mode === 'all_states') {
      addWork({
        building: lot.building,
        lot,
        bail: outgoing.id,
        contexte: 'relocation',
        code: 'PLO',
        cree: addDays(today, -40),
        debutTheorique: addDays(today, -32),
        finTheorique: addDays(today, -6),
        debutReel: addDays(today, -30),
        finReelle: addDays(today, -4),
        billingState: 'settled'
      })
      addWork({
        building: lot.building,
        lot,
        bail: outgoing.id,
        contexte: 'relocation',
        code: 'ELE',
        cree: addDays(today, -28),
        debutTheorique: addDays(today, -16),
        finTheorique: addDays(today, -3),
        billingState: 'unbilled'
      })
      addWork({
        building: lot.building,
        lot,
        bail: outgoing.id,
        contexte: 'relocation',
        code: 'PEI',
        cree: addDays(today, -12),
        debutTheorique: addDays(today, -5),
        finTheorique: addDays(today, 14),
        debutReel: addDays(today, -5),
        billingState: 'partial'
      })
      addWork({
        building: lot.building,
        lot,
        bail: outgoing.id,
        contexte: 'relocation',
        code: 'SOL',
        cree: addDays(today, -3),
        debutTheorique: addDays(today, 4),
        finTheorique: addDays(today, 22),
        billingState: 'unbilled'
      })
      return
    }
    if (mode === 'diagnostics') {
      const codes =
        year < 1949
          ? ['PLB', 'AMI', 'DPE', 'DEL', 'DGZ', 'DDT', 'NUI']
          : ['AMI', 'DPE', 'DEL', 'DGZ', 'DDT', 'NUI']
      for (const code of codes) {
        addWork({
          building: lot.building,
          lot,
          bail: outgoing.id,
          contexte: 'relocation',
          code,
          cree: addDays(today, -25),
          debutTheorique: addDays(today, -15),
          finTheorique: addDays(today, -8),
          debutReel: addDays(today, -15),
          finReelle: addDays(today, -7),
          billingState: 'settled'
        })
      }
      return
    }
    if (mode === 'conflict' && inDebut) {
      addWork({
        building: lot.building,
        lot,
        bail: outgoing.id,
        contexte: 'relocation',
        code: 'PLO',
        cree: addDays(today, -14),
        debutTheorique: addDays(today, -4),
        finTheorique: addDays(inDebut, 18),
        debutReel: addDays(today, -4),
        billingState: 'partial'
      })
      addWork({
        building: lot.building,
        lot,
        bail: outgoing.id,
        contexte: 'relocation',
        code: 'PEI',
        cree: addDays(today, -22),
        debutTheorique: addDays(today, -15),
        finTheorique: addDays(inDebut, -2),
        debutReel: addDays(today, -15),
        finReelle: addDays(today, -2),
        billingState: 'settled'
      })
      return
    }
    const trades = rng.chance(0.5) ? ['PLO', 'PEI'] : ['ELE', 'SOL', 'NET']
    if (year < 1949 && rng.chance(0.5)) trades.unshift('PLB')
    else if (year < 1997 && rng.chance(0.4)) trades.unshift('AMI')
    for (const code of trades) {
      const status = rng.pick(['done', 'ongoing', 'pending', 'late'] as const)
      if (status === 'done') {
        addWork({
          building: lot.building,
          lot,
          bail: outgoing.id,
          contexte: 'relocation',
          code,
          cree: addDays(today, -25),
          debutTheorique: addDays(today, -18),
          finTheorique: addDays(today, -4),
          debutReel: addDays(today, -17),
          finReelle: addDays(today, -3)
        })
      } else if (status === 'ongoing') {
        addWork({
          building: lot.building,
          lot,
          bail: outgoing.id,
          contexte: 'relocation',
          code,
          cree: addDays(today, -10),
          debutTheorique: addDays(today, -3),
          finTheorique: addDays(today, 12),
          debutReel: addDays(today, -3)
        })
      } else if (status === 'late') {
        addWork({
          building: lot.building,
          lot,
          bail: outgoing.id,
          contexte: 'relocation',
          code,
          cree: addDays(today, -24),
          debutTheorique: addDays(today, -14),
          finTheorique: addDays(today, -2)
        })
      } else {
        addWork({
          building: lot.building,
          lot,
          bail: outgoing.id,
          contexte: 'relocation',
          code,
          cree: addDays(today, -3),
          debutTheorique: addDays(today, 3),
          finTheorique: addDays(today, 18)
        })
      }
    }
  }

  // 22 logements vacants : 7 courts, 7 moyens, 6 longs, 2 1re mise en location
  const sharedHouseholdSne = nextSne()
  const shortVacancies = [5, 8, 12, 16, 20, 24, 27]
  shortVacancies.forEach((days, i) => {
    const lot = take((l) => isStandardHousing(l) && (i === 0 ? l.building.def.year < 1949 : true))
    // Cas métier valide : remise de clés anticipée (liberation_physique_le < fin_juridique_bail_le) sur i === 2
    const out = makeOutgoing(
      lot,
      -days,
      'ex_settled',
      i === 2 ? { liberation: addDays(today, -days - 4) } : undefined
    )
    addRelocationWorks(lot, out, i === 0 ? 'diagnostics' : 'mixed')
    if (i === 1) return // 0 candidature active
    if (i === 0) {
      // Séance CALEOL prévue dans le futur (decision_caleol = null -> futur autorisé)
      addCandidate(lot, {
        sne: sharedHouseholdSne,
        contingent: 'prefecture',
        cree: addDays(today, -12),
        visite: addDays(today, -6),
        inscrit: addDays(today, -2),
        caleol: addDays(today, 11)
      })
      addCandidate(lot, {
        contingent: 'action_logement',
        cree: addDays(today, -8),
        visite: addDays(today, 3),
        inscrit: addDays(today, -1)
      })
    } else if (i === 2) {
      addCandidate(lot, {
        sne: sharedHouseholdSne,
        contingent: 'bailleur',
        cree: addDays(today, -7),
        visite: addDays(today, -2)
      })
    } else {
      addCandidate(lot, {
        cree: addDays(today, -days + 2),
        visite: i % 2 === 0 ? addDays(today, -2) : addDays(today, 2),
        inscrit: addDays(today, -1)
      })
    }
  })

  const mediumVacancies = [30, 34, 40, 45, 50, 55, 60]
  mediumVacancies.forEach((days, i) => {
    const lot = take((l) => isStandardHousing(l) && (i === 0 ? l.building.def.year < 1949 : true))
    // Cas métier valide : départ post-OSDT (liberation_physique_le > fin_juridique_bail_le) sur i === 3
    const out = makeOutgoing(
      lot,
      -days,
      i % 3 === 0 ? 'ex_debt' : 'ex_settled',
      i === 3
        ? {
            fin: addDays(today, -days - 25),
            liberation: addDays(today, -days),
            motif: 'expulsion'
          }
        : undefined
    )
    addRelocationWorks(lot, out, i === 0 ? 'diagnostics' : 'mixed')
    if (i === 1) {
      // Rangs CALEOL 1, 2, 3 (attribue + attribue_sous_reserve)
      for (const [rank, decision] of [
        ['1', 'attribue'],
        ['2', 'attribue_sous_reserve'],
        ['3', 'attribue']
      ] as const) {
        addCandidate(lot, {
          contingent: rank === '1' ? 'collectivite' : 'fonctionnaires',
          cree: addDays(today, -28),
          visite: addDays(today, -18),
          inscrit: addDays(today, -20),
          caleol: addDays(today, -4),
          decision,
          rang: rank
        })
      }
    } else {
      addCandidate(lot, {
        cree: addDays(today, -22),
        visite: addDays(today, -12),
        inscrit: addDays(today, -10),
        caleol: addDays(today, 5)
      })
      addCandidate(lot, {
        cree: addDays(today, -30),
        visite: addDays(today, -20),
        refuse: addDays(today, -15),
        motifs: ['Loyer jugé trop élevé après visite', 'Configuration des pièces inadaptée']
      })
    }
  })

  const longVacancies = [95, 108, 120, 135, 150, 175]
  longVacancies.forEach((days, i) => {
    const lot = take((l) => isStandardHousing(l) && (i === 0 ? l.building.def.year < 1997 : true))
    const out = makeOutgoing(lot, -days, i < 3 ? 'ex_debt' : 'ex_settled')
    addRelocationWorks(lot, out, i === 0 ? 'all_states' : 'mixed')
    if (i === 0) {
      // Désistement post-CALEOL + expirée + rejetée + ajournée + non attribuée
      addCandidate(lot, {
        contingent: 'prefecture',
        cree: addDays(today, -45),
        expire: '',
        visite: addDays(today, -30),
        accepte: addDays(today, -25),
        refuse: addDays(today, -6),
        motifs: ['Désistement après attribution en commission', 'Budget insuffisant'],
        inscrit: addDays(today, -28),
        caleol: addDays(today, -20),
        decision: 'attribue',
        rang: '1'
      })
      addCandidate(lot, {
        contingent: 'autre',
        cree: addDays(today, -40),
        expire: addDays(today, -4)
      })
      addCandidate(lot, {
        contingent: 'action_logement',
        cree: addDays(today, -35),
        expire: '',
        visite: addDays(today, -22),
        inscrit: addDays(today, -24),
        caleol: addDays(today, -5),
        decision: 'rejete_irrecevable'
      })
      addCandidate(lot, {
        contingent: 'collectivite',
        cree: addDays(today, -32),
        expire: '',
        visite: addDays(today, -20),
        inscrit: addDays(today, -19),
        caleol: addDays(today, -10),
        decision: 'ajourne'
      })
      addCandidate(lot, {
        contingent: 'bailleur',
        cree: addDays(today, -30),
        expire: '',
        visite: addDays(today, -14),
        inscrit: addDays(today, -12),
        caleol: addDays(today, -8),
        decision: 'non_attribue'
      })
    } else if (i % 2 === 1) {
      addCandidate(lot, {
        cree: addDays(today, -20),
        visite: addDays(today, -8),
        inscrit: addDays(today, -6)
      })
    }
  })

  // 2 vacants 1re mise en location (BAT-29, 2023)
  for (let i = 0; i < 2; i++) {
    const lot = take((l) => isStandardHousing(l) && l.building.def.id === 'BAT-29')
    if (i === 0) {
      addCandidate(lot, {
        cree: addDays(today, -10),
        visite: addDays(today, 2),
        inscrit: addDays(today, -3)
      })
    }
  }

  // 12 préavis en cours (liberation_physique_le null, fin_juridique_bail_le >= today)
  const noticeSpecs: Array<[number, 'done' | 'planned' | 'none', boolean]> = [
    [72, 'done', true],
    [58, 'done', true],
    [44, 'planned', true],
    [36, 'none', false],
    [26, 'done', true],
    [22, 'none', false],
    [18, 'none', false],
    [15, 'planned', true],
    [12, 'done', false],
    [9, 'none', true],
    [6, 'planned', false],
    [3, 'done', true]
  ]
  for (const [daysLeft, visit, hasCand] of noticeSpecs) {
    const lot = take(isStandardHousing)
    const fin = addDays(today, daysLeft)
    const out = addLease({
      lot,
      debut: addDays(fin, -rng.int(900, 3000)),
      fin,
      conge: clampDate(addDays(fin, daysLeft > 30 ? -90 : -30), today),
      preEdl:
        visit === 'done'
          ? addDays(today, -rng.int(3, 10))
          : visit === 'planned'
            ? addDays(today, rng.int(2, 6))
            : '',
      edlOut: daysLeft <= 15 ? fin : '',
      profile: 'current'
    })
    if (hasCand) {
      addCandidate(lot, {
        cree: addDays(today, -8),
        visite: addDays(today, 2),
        inscrit: daysLeft < 20 ? addDays(today, -2) : ''
      })
    }
    if (daysLeft <= 20) {
      addWork({
        building: lot.building,
        lot,
        bail: out.id,
        contexte: 'relocation',
        code: 'PEI',
        cree: addDays(today, -2),
        debutTheorique: addDays(fin, 2),
        finTheorique: addDays(fin, 12),
        billingState: 'unbilled'
      })
    }
  }

  // 10 nouveaux baux signés : 4 depuis vacant (futurs), 4 depuis préavis (futurs), 2 depuis 1re mise en loc
  for (let i = 0; i < 4; i++) {
    const lot = take(isStandardHousing)
    const out = makeOutgoing(lot, -rng.int(18, 42))
    const inDebut = addDays(today, rng.int(8, 22))
    const winner = addCandidate(lot, {
      cree: addDays(today, -26),
      visite: addDays(today, -18),
      accepte: addDays(today, -10),
      inscrit: addDays(today, -15),
      caleol: addDays(today, -7),
      decision: 'attribue',
      rang: '1'
    })
    addLease({
      lot,
      debut: inDebut,
      candidature: winner.id,
      nom: winner.nom,
      coNames: winner.coNames,
      emails: winner.emails,
      phones: winner.phones,
      signature: addDays(today, -2),
      ede: inDebut,
      profile: 'incoming',
      occupy: false
    })
    addRelocationWorks(lot, out, i < 2 ? 'conflict' : 'mixed', inDebut)
  }

  for (let i = 0; i < 4; i++) {
    const lot = take(isStandardHousing)
    const fin = addDays(today, rng.int(10, 24))
    addLease({
      lot,
      debut: addDays(fin, -rng.int(1100, 2600)),
      fin,
      conge: clampDate(addDays(fin, -90), today),
      preEdl: addDays(today, -8),
      profile: 'current'
    })
    const inDebut = addDays(fin, rng.int(6, 14))
    const winner = addCandidate(lot, {
      cree: addDays(today, -20),
      visite: addDays(today, -12),
      accepte: addDays(today, -5),
      inscrit: addDays(today, -10),
      caleol: addDays(today, -4),
      decision: 'attribue',
      rang: '1'
    })
    addLease({
      lot,
      debut: inDebut,
      candidature: winner.id,
      nom: winner.nom,
      coNames: winner.coNames,
      emails: winner.emails,
      phones: winner.phones,
      signature: addDays(today, -1),
      ede: inDebut,
      profile: 'incoming',
      occupy: false
    })
  }

  for (let i = 0; i < 2; i++) {
    const lot = take((l) => isStandardHousing(l) && l.building.def.id === 'BAT-29')
    const inDebut = i === 0 ? addDays(today, 10) : addDays(today, -4)
    const winner = addCandidate(lot, {
      cree: addDays(today, -25),
      visite: addDays(today, -16),
      accepte: addDays(today, -9),
      inscrit: addDays(today, -14),
      caleol: addDays(today, -8),
      decision: 'attribue',
      rang: '1'
    })
    // Cas métier valide sur i === 1 : signature régularisée après entrée (signature_bail_le > debut_bail_le)
    addLease({
      lot,
      debut: inDebut,
      candidature: winner.id,
      nom: winner.nom,
      coNames: winner.coNames,
      emails: winner.emails,
      phones: winner.phones,
      signature: i === 1 ? addDays(inDebut, 2) : addDays(today, -2),
      ede: inDebut,
      profile: i === 0 ? 'incoming' : 'current',
      occupy: inDebut <= today
    })
  }

  // 3 OSDT (dont CURIE Marie) : fin_juridique_bail_le < today, liberation_physique_le = '', toujours dans patrimoine.id_bail_occupant
  for (let i = 0; i < 3; i++) {
    const lot = take(isStandardHousing)
    addLease({
      lot,
      ...(i === 0
        ? {
            nom: 'CURIE Marie',
            emails: ['marie.curie@exemple.fr'],
            phones: ['+33639980999']
          }
        : {}),
      debut: addDays(today, -rng.int(1600, 3200)),
      fin: addDays(today, -rng.int(40, 85)),
      liberation: '',
      conge: addDays(today, -rng.int(140, 200)),
      motif: 'resiliation_judiciaire',
      profile: 'osdt',
      occupy: true,
      commandement: true
    })
  }

  // =========================================================================
  // SCÉNARIOS ASSURANCES HABITATION (fenêtre ±40 j, cotitulaires, personnes morales)
  // =========================================================================
  const inProgressOffsets = [
    38, 36, 34, 31, 28, 25, 23, 21, 18, 16, 15, 13, 11, 10, 8, 6, 5, 4, 3, 2, 1, 0
  ]
  inProgressOffsets.forEach((delta, i) => {
    const lot = take(isStandardHousing)
    const debut = debutForOffset(today, delta, rng.int(2, 10))
    const p1 = nextPerson()
    const p2 = nextPerson()
    if (i < 6) {
      addLease({
        lot,
        debut,
        nom: p1.name,
        coNames: [p2.name],
        emails: i < 4 ? [p1.email, p2.email] : [p2.email],
        phones: i < 4 ? [p1.phone, p2.phone] : [p2.phone],
        profile: i === 0 ? 'apl' : 'current'
      })
    } else if (i < 8) {
      const anniv = addDays(today, delta)
      addLease({
        lot,
        debut,
        fin: addDays(anniv, 25),
        conge: addDays(today, -45),
        profile: 'current'
      })
    } else {
      addLease({ lot, debut, profile: 'current' })
    }
  })

  // Baux sans email ou téléphone fixe uniquement (E.164 valide, zéro WARNING)
  for (const [delta, phones] of [
    [35, []],
    [27, []],
    [22, ['+33380102030']],
    [7, ['+33380102031']]
  ] as Array<[number, string[]]>) {
    const lot = take(isStandardHousing)
    addLease({
      lot,
      debut: debutForOffset(today, delta, rng.int(2, 8)),
      emails: [],
      phones,
      profile: 'current'
    })
  }

  for (const delta of [-2, -4, -7, -10, -13, -16, -19, -22, -26, -30, -35, -39]) {
    const lot = take(isStandardHousing)
    addLease({
      lot,
      debut: debutForOffset(today, delta, rng.int(2, 9)),
      profile: delta === -13 ? 'low' : 'current'
    })
  }

  for (const delta of [32, 24, 17, 12, 6, -4, -12, -20]) {
    const lot = take(isStandardHousing)
    const anniv = addDays(today, delta)
    addLease({
      lot,
      debut: debutForOffset(today, delta, rng.int(2, 8)),
      finAssurance: addDays(anniv, rng.int(310, 365)),
      profile: 'current'
    })
  }

  for (const age of [15, 35, 110, 210]) {
    const lot = take(isStandardHousing)
    addLease({ lot, debut: addDays(today, -age), profile: 'current' })
  }
  for (const leap of ['2024-02-29', '2020-02-29']) {
    const lot = take(isStandardHousing)
    addLease({ lot, debut: leap, profile: 'current' })
  }
  for (const orgName of ['Association Relais 21', 'CCAS de Dijon', 'UDAF Côte-d’Or IML']) {
    const lot = take(isStandardHousing)
    addLease({
      lot,
      debut: debutForOffset(today, rng.int(5, 30), 3),
      type: 'personne_morale',
      nom: orgName,
      emails: [`${slug(orgName)}@exemple.fr`],
      phones: ['+33380144500'],
      profile: 'current'
    })
  }
  for (let i = 0; i < 3; i++) {
    const lot = take(isStandardHousing)
    addLease({
      lot,
      debut: debutForOffset(today, 8 + i * 7, 5),
      assuranceLedger: true,
      profile: 'current'
    })
  }

  // =========================================================================
  // SCÉNARIOS IMPAYÉS SPÉCIFIQUES (toutes catégories, tendances, ratios)
  // =========================================================================
  function safeDebut(): string {
    for (let attempt = 0; attempt < 40; attempt++) {
      const d = addDays(today, -rng.int(420, 5200))
      if (nearestAnniversaryOffset(d, today) === null) return d
    }
    return addDays(today, -900)
  }

  const debtShowcase: Array<{ profile: Profile; extra?: Partial<LeaseOpts> }> = [
    { profile: 'low' },
    { profile: 'mid' },
    { profile: 'high' },
    { profile: 'severe', extra: { commandement: true } },
    { profile: 'rising' },
    { profile: 'falling' },
    { profile: 'stable' },
    { profile: 'current', extra: { hasNextBill: true } },
    { profile: 'credit' },
    { profile: 'apl_suspended' },
    { profile: 'high', extra: { spice: true } },
    { profile: 'opening' }
  ]
  for (const item of debtShowcase) {
    const lot = take(isStandardHousing)
    addLease({ lot, debut: safeDebut(), profile: item.profile, ...item.extra })
  }

  // =========================================================================
  // SCÉNARIO VITRINE — BECQUEREL Henri (3 baux : mutation + préavis + garage)
  // =========================================================================
  const showcaseClientId = nextClientId()
  const showcaseCurrentLot = take((l) => isStandardHousing(l) && l.pieces !== '1')
  const showcaseGarageLot = take(
    (l) =>
      ANNEXES.has(l.nature) &&
      l.statut === 'en_exploitation' &&
      l.building.def.id === showcaseCurrentLot.building.def.id
  )

  const showcaseCurrentDebut = addDays(today, -720)
  const showcaseCurrentFin = addDays(today, 45)
  const showcaseCandCurrent = addCandidate(showcaseCurrentLot, {
    client: showcaseClientId,
    nom: 'BECQUEREL Henri',
    emails: ['henri.becquerel@exemple.fr'],
    phones: ['+33639980901'],
    contingent: 'bailleur',
    cree: addDays(showcaseCurrentDebut, -45),
    visite: addDays(showcaseCurrentDebut, -36),
    accepte: addDays(showcaseCurrentDebut, -32),
    inscrit: addDays(showcaseCurrentDebut, -30),
    caleol: addDays(showcaseCurrentDebut, -22),
    decision: 'attribue',
    rang: '1'
  })
  const showcaseCurrentBail = addLease({
    lot: showcaseCurrentLot,
    client: showcaseClientId,
    nom: 'BECQUEREL Henri',
    emails: ['henri.becquerel@exemple.fr'],
    phones: ['+33639980901'],
    candidature: showcaseCandCurrent.id,
    signature: addDays(showcaseCurrentDebut, -12),
    debut: showcaseCurrentDebut,
    ede: showcaseCurrentDebut,
    conge: addDays(today, -25),
    preEdl: addDays(today, -8),
    fin: showcaseCurrentFin,
    motif: 'conge_locataire',
    paymentLabel: 'Prélèvement SEPA',
    profile: 'rising',
    commandement: true
  })

  const showcaseGarageBail = addLease({
    lot: showcaseGarageLot,
    client: showcaseClientId,
    nom: 'BECQUEREL Henri',
    emails: ['henri.becquerel@exemple.fr'],
    phones: ['+33639980901'],
    debut: addDays(today, -420),
    signature: addDays(today, -427),
    ede: addDays(today, -420),
    paymentLabel: 'Prélèvement SEPA',
    profile: 'current'
  })

  // =========================================================================
  // PARC DE FOND : logements, ventes, réhab, démolir, foyer, commerces, annexes
  // =========================================================================
  const remainingStandard = lots.filter((l) => !usedLots.has(l.id) && isStandardHousing(l))
  const activeOccupiedBails: Bail[] = []

  function pickBackgroundProfile(): Profile {
    const r = rng.next()
    if (r < 0.65) return 'current'
    if (r < 0.76) return 'apl'
    if (r < 0.79) return 'credit'
    if (r < 0.85) return 'low'
    if (r < 0.9) return 'mid'
    if (r < 0.93) return 'high'
    if (r < 0.95) return 'rising'
    if (r < 0.97) return 'falling'
    if (r < 0.985) return 'stable'
    return 'severe'
  }

  for (const lot of remainingStandard) {
    usedLots.add(lot.id)
    const profile = pickBackgroundProfile()
    const debut = safeDebut()
    const hasCo = rng.chance(0.16)
    const p1 = nextPerson()
    const p2 = hasCo ? nextPerson() : null
    const contactRoll = rng.next()
    const emails: string[] = []
    if (contactRoll >= 0.04) emails.push(p1.email)
    if (p2 && rng.chance(0.6)) emails.push(p2.email)
    const phones: string[] = []
    if (contactRoll >= 0.04 && contactRoll < 0.07) phones.push('+33380112233')
    else if (contactRoll >= 0.02) phones.push(p1.phone)
    if (p2 && rng.chance(0.6)) phones.push(p2.phone)

    const bail = addLease({
      lot,
      debut,
      nom: p1.name,
      coNames: p2 ? [p2.name] : [],
      emails,
      phones,
      profile,
      hasNextBill: (profile === 'current' || profile === 'apl') && rng.chance(0.45),
      commandement: profile === 'severe' && rng.chance(0.5)
    })
    activeOccupiedBails.push(bail)
  }

  // Lots à statut patrimonial spécial : a_vendre, en_rehabilitation, a_demolir
  const venteLots = lots.filter((l) => !usedLots.has(l.id) && l.statut === 'a_vendre')
  venteLots.forEach((lot, i) => {
    usedLots.add(lot.id)
    if (i < 12)
      addLease({
        lot,
        debut: safeDebut(),
        profile: i === 0 ? 'low' : 'current'
      })
    else makeOutgoing(lot, -rng.int(40, 140), 'ex_settled')
  })

  const rehabLots = lots.filter((l) => !usedLots.has(l.id) && l.statut === 'en_rehabilitation')
  rehabLots.forEach((lot, i) => {
    usedLots.add(lot.id)
    if (i < 9) {
      const b = addLease({ lot, debut: safeDebut(), profile: 'current' })
      addWork({
        building: lot.building,
        lot,
        bail: b.id,
        contexte: 'rehabilitation',
        code: i % 2 === 0 ? 'PEI' : 'ELE',
        cree: addDays(today, -60),
        debutTheorique: addDays(today, -20),
        finTheorique: addDays(today, 35),
        debutReel: addDays(today, -18),
        billingState: 'partial'
      })
    } else {
      const out = makeOutgoing(lot, -rng.int(60, 150))
      addWork({
        building: lot.building,
        lot,
        bail: out.id,
        contexte: 'rehabilitation',
        code: 'CHAU',
        cree: addDays(today, -45),
        debutTheorique: addDays(today, -10),
        finTheorique: addDays(today, 45),
        debutReel: addDays(today, -8),
        billingState: 'partial'
      })
    }
  })

  const demolirLots = lots.filter((l) => !usedLots.has(l.id) && l.statut === 'a_demolir')
  demolirLots.forEach((lot, i) => {
    usedLots.add(lot.id)
    if (i < 3) addLease({ lot, debut: safeDebut(), profile: 'current' })
    else makeOutgoing(lot, -rng.int(120, 320), 'ex_settled')
  })

  // Foyer Darcy (15 logements-foyers)
  for (const lot of lots.filter((l) => !usedLots.has(l.id) && l.nature === 'logement_foyer')) {
    usedLots.add(lot.id)
    addLease({
      lot,
      debut: debutForOffset(today, rng.int(-30, 30), rng.int(1, 5)),
      profile: 'current'
    })
  }

  // Commerces et Autres
  for (const lot of lots.filter((l) => !usedLots.has(l.id) && l.nature === 'commerce')) {
    usedLots.add(lot.id)
    const name = `SARL ${rng.pick(LAST_NAMES)} Services`
    addLease({
      lot,
      debut: safeDebut(),
      type: 'personne_morale',
      nom: name,
      emails: [`${slug(name)}@exemple.fr`],
      phones: ['+33380451200'],
      profile: 'current'
    })
  }
  for (const lot of lots.filter(
    (l) => !usedLots.has(l.id) && l.nature === 'autre' && l.statut === 'en_exploitation'
  )) {
    usedLots.add(lot.id)
    addLease({
      lot,
      debut: safeDebut(),
      type: 'personne_morale',
      nom: 'Association Quartier Actif',
      emails: ['quartier.actif@exemple.fr'],
      phones: ['+33380451299'],
      profile: 'current'
    })
  }

  // Annexes : multi-lots rattachés (baux.ids_lots_annexes + patrimoine.id_bail_occupant), loués isolément, vacants + 1 restitution partielle
  const bailById = new Map(baux.map((b) => [b.id, b]))
  let vacantAnnexCount = 0
  let partialRestitutionDone = false
  let annexWorkDone = false

  for (const annex of lots.filter((l) => !usedLots.has(l.id) && ANNEXES.has(l.nature))) {
    usedLots.add(annex.id)
    if (annex.statut !== 'en_exploitation') continue
    if (vacantAnnexCount < 15) {
      vacantAnnexCount++
      makeOutgoing(annex, -rng.int(12, 110), 'ex_settled')
      continue
    }
    const neighbor = lots.find(
      (l) =>
        l.building.def.id === annex.building.def.id &&
        l.nature === 'logement' &&
        l.occupant !== '' &&
        (bailById.get(l.occupant)?.annexLots.length ?? 2) < 2
    )
    if (neighbor && rng.chance(0.8)) {
      const hostBail = bailById.get(neighbor.occupant)!
      hostBail.annexLots.push(annex.id)
      // Cas métier valide : 1 restitution partielle d’annexe (dans ids_lots_annexes, mais patrimoine.id_bail_occupant = null)
      if (!partialRestitutionDone && hostBail.annexLots.length === 1) {
        partialRestitutionDone = true
      } else {
        annex.occupant = hostBail.id
        // Cas métier valide : travaux sur une annexe du bail (prestations_travaux.id_lot != baux.id_lot_principal)
        if (!annexWorkDone) {
          annexWorkDone = true
          addWork({
            building: annex.building,
            lot: annex,
            bail: hostBail.id,
            contexte: 'entretien_courant',
            code: 'SER',
            cree: addDays(today, -18),
            debutTheorique: addDays(today, -15),
            finTheorique: addDays(today, -10),
            debutReel: addDays(today, -15),
            finReelle: addDays(today, -12),
            billingState: 'settled'
          })
        }
      }
    } else {
      const b = addLease({
        lot: annex,
        debut: safeDebut(),
        profile: 'current'
      })
      bailById.set(b.id, b)
    }
  }

  // --- Historique de baux clôturés + 15 mutations internes ---
  const sortedByRecentDebut = [...activeOccupiedBails].toSorted((a, b) =>
    b.debut.localeCompare(a.debut)
  )
  const mutatedClients = sortedByRecentDebut.slice(0, 15)
  const historyTargets = sortedByRecentDebut.slice(15, 110)
  historyTargets.forEach((currentBail, i) => {
    const lot = lotById.get(currentBail.lot)!
    const mutation = i < mutatedClients.length ? mutatedClients[i]! : null
    const upperBound =
      mutation && mutation.debut < currentBail.debut ? mutation.debut : currentBail.debut
    const fin = addDays(upperBound, -rng.int(7, 45))
    if (fin <= '2005-01-01') return
    const exProfile: Profile = !mutation && i >= 15 && i < 30 ? 'ex_debt' : 'ex_settled'
    const b = addLease({
      lot,
      client: mutation ? mutation.client : undefined,
      nom: mutation ? mutation.nom : undefined,
      emails: mutation ? mutation.emails : undefined,
      phones: mutation ? mutation.phones : undefined,
      debut: addDays(fin, -rng.int(600, 2200)),
      fin,
      liberation: fin,
      conge: addDays(fin, -90),
      edlOut: fin,
      motif: mutation ? 'mutation_interne' : 'conge_locataire',
      profile: exProfile,
      occupy: false
    })
    bailById.set(b.id, b)
  })

  // Rail 1 du scénario vitrine BECQUEREL Henri (ancien bail clôturé par mutation interne)
  const showcaseFormerLot =
    lots.find(
      (l) =>
        isStandardHousing(l) &&
        l.id !== showcaseCurrentLot.id &&
        l.occupant !== '' &&
        (bailById.get(l.occupant)?.debut ?? '') > addDays(showcaseCurrentDebut, -5)
    ) ??
    lots.find((l) => isStandardHousing(l) && l.id !== showcaseCurrentLot.id && l.occupant !== '')!
  const showcaseFormerFin = addDays(showcaseCurrentDebut, -10)
  const showcaseFormerDebut = addDays(showcaseFormerFin, -1480)
  const showcaseCandFormer = addCandidate(showcaseFormerLot, {
    nom: 'BECQUEREL Henri',
    emails: ['henri.becquerel@exemple.fr'],
    phones: ['+33639980901'],
    contingent: 'prefecture',
    cree: addDays(showcaseFormerDebut, -42),
    visite: addDays(showcaseFormerDebut, -34),
    accepte: addDays(showcaseFormerDebut, -30),
    inscrit: addDays(showcaseFormerDebut, -28),
    caleol: addDays(showcaseFormerDebut, -20),
    decision: 'attribue',
    rang: '1'
  })
  const showcaseFormerBail = addLease({
    lot: showcaseFormerLot,
    client: showcaseClientId,
    nom: 'BECQUEREL Henri',
    emails: ['henri.becquerel@exemple.fr'],
    phones: ['+33639980901'],
    candidature: showcaseCandFormer.id,
    signature: addDays(showcaseFormerDebut, -14),
    debut: showcaseFormerDebut,
    ede: showcaseFormerDebut,
    conge: addDays(showcaseFormerFin, -90),
    preEdl: addDays(showcaseFormerFin, -18),
    edlOut: showcaseFormerFin,
    fin: showcaseFormerFin,
    liberation: showcaseFormerFin,
    motif: 'mutation_interne',
    paymentLabel: 'Prélèvement SEPA',
    profile: 'ex_settled',
    occupy: false
  })
  bailById.set(showcaseFormerBail.id, showcaseFormerBail)

  // --- Historique de candidatures sur ~40 baux actifs récents ---
  const recentActive = baux.filter(
    (b) =>
      b.candidature === '' &&
      b.type === 'personne_physique' &&
      b.fin === '' &&
      b.debut <= today &&
      b.debut >= addDays(today, -1800)
  )
  for (const bail of recentActive.slice(0, 40)) {
    const lot = lotById.get(bail.lot)!
    const cree = addDays(bail.debut, -rng.int(35, 65))
    const fallbackPerson = nextPerson()
    const winner = addCandidate(lot, {
      nom: bail.nom,
      coNames: bail.coNames,
      emails: bail.emails.length > 0 ? bail.emails : [fallbackPerson.email],
      phones: bail.phones.length > 0 ? bail.phones : [fallbackPerson.phone],
      cree,
      visite: addDays(cree, 7),
      accepte: addDays(cree, 10),
      inscrit: addDays(cree, 12),
      caleol: addDays(cree, 18),
      decision: 'attribue',
      rang: '1'
    })
    bail.candidature = winner.id

    const competitors = rng.int(1, 2)
    for (let k = 0; k < competitors; k++) {
      const refused = rng.chance(0.55)
      addCandidate(lot, {
        cree: addDays(cree, rng.int(1, 5)),
        visite: addDays(cree, 9),
        refuse: refused ? addDays(cree, 11) : '',
        motifs: refused
          ? rng.pick([
              ['Loyer au-dessus du budget'],
              ['Configuration des pièces'],
              ['Loyer au-dessus du budget', 'Configuration des pièces'],
              ['Éloignement lieu de travail', 'Scolarité des enfants']
            ] as readonly string[][])
          : [],
        inscrit: refused ? '' : addDays(cree, 12),
        caleol: refused ? '' : addDays(cree, 18),
        decision: refused ? '' : k === 0 ? 'non_attribue' : 'rejete_irrecevable'
      })
    }
  }

  // =========================================================================
  // COUCHE RÉCLAMATIONS (~240 affaires sur 12 mois)
  // =========================================================================
  const occupiedHousing = lots.filter((l) => l.occupant !== '' && HOUSED.has(l.nature))
  for (const b of baux) bailById.set(b.id, b)
  let claimSeq = 1

  function addClaim(template: (typeof CLAIM_TEMPLATES)[number], ageDays: number, open: boolean) {
    const id = `REC-${today.slice(0, 4)}-${pad4(claimSeq++)}`
    const creeDay = clampDate(addDays(today, -Math.max(1, ageDays)), yesterday)
    const hour = pad2(rng.int(8, 18))
    const minute = pad2(rng.int(0, 59))
    const cree = `${creeDay}T${hour}:${minute}:00`
    const closeDays = rng.int(template.minCloseDays, template.maxCloseDays)
    const closedDay = clampDate(addDays(creeDay, closeDays), yesterday)
    const closeHour =
      closedDay === creeDay ? pad2(Math.min(22, Number(hour) + 2)) : pad2(rng.int(9, 17))
    const cloture = open ? '' : `${closedDay}T${closeHour}:${pad2(rng.int(0, 59))}:00`

    if (template.commonScope) {
      const eligibleBuildings = buildings.filter(
        (b) =>
          b.def.role !== 'sorti' &&
          b.def.role !== 'livrer' &&
          (!template.requiresElevator || b.def.elevator) &&
          (!template.requiresCollectiveHeating || b.def.heating === 'collectif')
      )
      const building = rng.pick(eligibleBuildings)
      const entree = template.commonScope === 'entree' ? building.def.entries[0]! : ''
      const batiment = template.commonScope === 'residence' ? '' : building.def.name
      const residence = template.commonScope === 'residence' ? building.residenceName : ''
      const etage = template.commonScope === 'entree' ? '0' : ''

      // Déclarant parfois connu sur parties communes (voisin / résident)
      const residentLot = occupiedHousing.find((l) => l.building.def.id === building.def.id)
      const reporter = residentLot ? bailById.get(residentLot.occupant) : undefined

      claims.push({
        id,
        building,
        lot: '',
        residence,
        batiment,
        entree,
        etage,
        bail: reporter?.id ?? '',
        client: reporter?.client ?? '',
        cree,
        cloture,
        message: template.message,
        canal: rng.pick(CLAIM_CHANNELS)
      })
      if (template.workCode && rng.chance(0.55)) {
        const plannedStart = addDays(creeDay, 2)
        const actualStart = open
          ? plannedStart <= today
            ? plannedStart
            : ''
          : plannedStart <= closedDay
            ? plannedStart
            : creeDay
        addWork({
          building,
          entree,
          etage,
          reclamation: id,
          contexte: 'entretien_courant',
          code: template.workCode,
          cree: creeDay,
          debutTheorique: plannedStart,
          finTheorique: addDays(creeDay, 10),
          debutReel: actualStart,
          finReelle: open ? '' : closedDay
        })
      }
      return
    }

    const eligibleLots = occupiedHousing.filter(
      (l) =>
        (!template.requiresElevator || l.building.def.elevator) &&
        (!template.requiresCollectiveHeating || l.building.def.heating === 'collectif')
    )
    const lot = rng.pick(eligibleLots)
    const bail = bailById.get(lot.occupant)!

    claims.push({
      id,
      building: lot.building,
      lot: lot.id,
      residence: '',
      batiment: '',
      entree: '',
      etage: '',
      bail: bail.id,
      client: bail.client,
      cree,
      cloture,
      message: template.message,
      canal: rng.pick(CLAIM_CHANNELS)
    })

    if (template.workCode && rng.chance(0.32)) {
      const plannedStart = addDays(creeDay, 2)
      const actualStart = open
        ? plannedStart <= today
          ? plannedStart
          : ''
        : plannedStart <= closedDay
          ? plannedStart
          : creeDay
      const work = addWork({
        building: lot.building,
        lot,
        bail: bail.id,
        reclamation: id,
        contexte: 'entretien_courant',
        code: template.workCode,
        cree: creeDay,
        debutTheorique: plannedStart,
        finTheorique: addDays(creeDay, 12),
        debutReel: actualStart,
        finReelle: open ? '' : closedDay
      })
      if (!open && rng.chance(0.22) && !bail.workRepairId) bail.workRepairId = work.id
    }
  }

  CLAIM_TEMPLATES.forEach((template, idx) => {
    const open = idx % 3 === 0
    const age = open ? rng.int(1, 25) : rng.int(20, 340)
    addClaim(template, age, open)
  })
  while (claims.length < 240) {
    const template = rng.pick(CLAIM_TEMPLATES)
    const open = rng.chance(0.28)
    const age = open ? rng.int(1, 35) : rng.int(10, 360)
    addClaim(template, age, open)
  }

  // Cas métier valide : réclamation déposée par un voisin (id_lot != baux.id_lot_principal)
  {
    const lotA = occupiedHousing[0]!
    const lotB = occupiedHousing.find(
      (l) => l.building.def.id === lotA.building.def.id && l.id !== lotA.id
    )!
    const bailA = bailById.get(lotA.occupant)!
    claims.push({
      id: `REC-${today.slice(0, 4)}-${pad4(claimSeq++)}`,
      building: lotB.building,
      lot: lotB.id,
      residence: '',
      batiment: '',
      entree: '',
      etage: '',
      bail: bailA.id,
      client: bailA.client,
      cree: `${addDays(today, -14)}T11:20:00`,
      cloture: `${addDays(today, -10)}T15:05:00`,
      message: 'Fuite provenant de l’appartement du dessus s’infiltrant dans mon plafond.',
      canal: 'telephone'
    })
  }

  // Travaux complémentaires : entretien courant, gros_entretien, sinistre, diagnostic, autre + 1 régularisation d’astreinte (debut_travaux_reel_le < commande_emise_le)
  for (let i = 0; i < 28; i++) {
    const b = buildings[i % (buildings.length - 1)]!
    const isGros = i < 4
    const isAutre = i === 4 || i === 5
    const isSinistre = i === 8 || i === 9
    const isDiagnostic = i === 10 || i === 13
    const pickedCode = isGros
      ? 'GRO'
      : rng.pick(['PLO', 'ELE', 'SER', 'CHAU', 'NET', 'NUI'] as const)
    const code = isDiagnostic ? (i === 10 ? 'DPE' : 'AMI') : pickedCode
    const age = rng.int(12, 320)
    const cree = addDays(today, -age)
    const done = age > 20
    addWork({
      building: b,
      residenceOnly: i === 11 || i === 24,
      contexte: isGros
        ? 'gros_entretien'
        : isAutre
          ? 'autre'
          : isSinistre
            ? 'sinistre'
            : isDiagnostic
              ? 'diagnostic'
              : 'entretien_courant',
      code,
      cree,
      debutTheorique: addDays(cree, 3),
      finTheorique: addDays(cree, 15),
      // Cas métier valide : régularisation après intervention d’astreinte sur i === 6 (debut_travaux_reel_le < commande_emise_le)
      debutReel: i === 6 ? addDays(cree, -2) : addDays(cree, 3),
      finReelle: done ? addDays(cree, rng.int(6, 18)) : ''
    })
  }

  // Scénario vitrine BECQUEREL Henri : chaînes causales + objets ouverts
  {
    const formerClaimId = `REC-${today.slice(0, 4)}-${pad4(claimSeq++)}`
    const formerClaimDay = addDays(showcaseFormerFin, -340)
    const formerCloseDay = addDays(showcaseFormerFin, -322)
    claims.push({
      id: formerClaimId,
      building: showcaseFormerLot.building,
      lot: showcaseFormerLot.id,
      residence: '',
      batiment: '',
      entree: '',
      etage: '',
      bail: showcaseFormerBail.id,
      client: showcaseClientId,
      cree: `${formerClaimDay}T09:15:00`,
      cloture: `${formerCloseDay}T16:40:00`,
      message: 'Radiateur du salon totalement froid malgré la purge du circuit.',
      canal: 'portail_locataire'
    })
    addWork({
      building: showcaseFormerLot.building,
      lot: showcaseFormerLot,
      bail: showcaseFormerBail.id,
      reclamation: formerClaimId,
      contexte: 'entretien_courant',
      code: 'CHAU',
      cree: addDays(formerClaimDay, 2),
      debutTheorique: addDays(formerClaimDay, 5),
      finTheorique: addDays(formerClaimDay, 14),
      debutReel: addDays(formerClaimDay, 6),
      finReelle: formerCloseDay,
      engageHtCents: 21_500,
      billingState: 'settled'
    })

    // Chaîne causale 3 nœuds : réclamation -> BDC -> refacturation locataire
    const causalClaimId = `REC-${today.slice(0, 4)}-${pad4(claimSeq++)}`
    const causalClaimDay = addDays(today, -108)
    const causalWorkCreated = addDays(today, -101)
    const causalWorkDone = addDays(today, -82)
    claims.push({
      id: causalClaimId,
      building: showcaseCurrentLot.building,
      lot: showcaseCurrentLot.id,
      residence: '',
      batiment: '',
      entree: '',
      etage: '',
      bail: showcaseCurrentBail.id,
      client: showcaseClientId,
      cree: `${causalClaimDay}T10:30:00`,
      cloture: `${addDays(today, -79)}T14:20:00`,
      message: 'Chasse d’eau bloquée et flexible d’alimentation arraché dans les toilettes.',
      canal: 'telephone'
    })
    const causalWork = addWork({
      building: showcaseCurrentLot.building,
      lot: showcaseCurrentLot,
      bail: showcaseCurrentBail.id,
      reclamation: causalClaimId,
      contexte: 'entretien_courant',
      code: 'PLO',
      cree: causalWorkCreated,
      debutTheorique: addDays(causalWorkCreated, 3),
      finTheorique: addDays(causalWorkCreated, 14),
      debutReel: addDays(causalWorkCreated, 4),
      finReelle: causalWorkDone,
      engageHtCents: 28_008,
      billingState: 'settled'
    })
    showcaseCurrentBail.workRepairId = causalWork.id

    // Réclamation ouverte urgente + BDC ouvert lié
    const openClaimId = `REC-${today.slice(0, 4)}-${pad4(claimSeq++)}`
    claims.push({
      id: openClaimId,
      building: showcaseCurrentLot.building,
      lot: showcaseCurrentLot.id,
      residence: '',
      batiment: '',
      entree: '',
      etage: '',
      bail: showcaseCurrentBail.id,
      client: showcaseClientId,
      cree: `${addDays(today, -8)}T08:40:00`,
      cloture: '',
      message:
        'Fuite d’eau importante sous l’évier de la cuisine, l’eau coule près de la prise électrique et le disjoncteur saute.',
      canal: 'telephone'
    })
    addWork({
      building: showcaseCurrentLot.building,
      lot: showcaseCurrentLot,
      bail: showcaseCurrentBail.id,
      reclamation: openClaimId,
      contexte: 'entretien_courant',
      code: 'PLO',
      cree: addDays(today, -6),
      debutTheorique: addDays(today, -3),
      finTheorique: addDays(today, 4),
      debutReel: addDays(today, -2),
      engageHtCents: 42_000,
      billingState: 'unbilled'
    })

    // Rail 3 (garage parallèle) : réclamation clôturée
    claims.push({
      id: `REC-${today.slice(0, 4)}-${pad4(claimSeq++)}`,
      building: showcaseGarageLot.building,
      lot: showcaseGarageLot.id,
      residence: '',
      batiment: '',
      entree: '',
      etage: '',
      bail: showcaseGarageBail.id,
      client: showcaseClientId,
      cree: `${addDays(today, -185)}T14:10:00`,
      cloture: `${addDays(today, -172)}T10:30:00`,
      message: 'Serrure de la porte basculante du garage grippée, impossible de fermer à clé.',
      canal: 'portail_locataire'
    })
  }

  const spiceBail = baux.find((b) => b.spice)
  if (spiceBail && !spiceBail.workRepairId) {
    const lot = lotById.get(spiceBail.lot)!
    const w = addWork({
      building: lot.building,
      lot,
      bail: spiceBail.id,
      contexte: 'entretien_courant',
      code: 'PLO',
      cree: addDays(today, -35),
      debutTheorique: addDays(today, -28),
      finTheorique: addDays(today, -20),
      debutReel: addDays(today, -28),
      finReelle: addDays(today, -19),
      engageHtCents: 16_818,
      billingState: 'settled'
    })
    spiceBail.workRepairId = w.id
  }

  // =========================================================================
  // COUCHE COMPTES LOCATAIRES (classe 4 PCG / M31, jamais de compte 165)
  // =========================================================================
  const windowStart = addMonths(`${today.slice(0, 7)}-01`, -11)

  for (const bail of baux) {
    if (bail.profile === 'none') continue
    const bailAccount =
      bail.profile === 'osdt' || bail.profile === 'severe' || bail.commandement
        ? '416'
        : bail.profile === 'ex_debt' || bail.profile === 'ex_settled'
          ? '4116'
          : '411'
    function push(entry: Omit<Entry, 'compte'> & { compte?: string }) {
      if (entry.cents !== 0) entries.push({ ...entry, compte: entry.compte ?? bailAccount })
    }
    const lot = lotById.get(bail.lot)!
    const rent = toCents(lot.loyer)
    const charges = toCents(lot.charges)
    const occupiedAnnexes = bail.annexLots
      .map((id) => lotById.get(id)!)
      .filter((item) => item.occupant === bail.id)
    const annexRent = occupiedAnnexes.reduce((sum, item) => sum + toCents(item.loyer), 0)
    const monthly = rent + charges + annexRent
    const depot = rent > 0 ? rent : monthly

    if (bail.profile === 'incoming' && bail.debut > today) {
      if (depot > 0) {
        push({
          bail: bail.id,
          travaux: '',
          mois: '',
          date: bail.debut,
          cents: depot,
          categorie: 'appel_depot_garantie',
          libelle: 'Appel dépôt de garantie à la prise d’effet'
        })
      }
      continue
    }

    if (monthly <= 0) continue
    const released = bail.liberation !== '' && bail.liberation <= today
    const windowEnd = released ? bail.liberation : today
    if (windowEnd < windowStart) continue

    const historical: Array<{ mois: string; billDate: string }> = []
    for (const mois of monthsOf(windowStart, windowEnd)) {
      let billDate = `${mois}-01`
      if (billDate < bail.debut) {
        if (billDate.slice(0, 7) !== bail.debut.slice(0, 7)) continue
        billDate = bail.debut
      }
      if (billDate > windowEnd || billDate > today) continue
      historical.push({ mois, billDate })
    }
    if (historical.length === 0) continue

    if (bail.profile === 'opening') {
      push({
        bail: bail.id,
        travaux: '',
        mois: '',
        date: addDays(historical[0]!.billDate, -1),
        cents: 245_000,
        categorie: 'solde_initial',
        libelle: 'Reprise de solde antérieur à la fenêtre d’export'
      })
    }

    if (depot > 0 && bail.debut >= windowStart && bail.debut <= today) {
      push({
        bail: bail.id,
        travaux: '',
        mois: '',
        date: bail.debut,
        cents: depot,
        categorie: 'appel_depot_garantie',
        libelle: 'Appel dépôt de garantie'
      })
      push({
        bail: bail.id,
        travaux: '',
        mois: '',
        date: bail.debut,
        cents: -depot,
        categorie: 'encaissement_locataire',
        libelle: `Règlement dépôt de garantie (${bail.paymentLabel})`
      })
    }

    historical.forEach((m, index) => {
      const isOsdtMonth = bail.profile === 'osdt' && bail.fin !== '' && m.billDate > bail.fin
      const baseCat: EcritureCategorie = isOsdtMonth
        ? 'indemnite_occupation'
        : rentCategory(lot.nature)
      push({
        bail: bail.id,
        travaux: '',
        mois: m.mois,
        date: m.billDate,
        cents: rent,
        categorie: baseCat,
        libelle: isOsdtMonth
          ? 'Indemnité d’occupation OSDT'
          : baseCat === 'loyer_annexe'
            ? 'Loyer annexe'
            : 'Loyer principal'
      })
      if (charges > 0) {
        push({
          bail: bail.id,
          travaux: '',
          mois: m.mois,
          date: m.billDate,
          cents: charges,
          categorie: 'provisions_charges',
          libelle: 'Provisions sur charges récupérables'
        })
      }
      if (annexRent > 0) {
        push({
          bail: bail.id,
          travaux: '',
          mois: m.mois,
          date: m.billDate,
          cents: annexRent,
          categorie: 'loyer_annexe',
          libelle: 'Loyer annexe rattachée'
        })
      }

      const recent = index >= historical.length - 2
      const expectedApl = Math.round((rent * 38) / 100)
      const aplProfile = bail.profile === 'apl' || bail.profile === 'apl_suspended'
      const apl =
        bail.profile === 'apl' || (bail.profile === 'apl_suspended' && !recent) ? expectedApl : 0
      if (apl > 0) {
        const aplDate = clampDate(`${m.mois}-05`, windowEnd)
        push({
          bail: bail.id,
          travaux: '',
          mois: m.mois,
          date: aplDate < m.billDate ? m.billDate : aplDate,
          cents: -apl,
          categorie: 'caf_apl',
          libelle: 'Versement tiers payeur CAF APL'
        })
      }

      const due = aplProfile ? monthly - expectedApl : monthly
      const percent = aplProfile ? 100 : paidPercent(bail.profile, index, historical.length)
      const paid = Math.round((due * percent) / 100)
      if (paid > 0) {
        const pDay = pad2(paymentDay(bail.paymentLabel, rng))
        const payDate = clampDate(`${m.mois}-${pDay}`, windowEnd)
        push({
          bail: bail.id,
          travaux: '',
          mois: m.mois,
          date: payDate < m.billDate ? m.billDate : payDate,
          cents: -paid,
          categorie: 'encaissement_locataire',
          libelle: bail.paymentLabel
        })
      } else if (
        percent === 0 &&
        bail.paymentLabel === 'Prélèvement SEPA' &&
        index === historical.length - 1 &&
        m.billDate <= addDays(windowEnd, -9)
      ) {
        const d5 = `${m.mois}-05`
        const d9 = `${m.mois}-09`
        push({
          bail: bail.id,
          travaux: '',
          mois: m.mois,
          date: d5,
          cents: -due,
          categorie: 'encaissement_locataire',
          libelle: 'Prélèvement SEPA'
        })
        push({
          bail: bail.id,
          travaux: '',
          mois: m.mois,
          date: d9,
          cents: due,
          categorie: 'rejet_paiement',
          libelle: 'Rejet prélèvement SEPA'
        })
      }
    })

    if (bail.profile === 'falling') {
      for (const m of historical.slice(-3)) {
        const payDate = clampDate(`${m.mois}-15`, windowEnd)
        push({
          bail: bail.id,
          travaux: '',
          mois: m.mois,
          date: payDate < m.billDate ? m.billDate : payDate,
          cents: -Math.round((monthly * 75) / 100),
          categorie: 'plan_apurement',
          libelle: 'Transfert comptable plan d’apurement'
        })
      }
    }

    const mayMonth = historical.find((m) => m.mois.endsWith('-05'))
    if (!bail.spice && mayMonth && charges > 0 && rng.chance(0.25)) {
      const regDate = clampDate(`${mayMonth.mois}-15`, windowEnd)
      if (regDate >= mayMonth.billDate) {
        const regCents = rng.chance(0.6) ? rng.int(35, 140) * 100 : -rng.int(25, 95) * 100
        push({
          bail: bail.id,
          travaux: '',
          mois: mayMonth.mois,
          date: regDate,
          cents: regCents,
          categorie: 'regularisation_charges',
          libelle: 'Régularisation annuelle de charges'
        })
        if (bail.profile === 'current' || bail.profile === 'apl') {
          const settleDate = clampDate(addDays(regDate, 8), windowEnd)
          push({
            bail: bail.id,
            travaux: '',
            mois: mayMonth.mois,
            date: settleDate,
            cents: -regCents,
            categorie: regCents > 0 ? 'encaissement_locataire' : 'remboursement_locataire',
            libelle:
              regCents > 0 ? bail.paymentLabel : 'Remboursement trop-perçu régularisation charges'
          })
        }
      }
    }

    if (
      released &&
      depot > 0 &&
      (bail.profile === 'ex_debt' || bail.profile === 'ex_settled' || bail.profile === 'opening')
    ) {
      push({
        bail: bail.id,
        travaux: '',
        mois: '',
        date: bail.liberation,
        cents: -depot,
        categorie: 'restitution_depot_garantie',
        libelle: 'Restitution dépôt de garantie en sortie'
      })
      if (bail.profile === 'ex_settled') {
        push({
          bail: bail.id,
          travaux: '',
          mois: '',
          date: bail.liberation,
          cents: depot,
          categorie: 'remboursement_locataire',
          libelle: 'Virement restitution dépôt de garantie'
        })
      }
    }

    if (!released && bail.hasNextBill) {
      const next = addMonths(`${today.slice(0, 7)}-01`, 1)
      if (bail.fin === '' || next <= bail.fin) {
        push({
          bail: bail.id,
          travaux: '',
          mois: next.slice(0, 7),
          date: next,
          cents: rent,
          categorie: rentCategory(lot.nature),
          libelle: rentCategory(lot.nature) === 'loyer_annexe' ? 'Loyer annexe' : 'Loyer principal'
        })
        if (charges > 0) {
          push({
            bail: bail.id,
            travaux: '',
            mois: next.slice(0, 7),
            date: next,
            cents: charges,
            categorie: 'provisions_charges',
            libelle: 'Provisions sur charges récupérables'
          })
        }
        if (annexRent > 0) {
          push({
            bail: bail.id,
            travaux: '',
            mois: next.slice(0, 7),
            date: next,
            cents: annexRent,
            categorie: 'loyer_annexe',
            libelle: 'Loyer annexe rattachée'
          })
        }
      }
    }

    if (bail.profile === 'credit') {
      push({
        bail: bail.id,
        compte: '4191',
        travaux: '',
        mois: '',
        date: addDays(today, -3),
        cents: -rng.int(45, 110) * 100,
        categorie: 'encaissement_locataire',
        libelle: `Avance règlement (${bail.paymentLabel})`
      })
    }

    if (bail.commandement) {
      push({
        bail: bail.id,
        travaux: '',
        mois: '',
        date: addDays(today, -18),
        cents: 14_500,
        categorie: 'frais',
        libelle: 'Frais de commandement de payer (commissaire de justice)'
      })
    }

    if (bail.assuranceLedger) {
      const d = addDays(today, -12)
      push({
        bail: bail.id,
        travaux: '',
        mois: d.slice(0, 7),
        date: d,
        cents: 1_480,
        categorie: 'assurance_pour_compte',
        libelle: 'Assurance habitation pour compte du locataire'
      })
    }

    if (bail.id === showcaseCurrentBail.id) {
      const regDate = addDays(today, -150)
      push({
        bail: bail.id,
        travaux: '',
        mois: regDate.slice(0, 7),
        date: regDate,
        cents: 8_850,
        categorie: 'regularisation_charges',
        libelle: 'Régularisation annuelle de charges'
      })
      const rejectPresentDate = addDays(today, -36)
      const rejectDate = addDays(today, -32)
      push({
        bail: bail.id,
        travaux: '',
        mois: rejectDate.slice(0, 7),
        date: rejectPresentDate,
        cents: -monthly,
        categorie: 'encaissement_locataire',
        libelle: 'Prélèvement SEPA'
      })
      push({
        bail: bail.id,
        travaux: '',
        mois: rejectDate.slice(0, 7),
        date: rejectDate,
        cents: monthly,
        categorie: 'rejet_paiement',
        libelle: 'Rejet prélèvement SEPA'
      })
    }

    if (bail.workRepairId && !bail.spice) {
      const w = workById.get(bail.workRepairId)
      if (w && w.finReelle && w.finReelle <= windowEnd) {
        const repairTtc = w.factureTtcCents ?? Math.round(w.engageHtCents * 1.1)
        push({
          bail: bail.id,
          travaux: w.id,
          mois: '',
          date: w.finReelle,
          cents: repairTtc,
          categorie: 'reparations_locatives',
          libelle: 'Réparation locative récupérable (décret 87-712)'
        })
        if (bail.profile === 'current' || bail.profile === 'apl') {
          push({
            bail: bail.id,
            travaux: '',
            mois: '',
            date: clampDate(addDays(w.finReelle, 5), windowEnd),
            cents: -repairTtc,
            categorie: 'encaissement_locataire',
            libelle: bail.paymentLabel
          })
        }
      }
    }

    if (bail.spice) {
      // Couvre les catégories restantes + cas métier valides (avoir loyer, indu CAF, categorie_ecriture null, autre, effacement_dette)
      const spiceRows: Array<[EcritureCategorie, number, string, string]> = [
        ['regularisation_charges', 8_540, 'Complément régularisation charges', addDays(today, -90)],
        [
          'regularisation_charges',
          -3_200,
          'Trop-perçu régularisation charges',
          addDays(today, -88)
        ],
        ['sls', 4_200, 'Supplément de Loyer de Solidarité', addDays(today, -45)],
        ['rls', -1_950, 'Réduction de Loyer de Solidarité', addDays(today, -45)],
        ['frais', 2_250, 'Frais de relance LRAR', addDays(today, -30)],
        ['annulation_ecriture', -2_250, 'Contrepassation frais de relance', addDays(today, -28)],
        ['encaissement_locataire', -12_000, 'Prélèvement SEPA', addDays(today, -24)],
        ['rejet_paiement', 12_000, 'Rejet prélèvement SEPA', addDays(today, -20)],
        ['reparations_locatives', 18_500, 'Réparation locative plomberie', addDays(today, -15)],
        ['materiel_recuperable', 2_400, 'Remplacement badge d’accès immeuble', addDays(today, -12)],
        ['plan_apurement', -6_000, 'Transfert comptable plan d’apurement', addDays(today, -8)],
        ['remboursement_locataire', 2_500, 'Remboursement trop-perçu', addDays(today, -5)],
        [
          'effacement_dette',
          -45_000,
          'Effacement partiel PRP Banque de France',
          addDays(today, -4)
        ],
        ['loyer_principal', -4_500, 'Avoir commercial loyer suite travaux', addDays(today, -3)],
        ['caf_apl', 3_100, 'Indu CAF régularisé', addDays(today, -2)],
        ['autre', 1_200, 'Participation entretien espaces verts', addDays(today, -2)],
        ['', 950, 'Rubrique ERP non encore transcodée', addDays(today, -1)]
      ]
      for (const [categorie, cents, libelle, date] of spiceRows) {
        push({
          bail: bail.id,
          travaux: categorie === 'reparations_locatives' ? bail.workRepairId : '',
          mois: categorie === 'regularisation_charges' ? date.slice(0, 7) : '',
          date,
          cents,
          categorie,
          libelle
        })
      }
    }
  }

  // =========================================================================
  // CALIBRATION DÉMO « PIERRE HABITAT » : COORDONNÉES & ASSURANCE MRH
  // =========================================================================
  const demoEmail = 'charnould@pierre-ia.org'
  const demoMobile = '+33621804969'
  function hasMobilePhone(phones: readonly string[]): boolean {
    return phones.some((phone) => phone.startsWith('+336') || phone.startsWith('+337'))
  }
  function unifyContacts(record: { emails: string[]; phones: string[] }): void {
    const hadEmail = record.emails.length > 0
    const hadMobile = hasMobilePhone(record.phones)
    if (hadEmail) record.emails = [demoEmail]
    if (hadMobile || (hadEmail && record.phones.length > 0)) {
      record.phones = [demoMobile]
    } else if (record.phones.length > 0) {
      record.phones = [...new Set(record.phones)]
    }
  }

  for (const bail of baux) unifyContacts(bail)
  for (const cand of candidatures) unifyContacts(cand)

  // Calibrer `echeance_assurance_habitation_le` sur tous les logements occupés (~20 par cas-métier)
  const occupiedHousingLeases = baux.filter((bail) => {
    const lot = lotById.get(bail.lot)
    return (
      lot !== undefined &&
      lot.nature === 'logement' &&
      lot.occupant === bail.id &&
      bail.liberation === ''
    )
  })

  const noContactPool = occupiedHousingLeases.filter(
    (bail) => bail.emails.length === 0 && !hasMobilePhone(bail.phones)
  )
  const noContactSet = new Set(noContactPool.map((bail) => bail.id))
  for (const bail of occupiedHousingLeases) {
    if (noContactPool.length >= 20) break
    if (
      noContactSet.has(bail.id) ||
      bail.type !== 'personne_physique' ||
      bail.nom === 'BECQUEREL Henri' ||
      bail.nom === 'CURIE Marie' ||
      bail.assuranceLedger ||
      bail.debut.slice(5) === '02-29' ||
      bail.debut > addDays(today, -90)
    ) {
      continue
    }
    bail.emails = []
    bail.phones = noContactPool.length % 2 === 0 ? [] : ['+33380102030']
    noContactPool.push(bail)
    noContactSet.add(bail.id)
  }

  noContactPool.slice(0, 20).forEach((bail, index) => {
    bail.finAssurance = addDays(today, 2 + ((index * 19) % 38))
  })
  noContactPool.slice(20).forEach((bail, index) => {
    bail.finAssurance = addDays(today, 55 + ((index * 23) % 300))
  })

  const contactableOccupied = occupiedHousingLeases.filter(
    (bail) => !noContactSet.has(bail.id) && bail.emails.length > 0 && hasMobilePhone(bail.phones)
  )
  const assignedInsurance = new Set<string>()

  const aValiderTargets = contactableOccupied
    .filter((bail) => bail.debut <= addDays(today, -90))
    .slice(0, 20)
  aValiderTargets.forEach((bail, index) => {
    assignedInsurance.add(bail.id)
    bail.finAssurance = addDays(today, -4 + Math.floor((index * 24) / 19))
  })

  const enCoursTargets = contactableOccupied
    .filter((bail) => !assignedInsurance.has(bail.id))
    .slice(0, 20)
  enCoursTargets.forEach((bail, index) => {
    assignedInsurance.add(bail.id)
    bail.finAssurance = addDays(today, 2 + Math.floor((index * 37) / 19))
  })

  const overdueTargets = contactableOccupied
    .filter((bail) => !assignedInsurance.has(bail.id) && bail.debut <= addDays(today, -90))
    .slice(0, 20)
  overdueTargets.forEach((bail, index) => {
    assignedInsurance.add(bail.id)
    bail.finAssurance = index < 15 ? addDays(today, -(3 + index * 4)) : ''
  })

  let futureIdx = 0
  for (const bail of occupiedHousingLeases) {
    if (noContactSet.has(bail.id) || assignedInsurance.has(bail.id)) continue
    bail.finAssurance = addDays(today, 45 + ((futureIdx * 37) % 320))
    futureIdx += 1
  }

  // =========================================================================
  // SÉRIALISATION DU MANIFESTE ET DES 7 TABLES CORE DATA HLM v1.0
  // =========================================================================
  const meta: CoreMeta = {
    version_standard: CORE_DATA_SPEC_VERSION,
    fuseau_horaire_iana: TIMEZONE,
    extractions: {
      'core.patrimoine.csv': extractionStamp,
      'core.baux.csv': extractionStamp,
      'core.communes.csv': extractionStamp,
      'core.ecritures_locataires.csv': extractionStamp,
      'core.reclamations.csv': extractionStamp,
      'core.candidatures.csv': extractionStamp,
      'core.prestations_travaux.csv': extractionStamp
    }
  }

  const communes = buildCommunesRows(lots.map((lot) => lot.building.inseeCode))

  function splitDate(date: string): [prevu: string, realise: string] {
    return !date ? ['', ''] : date > today ? [date, ''] : ['', date]
  }

  return {
    meta,
    communes: communes.map((row) => blank(COMMUNES_COLUMNS, row)),
    patrimoine: lots.map((lot) =>
      blank(PATRIMOINE_COLUMNS, {
        id_lot: lot.id,
        id_bail_occupant: lot.occupant,
        statut_patrimonial: lot.statut,
        nature_du_lot: lot.nature,
        numero_etage: String(lot.etage),
        entree: lot.entree,
        batiment: lot.building.def.name,
        residence: lot.building.residenceName,
        adresse_voie: lot.building.def.address,
        code_commune_insee: lot.building.inseeCode,
        gestion_hierarchie: lot.building.gestionHierarchy,
        nombre_de_pieces: lot.pieces,
        surface_en_m2: lot.surface,
        annee_construction: String(lot.building.def.year),
        classe_dpe: lot.dpe,
        dpe_realise_le: lot.dateDpe,
        est_en_qpv: lot.building.qpv ? 'true' : 'false',
        est_avec_ascenseur: lot.building.def.elevator ? 'true' : 'false',
        accessibilite: accessibiliteOf(lot.id, lot.pmr),
        mode_financement: lot.financement ?? '',
        id_rpls: lot.rpls,
        loyer_mensuel_hors_charges_en_euros: lot.loyer,
        charges_mensuelles_en_euros: lot.charges,
        extra_reference_porte: `${lot.entree}-${lot.etage < 0 ? `SS${Math.abs(lot.etage)}` : pad2(lot.etage)}${lot.id.slice(-2)}`
      })
    ),
    baux: baux.map((bail) => {
      const [edePrevu, edeRealise] = splitDate(bail.ede)
      const [preEdlPrevu, preEdlRealise] = splitDate(bail.preEdl)
      const [edlOutPrevu, edlOutRealise] = splitDate(bail.edlOut)
      return blank(BAUX_COLUMNS, {
        id_bail: bail.id,
        id_client: bail.client,
        id_lot_principal: bail.lot,
        ids_lots_annexes: bail.annexLots.join('\n'),
        id_candidature: bail.candidature,
        type_titulaire: bail.type,
        noms_titulaires: [bail.nom, ...bail.coNames].filter(Boolean).join('\n'),
        emails_titulaires: bail.emails.join('\n'),
        telephones_titulaires: bail.phones.join('\n'),
        signature_bail_le: bail.signature,
        etat_des_lieux_entree_prevu_le: edePrevu,
        etat_des_lieux_entree_realise_le: edeRealise,
        debut_bail_le: bail.debut,
        echeance_assurance_habitation_le: bail.finAssurance,
        conge_recu_le: bail.conge,
        pre_etat_des_lieux_sortie_prevu_le: preEdlPrevu,
        pre_etat_des_lieux_sortie_realise_le: preEdlRealise,
        etat_des_lieux_sortie_prevu_le: edlOutPrevu,
        etat_des_lieux_sortie_realise_le: edlOutRealise,
        fin_juridique_bail_le: bail.fin,
        liberation_physique_le: bail.liberation,
        motif_fin_bail: bail.motif
      })
    }),
    ecritures_locataires: entries.map((entry, index) =>
      blank(ECRITURES_COLUMNS, {
        id_ecriture: `ECR-${today.slice(0, 4)}-${String(index + 1).padStart(6, '0')}`,
        id_bail: entry.bail,
        compte_comptable: entry.compte,
        exigible_le: entry.date,
        mois_concerne: entry.mois,
        categorie_ecriture: entry.categorie,
        libelle_ecriture: entry.libelle,
        variation_dette_ttc_en_euros: euros(entry.cents),
        id_commande: entry.travaux
      })
    ),
    reclamations: claims.map((claim) =>
      blank(RECLAMATIONS_COLUMNS, {
        id_reclamation: claim.id,
        date_heure_creation: claim.cree,
        date_heure_cloture: claim.cloture,
        canal_entree: claim.canal,
        service_en_charge_hierarchie: claim.lot
          ? claim.building.serviceHierarchy
          : claim.building.patrimoineServiceHierarchy,
        message_initial: claim.message,
        id_client_declarant: claim.client,
        id_bail: claim.bail,
        id_lot: claim.lot,
        numero_etage: claim.etage,
        entree: claim.entree,
        batiment: claim.batiment,
        residence: claim.residence
      })
    ),
    candidatures: candidatures.map((cand) => {
      const [visitePrevue, visiteRealisee] = splitDate(cand.visite)
      const seancePrevue = cand.caleol && !cand.decision ? cand.caleol : ''
      const seanceTenue = cand.caleol && cand.decision ? cand.caleol : ''
      return blank(CANDIDATURES_COLUMNS, {
        id_candidature: cand.id,
        id_lot: cand.lot,
        id_client_existant: cand.client,
        numero_demande_sne: cand.sne,
        noms_candidats: [cand.nom, ...cand.coNames].filter(Boolean).join('\n'),
        emails_candidats: cand.emails.join('\n'),
        telephones_candidats: cand.phones.join('\n'),
        contingent_reservataire: cand.contingent,
        proposition_emise_le: cand.cree,
        proposition_expire_le: cand.expire,
        visite_logement_prevue_le: visitePrevue,
        visite_logement_realisee_le: visiteRealisee,
        acceptation_candidat_le: cand.accepte,
        refus_candidat_le: cand.refuse,
        motifs_refus_candidat: cand.motifs.join('\n'),
        inscription_caleol_le: cand.inscrit,
        seance_caleol_prevue_le: seancePrevue,
        seance_caleol_tenue_le: seanceTenue,
        decision_caleol: cand.decision,
        rang_caleol: cand.rang
      })
    }),
    prestations_travaux: expandWorkToPrestations(travaux, lots)
  }
}

const TABLES: ReadonlyArray<readonly [DatastoreTable, readonly string[]]> = [
  ['communes', COMMUNES_COLUMNS],
  ['patrimoine', PATRIMOINE_COLUMNS],
  ['baux', BAUX_COLUMNS],
  ['ecritures_locataires', ECRITURES_COLUMNS],
  ['reclamations', RECLAMATIONS_COLUMNS],
  ['candidatures', CANDIDATURES_COLUMNS],
  ['prestations_travaux', PRESTATIONS_TRAVAUX_COLUMNS]
]

function toBundle(data: CoreData): BundleData {
  const tables = new Map<DatastoreTable, TableData>()
  for (const [tableName, columns] of TABLES) {
    const rawRows = data[tableName]
    const colCount = columns.length
    const rows: string[][] = []
    for (let r = 0; r < rawRows.length; r++) {
      const row = rawRows[r]!
      const tuple: string[] = []
      for (let c = 0; c < colCount; c++) tuple.push(row[columns[c]!] ?? '')
      rows.push(tuple)
    }
    tables.set(tableName, { columns, rows })
  }
  return { meta: data.meta, tables }
}

export function serializeCoreData(data: CoreData): Map<string, string> {
  return serializeBundleToFiles(toBundle(data))
}

export function toZipBytes(data: CoreData): Uint8Array {
  return bundleToZipBytes(toBundle(data))
}

export async function writeCoreData(outputPath: string, data: CoreData): Promise<OutputFormat> {
  return writeBundle(outputPath, toBundle(data))
}
