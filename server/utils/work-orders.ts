import { parseQualificationOutput } from './qualify-model'
import { asNumber, asText } from './sql-helpers'

export type AggregatedWorkOrder = {
  id_commande: string
  id_lot: string | null
  id_bail: string | null
  id_reclamation: string | null
  id_reclamations: string[]
  contexte_intervention: string | null
  nom_prestataire: string | null
  prestations: string[]
  montant_engage_ht_en_euros: number | null
  montant_facture_ht_en_euros: number | null
  montant_facture_ttc_en_euros: number | null
  commande_emise_le: string | null
  debut_travaux_prevu_le: string | null
  fin_travaux_prevue_le: string | null
  debut_travaux_reel_le: string | null
  fin_travaux_reelle_le: string | null
  facturation_soldee_le: string | null
  qualification: Record<string, string[]>
}

type Accumulator = {
  id_commande: string
  id_lot: string | null
  id_bail: string | null
  id_reclamation: string | null
  reclamationSet: Set<string>
  contexte_intervention: string | null
  nom_prestataire: string | null
  prestations: string[]
  engageSum: number
  hasEngage: boolean
  factureHtSum: number
  hasFactureHt: boolean
  factureTtcSum: number
  hasFactureTtc: boolean
  commande_emise_le: string | null
  debut_travaux_prevu_le: string | null
  fin_travaux_prevue_le: string | null
  debut_travaux_reel_le: string | null
  fin_travaux_reelle_le: string | null
  facturation_soldee_le: string | null
  qualSets: Map<string, Set<string>>
}

function round2(value: number): number {
  const rounded = Math.round(value * 100) / 100
  return rounded === 0 ? 0 : rounded
}

function pickMin(current: string | null, next: string | null): string | null {
  if (!next) return current
  return current === null || next < current ? next : current
}

function pickMax(current: string | null, next: string | null): string | null {
  if (!next) return current
  return current === null || next > current ? next : current
}

function mergeQualificationValues(
  target: Map<string, Set<string>>,
  key: string,
  raw: unknown
): void {
  let values: unknown[] | null = null
  if (Array.isArray(raw)) {
    values = raw
  } else if (typeof raw === 'string' && raw.startsWith('[')) {
    try {
      const parsed: unknown = JSON.parse(raw)
      if (Array.isArray(parsed)) values = parsed
    } catch {
      return
    }
  }
  if (!values) return
  for (const entry of values) {
    const text = asText(entry)
    if (!text) continue
    let set = target.get(key)
    if (!set) {
      set = new Set()
      target.set(key, set)
    }
    set.add(text)
  }
}

