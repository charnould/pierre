import type { OrgUser } from '@pierre/shared/users'

import {
  formatOrgCollaboratorLabel,
  resolveOrgUserByLoginOrEmail,
  resolveUserAvatar
} from '@/shared/lib/org-users-cache'

export type OrgUserListFields = {
  photoUrl: string | null
  name: string
  login: string
}

function norm(value: string): string {
  return value.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase()
}

export function orgUserListName(user: Pick<OrgUser, 'login' | 'email' | 'displayName'>): string {
  const login = user.login.trim()
  const dn = user.displayName?.trim() ?? ''
  return dn && dn.toLowerCase() !== login.toLowerCase() ? dn : login || user.email.trim()
}

export function orgUserListFields(user: OrgUser): OrgUserListFields {
  return {
    photoUrl: resolveUserAvatar(user.login),
    name: orgUserListName(user),
    login: user.login
  }
}

export function collaboratorSearchLabel(
  user: Pick<OrgUser, 'login' | 'email' | 'displayName'>
): string {
  return [user.login, user.displayName, user.email].filter(Boolean).join(' ')
}

export function resolveOrgUserFromFacetValue(
  value: string,
  users: readonly OrgUser[] = []
): OrgUser | null {
  const trimmed = value.trim()
  if (!trimmed) return null
  const lower = trimmed.toLowerCase()
  return (
    resolveOrgUserByLoginOrEmail(trimmed) ??
    users.find((u) =>
      [u.login, u.email.trim(), orgUserListName(u), u.displayName.trim()].some(
        (f) => f.toLowerCase() === lower
      )
    ) ??
    null
  )
}

export function resolveOrgUserListFields(
  value: string,
  users: readonly OrgUser[] = []
): OrgUserListFields {
  const trimmed = value.trim()
  const user = resolveOrgUserFromFacetValue(trimmed, users)
  return user
    ? orgUserListFields(user)
    : {
        photoUrl: resolveUserAvatar(trimmed),
        name: formatOrgCollaboratorLabel(trimmed) || trimmed,
        login: trimmed
      }
}

export function collaboratorFacetMatchesQuery(
  value: string,
  query: string,
  users: readonly OrgUser[] = []
): boolean {
  const q = norm(query)
  if (!q) return true
  const fields = resolveOrgUserListFields(value, users)
  return norm(fields.name).includes(q) || norm(fields.login).includes(q)
}

export function filterOrgUsersForPicker(users: readonly OrgUser[], query: string): OrgUser[] {
  const q = norm(query)
  return users
    .filter((u) => !q || norm(collaboratorSearchLabel(u)).includes(q))
    .toSorted((a, b) => orgUserListName(a).localeCompare(orgUserListName(b), 'fr'))
}

export function filterCollaboratorFacetValues(
  values: readonly string[],
  query: string,
  users: readonly OrgUser[] = []
): string[] {
  return query.trim()
    ? values.filter((v) => collaboratorFacetMatchesQuery(v, query.trim(), users))
    : [...values]
}
