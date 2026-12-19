import { DESKTOP_AGENT_ACTOR } from '@pierre/shared/agent-identity'

const EXTERNAL_LABELS: Record<string, string> = {
  locataire: 'Locataire',
  candidat: 'Candidat',
  caf: 'CAF',
  travailleur_social: 'Travailleur social',
  garant: 'Garant',
  prestataire: 'Prestataire',
  assureur: 'Assureur',
  commissaire_de_justice: 'Commissaire de justice',
  tiers: 'Tiers'
}

export type TimelineActorKind =
  | 'user'
  | 'agent'
  | 'automation'
  | 'intake'
  | 'system'
  | 'tenant'
  | 'external'
  | 'candidate'
  | 'database'
  | 'unknown'

export type ParsedActivityAuthor = {
  kind: TimelineActorKind
  id: string
  label: string
}

export function parseActivityAuthor(author: string | null | undefined): ParsedActivityAuthor {
  const raw = typeof author === 'string' ? author.trim() : ''
  if (!raw) return { kind: 'unknown', id: '', label: '' }

  const lower = raw.toLowerCase()
  if (lower === DESKTOP_AGENT_ACTOR) {
    return { kind: 'agent', id: 'agent', label: 'Bot' }
  }
  if (lower.startsWith('@')) {
    const login = lower.slice(1)
    return { kind: 'user', id: login, label: login }
  }
  if (lower === 'locataire') return { kind: 'tenant', id: 'locataire', label: 'Locataire' }
  if (lower === 'candidat') return { kind: 'candidate', id: 'candidat', label: 'Candidat' }
  if (lower === 'automatisation') {
    return { kind: 'automation', id: 'automatisation', label: 'Automatisation' }
  }
  if (lower === 'campagne') {
    return { kind: 'automation', id: 'campagne', label: 'Campagne' }
  }
  if (lower === 'erp') return { kind: 'database', id: 'erp', label: 'ERP' }
  if (lower === 'systeme') return { kind: 'system', id: 'systeme', label: 'Système' }
  if (lower in EXTERNAL_LABELS) {
    return { kind: 'external', id: lower, label: EXTERNAL_LABELS[lower] }
  }
  return { kind: 'unknown', id: raw, label: raw }
}

/** Two-letter initials from a display name / login (uppercase). */
export function authorInitials(label: string): string {
  const cleaned = label.trim()
  if (!cleaned) return '?'
  const parts = cleaned.split(/[\s._-]+/).filter(Boolean)
  if (parts.length >= 2) {
    const first = parts[0].charAt(0)
    const second = parts[1].charAt(0)
    return `${first}${second}`.toUpperCase()
  }
  const chars = Array.from(cleaned)
  if (chars.length === 1) return chars[0].toUpperCase()
  return `${chars[0]}${chars[1]}`.toUpperCase()
}

export function databaseTimelineActor(): ParsedActivityAuthor {
  return { kind: 'database', id: 'database', label: 'Base de données' }
}