export function aggregateWorkOrders(
  rows: readonly Record<string, unknown>[],
  options: {
    qualificationColumn?: string
    inlineQualificationFields?: readonly string[]
  } = {}
): AggregatedWorkOrder[] {
  const qualCol = options.qualificationColumn ?? '_mario_output'
  const inlineFields = options.inlineQualificationFields ?? []
  const byCommande = new Map<string, Accumulator>()

  for (const row of rows) {
    const idCommande = asText(row['id_commande'])
    if (!idCommande) continue

    let acc = byCommande.get(idCommande)
    if (!acc) {
      acc = {
        id_commande: idCommande,
        id_lot: null,
        id_bail: null,
        id_reclamation: null,
        reclamationSet: new Set(),
        contexte_intervention: null,
        nom_prestataire: null,
        prestations: [],
        engageSum: 0,
        hasEngage: false,
        factureHtSum: 0,
        hasFactureHt: false,
        factureTtcSum: 0,
        hasFactureTtc: false,
        commande_emise_le: null,
        debut_travaux_prevu_le: null,
        fin_travaux_prevue_le: null,
        debut_travaux_reel_le: null,
        fin_travaux_reelle_le: null,
        facturation_soldee_le: null,
        qualSets: new Map()
      }
      byCommande.set(idCommande, acc)
    }

    const idLot = asText(row['id_lot'])
    if (idLot && acc.id_lot === null) acc.id_lot = idLot
    const idBail = asText(row['id_bail'])
    if (idBail && acc.id_bail === null) acc.id_bail = idBail
    const idRec = asText(row['id_reclamation'])
    if (idRec) {
      if (acc.id_reclamation === null) acc.id_reclamation = idRec
      acc.reclamationSet.add(idRec)
    }
    const contexte = asText(row['contexte_intervention'])
    if (contexte && acc.contexte_intervention === null) acc.contexte_intervention = contexte
    const prestataire = asText(row['nom_prestataire'])
    if (prestataire && acc.nom_prestataire === null) acc.nom_prestataire = prestataire

    const label = asText(row['libelle_prestation'])
    if (label) acc.prestations.push(label)

    const engage = asNumber(row['montant_engage_ht_en_euros'])
    if (engage !== null) {
      acc.engageSum += engage
      acc.hasEngage = true
    }
    const factureHt = asNumber(row['montant_facture_ht_en_euros'])
    if (factureHt !== null) {
      acc.factureHtSum += factureHt
      acc.hasFactureHt = true
    }
    const factureTtc = asNumber(row['montant_facture_ttc_en_euros'])
    if (factureTtc !== null) {
      acc.factureTtcSum += factureTtc
      acc.hasFactureTtc = true
    }

    acc.commande_emise_le = pickMin(acc.commande_emise_le, asText(row['commande_emise_le']))
    acc.debut_travaux_prevu_le = pickMin(
      acc.debut_travaux_prevu_le,
      asText(row['debut_travaux_prevu_le'])
    )
    acc.debut_travaux_reel_le = pickMin(
      acc.debut_travaux_reel_le,
      asText(row['debut_travaux_reel_le'])
    )
    acc.fin_travaux_prevue_le = pickMax(
      acc.fin_travaux_prevue_le,
      asText(row['fin_travaux_prevue_le'])
    )
    acc.fin_travaux_reelle_le = pickMax(
      acc.fin_travaux_reelle_le,
      asText(row['fin_travaux_reelle_le'])
    )
    acc.facturation_soldee_le = pickMax(
      acc.facturation_soldee_le,
      asText(row['facturation_soldee_le'])
    )

    if (row[qualCol] !== undefined) {
      const parsed = parseQualificationOutput(row[qualCol])
      for (const [key, value] of Object.entries(parsed)) {
        mergeQualificationValues(acc.qualSets, key, value)
      }
    } else if (inlineFields.length > 0) {
      for (const field of inlineFields) {
        if (row[field] !== undefined) {
          mergeQualificationValues(acc.qualSets, field, row[field])
        }
      }
    }
  }

  const results: AggregatedWorkOrder[] = []
  for (const acc of byCommande.values()) {
    const qualification: Record<string, string[]> = {}
    for (const [key, set] of acc.qualSets) {
      if (set.size > 0) qualification[key] = [...set]
    }
    results.push({
      id_commande: acc.id_commande,
      id_lot: acc.id_lot,
      id_bail: acc.id_bail,
      id_reclamation: acc.id_reclamation,
      id_reclamations: [...acc.reclamationSet],
      contexte_intervention: acc.contexte_intervention,
      nom_prestataire: acc.nom_prestataire,
      prestations: acc.prestations,
      montant_engage_ht_en_euros: acc.hasEngage ? round2(acc.engageSum) : null,
      montant_facture_ht_en_euros: acc.hasFactureHt ? round2(acc.factureHtSum) : null,
      montant_facture_ttc_en_euros: acc.hasFactureTtc ? round2(acc.factureTtcSum) : null,
      commande_emise_le: acc.commande_emise_le,
      debut_travaux_prevu_le: acc.debut_travaux_prevu_le,
      fin_travaux_prevue_le: acc.fin_travaux_prevue_le,
      debut_travaux_reel_le: acc.debut_travaux_reel_le,
      fin_travaux_reelle_le: acc.fin_travaux_reelle_le,
      facturation_soldee_le: acc.facturation_soldee_le,
      qualification
    })
  }
  return results
}
