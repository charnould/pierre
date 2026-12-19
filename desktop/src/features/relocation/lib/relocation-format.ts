import {
  type RelocationDateColumn,
  type RelocationMilestoneCode,
  type RelocationStatus,
  type RelocationThresholdPair
} from '@pierre/shared/relocation'
import { ClipboardList, Eye, Gavel, LogOut, type LucideIcon, PenLine } from 'lucide-react'

import {
  formatSignedDaysParts,
  type SignedMetricParts,
  type SignedMetricSeverity,
  signedMetricSeverity
} from '@/shared/components/table/signed-metric-pill'

const EURO_FORMATTER = new Intl.NumberFormat('fr-FR', { maximumFractionDigits: 0 })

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

export function formatShortDayMonth(isoDate: string): string {
  const day = isoDate.slice(8, 10)
  const month = isoDate.slice(5, 7)
  if (day.length !== 2 || month.length !== 2) return isoDate
  return `${day}/${month}`
}

export function formatFrenchDate(isoDate: string): string {
  const year = isoDate.slice(0, 4)
  const month = isoDate.slice(5, 7)
  const day = isoDate.slice(8, 10)
  if (year.length !== 4 || month.length !== 2 || day.length !== 2) return isoDate
  return `${day}/${month}/${year}`
}

export function formatEuros(amount: number): string {
  return `${EURO_FORMATTER.format(amount)} €`
}

export type VacancyMetricParts = SignedMetricParts

export function formatVacancyDaysParts(days: number): VacancyMetricParts {
  return formatSignedDaysParts(days)
}

export function formatVacancyLossParts(euros: number): VacancyMetricParts {
  return { number: EURO_FORMATTER.format(euros), unit: '€' }
}

export function vacancySeverity(
  value: number,
  thresholds: RelocationThresholdPair
): SignedMetricSeverity {
  return signedMetricSeverity(value, thresholds)
}

export function formatScalarCell(columnId: string, value: unknown): string {
  if (value == null || value === '') return ''
  if (typeof value === 'boolean') return value ? 'Oui' : 'Non'
  if (Array.isArray(value)) return value.join(', ')
  if (typeof value === 'number') {
    if (
      columnId === 'loyer_mensuel_hors_charges_en_euros' ||
      columnId === 'charges_mensuelles_en_euros' ||
      columnId === 'montant_travaux_ht_en_euros' ||
      columnId === 'perte_vacance_en_euros'
    ) {
      return formatEuros(value)
    }
    if (columnId === 'montant_travaux_ht_par_m2') return `${EURO_FORMATTER.format(value)} €/m²`
    if (columnId === 'surface_en_m2') return `${value} m²`
    if (columnId === 'duree_travaux_en_jours') return `${value} j`
    return String(value)
  }
  const str = typeof value === 'string' ? value : typeof value === 'boolean' ? String(value) : ''
  if (columnId === 'statut' && str in RELOCATION_STATUS_LABELS) {
    return RELOCATION_STATUS_LABELS[str as RelocationStatus]
  }
  if (/^\d{4}-\d{2}-\d{2}/.test(str)) return formatFrenchDate(str)
  return str
}
