import {
  Angry,
  CornerDownRight,
  Layers,
  type LucideIcon,
  MapPin,
  Meh,
  Scale,
  ShieldAlert,
  ShieldCheck,
  Smile,
  Tag
} from 'lucide-react'

export type CarlField =
  | 'domaine'
  | 'sous_domaine'
  | 'motif'
  | 'integrite_physique'
  | 'lieu'
  | 'obligation_reglementaire'
  | 'ton'

export const CARL_FIELD_LABELS: Record<CarlField, string> = {
  domaine: 'Domaine',
  sous_domaine: 'Sous-domaine',
  motif: 'Motif',
  integrite_physique: 'Intégrité physique',
  lieu: 'Lieu',
  obligation_reglementaire: 'Obligation',
  ton: 'Ton'
}

export function isCarlField(column: string): column is CarlField {
  return column.trim().toLowerCase() in CARL_FIELD_LABELS
}

export function carlFieldIcon(field: CarlField, raw: string): LucideIcon {
  const lower = raw.trim().toLowerCase()
  switch (field.trim().toLowerCase() as CarlField) {
    case 'domaine':
      return Layers
    case 'sous_domaine':
      return CornerDownRight
    case 'integrite_physique':
      return lower === 'atteinte' || lower === 'menacee' ? ShieldAlert : ShieldCheck
    case 'lieu':
      return MapPin
    case 'obligation_reglementaire':
      return Scale
    case 'ton':
      if (lower === 'agressif') return Angry
      if (lower === 'insatisfait') return Meh
      return Smile
    case 'motif':
      return Tag
  }
}

const CARL_VALUE_LABELS: Record<string, string> = {
  // domaines
  technique: 'Technique',
  administratif: 'Administratif',
  tranquillite_residentielle: 'Tranquillité résidentielle',
  assistance: 'Assistance',
  hors_perimetre: 'Hors périmètre',
  inexploitable: 'Inexploitable',
  // integrite_physique
  intacte: 'Intacte',
  menacee: 'Menacée',
  atteinte: 'Atteinte',
  // lieu
  logement: 'Logement',
  annexe: 'Annexe',
  parties_communes: 'Parties communes',
  toit_facade: 'Toit / façade',
  abords: 'Abords',
  chez_voisin: 'Chez un voisin',
  plusieurs_logements: 'Plusieurs logements',
  indetermine: 'Indéterminé',
  // obligation_reglementaire
  bailleur: 'Bailleur',
  locataire: 'Locataire',
  indeterminee: 'Indéterminée',
  // ton
  neutre: 'Neutre',
  insatisfait: 'Insatisfait',
  agressif: 'Agressif',
  // transverse
  sans_objet: 'Sans objet',
  // frequent sous-domaines
  electricite: 'Électricité',
  securite_incendie: 'Sécurité incendie',
  surete: 'Sûreté',
  revetements: 'Revêtements',
  acces: 'Accès',
  proprete: 'Propreté',
  exterieurs: 'Extérieurs',
  entree_sortie: 'Entrée / sortie',
  vulnerabilite: 'Vulnérabilité',
  indemnisation: 'Indemnisation',
  rendez_vous: 'Rendez-vous',
  travaux_locataire: 'Travaux locataire',
  travaux_bailleur: 'Travaux bailleur',
  dossier_sinistre: 'Dossier sinistre'
}

export type CarlBadgeTone = 'destructive' | 'warning' | 'secondary' | null

export function formatCarlValue(raw: string): string {
  const trimmed = raw.trim()
  if (!trimmed) return ''
  const lower = trimmed.toLowerCase()
  const mapped = CARL_VALUE_LABELS[lower]
  if (mapped) return mapped
  const spaced = trimmed.replaceAll('_', ' ')
  return spaced.charAt(0).toLocaleUpperCase('fr-FR') + spaced.slice(1)
}

export function carlBadgeTone(field: CarlField, raw: string): CarlBadgeTone {
  const lower = raw.trim().toLowerCase()
  if (field === 'integrite_physique') {
    if (lower === 'atteinte') return 'destructive'
    if (lower === 'menacee') return 'warning'
    return null
  }
  if (field === 'ton') {
    if (lower === 'agressif') return 'destructive'
    if (lower === 'insatisfait') return 'warning'
    return null
  }
  return null
}
