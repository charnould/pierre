import { formatMarioValue } from '@pierre/shared/mario-labels'
import type { TimelineEvent } from '@pierre/shared/timeline'
import {
  Accessibility,
  AlertTriangle,
  ClipboardCheck,
  DoorOpen,
  Hammer,
  type LucideIcon,
  MapPin,
  Package,
  ShieldAlert,
  Wrench
} from 'lucide-react'

import type { TimelineTone } from '@/shared/components/timeline/timeline-envelope'

type MarioHead = 'corps_etat' | 'acte' | 'lieu' | 'espaces' | 'signaux'

const MARIO_HEAD_LABELS: Record<MarioHead, string> = {
  corps_etat: 'Corps d’état',
  acte: 'Acte',
  lieu: 'Lieu',
  espaces: 'Espace',
  signaux: 'Signal'
}

type MarioPill = {
  key: string
  head: MarioHead
  raw: string
  label: string
  tooltip: string
  icon: LucideIcon
  tone: TimelineTone | null
}

function marioIconFor(head: MarioHead, raw: string): LucideIcon {
  const lower = raw.trim().toLowerCase()
  switch (head) {
    case 'corps_etat':
      return Wrench
    case 'acte':
      if (lower === 'diagnostic') return ClipboardCheck
      if (lower === 'fourniture') return Package
      if (lower === 'mise_en_securite' || lower === 'desamiantage') return ShieldAlert
      return Hammer
    case 'lieu':
      return MapPin
    case 'espaces':
      return DoorOpen
    case 'signaux':
      if (lower === 'adaptation_pmr') return Accessibility
      return AlertTriangle
  }
}

function marioPillTone(head: MarioHead, raw: string): TimelineTone | null {
  const lower = raw.trim().toLowerCase()
  if (head === 'signaux') {
    if (lower === 'risque_amiante_invasif' || lower === 'sinistre' || lower === 'surete') {
      return 'crimson'
    }
    if (lower === 'adaptation_pmr') return 'cobalt'
    return 'stone'
  }
  if (head === 'acte') {
    if (lower === 'desamiantage' || lower === 'mise_en_securite') return 'amber'
  }
  return null
}

function readStringArray(value: unknown): string[] {
  if (!Array.isArray(value)) return []
  return value.map((item) => (typeof item === 'string' ? item.trim() : '')).filter(Boolean)
}

/**
 * Extracts MARIO qualification pills from a `bon_travaux.emis` timeline event.
 * Order: `corps_etat` -> `acte` -> `espaces` (fallback to `lieu` only when `espaces` is empty) -> `signaux`.
 */
export function extractMarioPills(event: TimelineEvent): MarioPill[] {
  const corpsEtat = readStringArray(event['corps_etat'])
  const actes = readStringArray(event['acte'])
  const espaces = readStringArray(event['espaces'])
  const lieux = espaces.length > 0 ? [] : readStringArray(event['lieu'])
  const rawSignaux = readStringArray(event['signaux'])
  const hasOther =
    corpsEtat.length > 0 || actes.length > 0 || espaces.length > 0 || lieux.length > 0
  const signaux = hasOther
    ? rawSignaux.filter((s) => s.toLowerCase() !== 'inexploitable')
    : rawSignaux

  const groups: ReadonlyArray<readonly [MarioHead, readonly string[]]> = [
    ['corps_etat', corpsEtat],
    ['acte', actes],
    ['espaces', espaces],
    ['lieu', lieux],
    ['signaux', signaux]
  ]

  const pills: MarioPill[] = []
  for (const [head, values] of groups) {
    for (const raw of values) {
      const label = formatMarioValue(raw)
      if (!label) continue
      pills.push({
        key: `${head}:${raw}`,
        head,
        raw,
        label,
        tooltip: `${MARIO_HEAD_LABELS[head]} : ${label}`,
        icon: marioIconFor(head, raw),
        tone: marioPillTone(head, raw)
      })
    }
  }
  return pills
}
