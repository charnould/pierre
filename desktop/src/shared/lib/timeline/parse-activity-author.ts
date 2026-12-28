import { DESKTOP_AGENT_ACTOR } from '@pierre/shared/agent-identity'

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

const ACTORS: Record<string, readonly [TimelineActorKind, string, string?]> = {
  [DESKTOP_AGENT_ACTOR]: ['agent', 'Bot', 'agent'],
  locataire: ['tenant', 'Locataire'],
  candidat: ['candidate', 'Candidat'],
  automatisation: ['automation', 'Automatisation'],
  campagne: ['automation', 'Campagne'],
  erp: ['database', 'ERP'],
  systeme: ['system', 'Système'],
  caf: ['external', 'CAF'],
  travailleur_social: ['external', 'Travailleur social'],
  garant: ['external', 'Garant'],
  prestataire: ['external', 'Prestataire'],
  assureur: ['external', 'Assureur'],
  commissaire_de_justice: ['external', 'Commissaire de justice'],
  tiers: ['external', 'Tiers']
}

export function parseActivityAuthor(author: string | null | undefined): ParsedActivityAuthor {
  const raw = typeof author === 'string' ? author.trim() : ''
  if (!raw) return { kind: 'unknown', id: '', label: '' }
  const lower = raw.toLowerCase()
  const hit = ACTORS[lower]
  if (hit) return { kind: hit[0], id: hit[2] ?? lower, label: hit[1] }
  if (lower.startsWith('@')) {
    const login = lower.slice(1)
    return { kind: 'user', id: login, label: login }
  }
  return { kind: 'unknown', id: raw, label: raw }
}

export function authorInitials(label: string): string {
  const s = label.trim()
  if (!s) return '?'
  const [first, second] = s.split(/[\s._-]+/).filter(Boolean)
  return (
    first && second ? first.charAt(0) + second.charAt(0) : Array.from(s).slice(0, 2).join('')
  ).toUpperCase()
}

export function databaseTimelineActor(): ParsedActivityAuthor {
  return {
    kind: 'database',
    id: 'database',
    label: 'Base de données'
  }
}
