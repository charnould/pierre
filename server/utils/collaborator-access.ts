import { Database } from 'bun:sqlite'

import { type ActivityModule, loginFromEmail } from '../../shared/activities'

export type CollaboratorActor = {
  email: string
  isAdministrator?: boolean
}

export function normalizeCollaboratorPrincipal(value: string): string {
  return value.trim().toLowerCase()
}

export function parseMentionsJson(raw: string): string[] {
  const parsed: unknown = JSON.parse(raw)
  if (!Array.isArray(parsed) || !parsed.every((value) => typeof value === 'string')) {
    throw new Error('Stored mentions must be an array of strings')
  }
  return parsed
}

export function canonicalMentions(
  db: Database,
  values: readonly string[],
  onError: (message: string) => Error
): string[] {
  if (values.length === 0) return []
  const emails = db
    .query<{ email: string }, []>('SELECT lower(email) AS email FROM users')
    .all()
    .map((row) => row.email)
  const emailSet = new Set(emails)
  const byLogin = new Map<string, string[]>()
  for (const email of emails) {
    const login = loginFromEmail(email)
    byLogin.set(login, [...(byLogin.get(login) ?? []), email])
  }
  return [
    ...new Set(
      values.map((value) => {
        const normalized = normalizeCollaboratorPrincipal(value)
        if (emailSet.has(normalized)) return normalized
        const matches = byLogin.get(normalized) ?? []
        if (matches.length !== 1) {
          throw onError(`Unknown or ambiguous mention: ${value}`)
        }
        return matches[0]!
      })
    )
  ]
}

export function canSeeCollaboratorResource(
  owner: string,
  mentions: readonly string[],
  actor: CollaboratorActor
): boolean {
  if (actor.isAdministrator) return true
  const normalized = normalizeCollaboratorPrincipal(actor.email)
  if (normalizeCollaboratorPrincipal(owner) === normalized) return true
  return mentions.some((mention) => normalizeCollaboratorPrincipal(mention) === normalized)
}

export function canManageCollaboratorResource(owner: string, actor: CollaboratorActor): boolean {
  if (actor.isAdministrator) return true
  return normalizeCollaboratorPrincipal(owner) === normalizeCollaboratorPrincipal(actor.email)
}

export function notificationRecipients(owner: string, mentions: readonly string[]): string[] {
  return [...new Set([owner, ...mentions].map(normalizeCollaboratorPrincipal).filter(Boolean))]
}

const COLLABORATOR_TABLE_BY_MODULE = {
  collectes: 'intakes',
  automatisations: 'automations'
} as const

export type CollaboratorActivityModule = keyof typeof COLLABORATOR_TABLE_BY_MODULE

export function visibleCollaboratorResourceIds(
  db: Database,
  module: CollaboratorActivityModule,
  actor: CollaboratorActor
): string[] | undefined {
  if (actor.isAdministrator) return undefined
  const table = COLLABORATOR_TABLE_BY_MODULE[module]
  const rows = db
    .query<{ id: string; created_by: string; mentions: string }, []>(
      `SELECT id, created_by, mentions FROM ${table}`
    )
    .all()
  return rows
    .filter((row) =>
      canSeeCollaboratorResource(row.created_by, parseMentionsJson(row.mentions), actor)
    )
    .map((row) => row.id)
}

export function canAccessCollaboratorActivityTarget(
  db: Database,
  module: ActivityModule,
  targetRef: string,
  actor: CollaboratorActor
): boolean {
  if (actor.isAdministrator) return true
  if (module !== 'collectes' && module !== 'automatisations') return true
  const table = COLLABORATOR_TABLE_BY_MODULE[module]
  const row = db
    .query<{ created_by: string; mentions: string }, [string]>(
      `SELECT created_by, mentions FROM ${table} WHERE id = ?`
    )
    .get(targetRef)
  if (!row) return false
  return canSeeCollaboratorResource(row.created_by, parseMentionsJson(row.mentions), actor)
}
