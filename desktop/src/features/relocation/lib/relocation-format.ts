import type {
  RelocationDateColumn,
  RelocationMilestoneCode,
  RelocationStatus
} from '@pierre/shared/relocation'
import { ClipboardList, Eye, Gavel, LogOut, type LucideIcon, PenLine } from 'lucide-react'

import {
  formatSignedDaysParts,
  type SignedMetricParts,
  signedMetricSeverity
} from '@/shared/components/table/signed-metric-pill'
import { formatEuro, formatFrenchDate } from '@/shared/lib/format-fr'

const EURO_INT = new Intl.NumberFormat('fr-FR', { maximumFractionDigits: 0 })
const EURO_COLS = new Set(
  'loyer_mensuel_hors_charges_en_euros charges_mensuelles_en_euros montant_travaux_ht_en_euros perte_vacance_en_euros'.split(
    ' '
  )
)

export const RELOCATION_STATUS_LABELS: Record<RelocationStatus, string> = {
  vacant: 'Vacant',
  en_preavis: 'Préavis en cours',
  bail_signe: 'Bail signé'
}

export const RELOCATION_MILESTONE_LABELS: Record<RelocationMilestoneCode, string> = {
  VCO: 'Visite-conseil',
  ELS: 'État des lieux de sortie',
  INS: 'Inscription CALEOL',
  CAL: 'Séance CALEOL',
  SIG: 'Signature du bail'
}

export const RELOCATION_MILESTONE_SHORT_LABELS: Record<RelocationMilestoneCode, string> = {
  VCO: 'VC',
  ELS: 'EDLS',
  INS: 'INSCR',
  CAL: 'CAL',
  SIG: 'BAIL'
}

export const RELOCATION_MILESTONE_ICONS: Record<RelocationMilestoneCode, LucideIcon> = {
  VCO: Eye,
  ELS: LogOut,
  INS: ClipboardList,
  CAL: Gavel,
  SIG: PenLine
}

export const RELOCATION_DATE_FIELD_LABELS: Record<
  RelocationDateColumn | 'disponibilite_du_logement_le',
  string
> = {
  disponibilite_du_logement_le: 'Disponibilité du logement',
  pre_etat_des_lieux_sortie_prevu_le: 'Visite-conseil prévue',
  pre_etat_des_lieux_sortie_realise_le: 'Visite-conseil réalisée',
  etat_des_lieux_sortie_prevu_le: 'EDL de sortie prévu',
  etat_des_lieux_sortie_realise_le: 'EDL de sortie réalisé',
  signature_bail_le: 'Signature du bail',
  etat_des_lieux_entree_prevu_le: 'EDL d’entrée prévu',
  etat_des_lieux_entree_realise_le: 'EDL d’entrée réalisé'
}

export type VacancyMetricParts = SignedMetricParts
export const formatVacancyDaysParts = formatSignedDaysParts
export const vacancySeverity = signedMetricSeverity

export function formatShortDayMonth(iso: string) {
  return iso.length >= 10 ? `${iso.slice(8, 10)}/${iso.slice(5, 7)}` : iso
}

export function formatVacancyLossParts(euros: number): VacancyMetricParts {
  return {
    number: EURO_INT.format(euros),
    unit: '€'
  }
}

export function formatScalarCell(col: string, value: unknown): string {
  if (value == null || value === '') return ''
  if (typeof value === 'boolean') return value ? 'Oui' : 'Non'
  if (Array.isArray(value)) return value.join(', ')
  if (typeof value === 'number') {
    if (EURO_COLS.has(col)) return formatEuro(value)
    if (col === 'montant_travaux_ht_par_m2') return `${EURO_INT.format(value)} €/m²`
    if (col === 'surface_en_m2') return `${value} m²`
    return col === 'duree_travaux_en_jours' ? `${value} j` : String(value)
  }
  const str = typeof value === 'string' ? value : ''
  if (col === 'statut' && str in RELOCATION_STATUS_LABELS) {
    return RELOCATION_STATUS_LABELS[str as RelocationStatus]
  }
  return /^\d{4}-\d{2}-\d{2}/.test(str) ? formatFrenchDate(str) : str
}
