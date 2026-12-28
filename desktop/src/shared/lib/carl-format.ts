import { type CarlField, formatCarlValue } from '@pierre/shared/carl'
import type { TimelineEvent } from '@pierre/shared/timeline'
import {
  Accessibility,
  AlertTriangle,
  Angry,
  Box,
  ClipboardCheck,
  DoorOpen,
  Hammer,
  Layers,
  type LucideIcon,
  MapPin,
  Meh,
  Package,
  Scale,
  ShieldAlert,
  ShieldCheck,
  Smile,
  Tag,
  Wrench,
  Zap
} from 'lucide-react'

import type { TimelineTone } from '@/shared/components/timeline/timeline-envelope'

export { formatCarlValue }
export type { CarlField }

export const CARL_FIELD_LABELS: Record<CarlField, string> = {
  domaine: 'Domaine',
  motif: 'Motif',
  integrite: 'Intégrité physique',
  ton: 'Ton',
  actes: 'Acte',
  metiers: 'Métier',
  ouvrages: 'Ouvrage',
  lieux: 'Lieu',
  espaces: 'Espace',
  imputations: 'Imputation',
  signaux: 'Signal'
}

export type CarlBadgeTone = 'destructive' | 'warning' | 'secondary' | null

const STATIC_ICONS: Partial<Record<CarlField, LucideIcon>> = {
  domaine: Layers,
  motif: Tag,
  metiers: Wrench,
  ouvrages: Box,
  lieux: MapPin,
  espaces: DoorOpen,
  imputations: Scale
}

const ACTE_ICONS: Record<string, LucideIcon> = {
  diagnostic: ClipboardCheck,
  fourniture: Package,
  securisation: ShieldAlert,
  desamiantage: ShieldAlert
}

const TONES: Partial<Record<CarlField, Record<string, CarlBadgeTone>>> = {
  integrite: { atteinte: 'destructive', menacee: 'warning' },
  ton: { agressif: 'destructive', insatisfait: 'warning' }
}

const SIGNAL_TIMELINE_TONES: Record<string, TimelineTone> = {
  amiante: 'crimson',
  sinistre: 'crimson',
  surete: 'crimson',
  degradation: 'amber',
  pmr: 'cobalt',
  energie: 'emerald'
}

export function isCarlField(col: string): col is CarlField {
  return col.trim().toLowerCase() in CARL_FIELD_LABELS
}

export function carlFieldIcon(field: CarlField, raw: string): LucideIcon {
  const k = field.trim().toLowerCase() as CarlField
  const v = raw.trim().toLowerCase()
  if (k === 'integrite') {
    return v === 'atteinte' || v === 'menacee' ? ShieldAlert : ShieldCheck
  }
  if (k === 'ton') return v === 'agressif' ? Angry : v === 'insatisfait' ? Meh : Smile
  if (k === 'actes') return ACTE_ICONS[v] ?? Hammer
  if (k === 'signaux') {
    if (v === 'pmr') return Accessibility
    if (v === 'energie') return Zap
    return AlertTriangle
  }
  return STATIC_ICONS[k] ?? Tag
}

export function carlBadgeTone(field: CarlField, raw: string): CarlBadgeTone {
  return TONES[field]?.[raw.trim().toLowerCase()] ?? null
}

/** Reads scalar or array CARL values from a ticket row or timeline event without JSON.stringify. */
export function readCarlFieldValues(record: Record<string, unknown>, field: string): string[] {
  const raw = record[field]
  if (Array.isArray(raw)) {
    return raw.map((item) => (typeof item === 'string' ? item.trim() : '')).filter(Boolean)
  }
  if (typeof raw === 'string') {
    const trimmed = raw.trim()
    if (!trimmed) return []
    if (trimmed.startsWith('[')) {
      try {
        const parsed: unknown = JSON.parse(trimmed)
        if (Array.isArray(parsed)) {
          return parsed.map((item) => (typeof item === 'string' ? item.trim() : '')).filter(Boolean)
        }
      } catch {
        // Fall through to plain string value.
      }
    }
    return [trimmed]
  }
  if (typeof raw === 'number' && Number.isFinite(raw)) return [String(raw)]
  return []
}

type WorkPillField = 'metiers' | 'actes' | 'espaces' | 'lieux' | 'signaux'

export function extractCarlWorkPills(event: TimelineEvent) {
  const metiers = readCarlFieldValues(event, 'metiers')
  const actes = readCarlFieldValues(event, 'actes')
  const espaces = readCarlFieldValues(event, 'espaces')
  const lieux = espaces.length ? [] : readCarlFieldValues(event, 'lieux')
  const rawSig = readCarlFieldValues(event, 'signaux')
  const signaux =
    metiers.length + actes.length + espaces.length + lieux.length
      ? rawSig.filter((s) => s.toLowerCase() !== 'inexploitable')
      : rawSig

  const groups: ReadonlyArray<readonly [WorkPillField, readonly string[]]> = [
    ['metiers', metiers],
    ['actes', actes],
    ['espaces', espaces],
    ['lieux', lieux],
    ['signaux', signaux]
  ]

  return groups.flatMap(([field, vals]) =>
    vals.flatMap((raw) => {
      const label = formatCarlValue(raw)
      if (!label) return []
      const v = raw.trim().toLowerCase()
      const icon = carlFieldIcon(field, raw)
      const tone: TimelineTone | null =
        field === 'signaux'
          ? (SIGNAL_TIMELINE_TONES[v] ?? 'stone')
          : field === 'actes' && (v === 'desamiantage' || v === 'securisation')
            ? 'amber'
            : null
      return [
        {
          key: `${field}:${raw}`,
          field,
          raw,
          label,
          tooltip: `${CARL_FIELD_LABELS[field]} : ${label}`,
          icon,
          tone
        }
      ]
    })
  )
}
