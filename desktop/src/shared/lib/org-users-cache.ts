import type { OrgUser } from '@pierre/shared/users'

import { serverApi } from '@/shared/api'

import { bytesToDataUri } from './avatar/data-uri'
import { parseActivityAuthor } from './timeline/parse-activity-author'

const cache = new Map<string, OrgUser[]>()
const inflight = new Map<string, Promise<OrgUser[]>>()
const photoCache = new Map<string, { uri: string; version?: number }>()
const userByLogin = new Map<string, OrgUser>()
const userByEmail = new Map<string, OrgUser>()
const photoInflight = new Map<string, Promise<void>>()
const listeners = new Set<() => void>()

let usersListVersion = 0
let activeUrl = ''
let indexedUsers: OrgUser[] | null = null
let activationVersion = 0

function bump() {
  return listeners.forEach((fn) => fn())
}
function normUrl(url: string) {
  try {
    return new URL(url).toString().replace(/\/$/, '')
  } catch {
    return url.replace(/\/$/, '')
  }
}
function photoKey(url: string, email: string) {
  return `${normUrl(url)}\0${email.trim().toLowerCase()}`
}
function loginKeyFrom(raw: string) {
  return raw.trim().toLowerCase().replace(/^@/, '').split('@')[0] ?? ''
}

function indexOrgUsers(url: string, users: OrgUser[]): void {
  const nextUrl = normUrl(url)
  if (activeUrl === nextUrl && indexedUsers === users) return
  activeUrl = nextUrl
  indexedUsers = users
  userByLogin.clear()
  userByEmail.clear()
  const byLogin = new Map<string, OrgUser[]>()
  for (const user of users) {
    const lk = user.login.toLowerCase()
    byLogin.set(lk, [...(byLogin.get(lk) ?? []), user])
    const ek = user.email.trim().toLowerCase()
    if (ek) userByEmail.set(ek, user)
    if (!user.hasAvatar) photoCache.delete(photoKey(activeUrl, ek))
  }
  for (const [login, matches] of byLogin) {
    const [only] = matches
    if (matches.length === 1 && only) userByLogin.set(login, only)
  }
  usersListVersion += 1
  bump()
}

export function ensureUserAvatar(login: string): void {
  const user = activeUrl ? resolveOrgUserByLoginOrEmail(login) : null
  if (!user?.hasAvatar || !serverApi.getAvatar) return
  const ck = photoKey(activeUrl, user.email)
  const version = user.avatarVersion
  const key = `${ck}:${version}`
  if (photoCache.get(ck)?.version === version || photoInflight.has(key)) return
  const url = activeUrl
  photoInflight.set(
    key,
    serverApi
      .getAvatar({ url, email: user.email })
      .then((bytes) => {
        if (!bytes) return
        photoCache.set(ck, {
          uri: bytesToDataUri(bytes, 'image/webp'),
          version
        })
        bump()
      })
      .finally(() => photoInflight.delete(key))
  )
}

export async function fetchOrgUsers(url: string): Promise<OrgUser[]> {
  const activation = ++activationVersion
  const hit = cache.get(url)
  if (hit) {
    indexOrgUsers(url, hit)
    return hit
  }
  let pending = inflight.get(url)
  if (!pending) {
    pending = (serverApi.getUsers ? serverApi.getUsers({ url }) : Promise.resolve(null))
      .then((res) => {
        const users = res?.data ?? []
        if (res) cache.set(url, users)
        return users
      })
      .finally(() => inflight.delete(url))
    inflight.set(url, pending)
  }
  const users = await pending
  if (activation === activationVersion) indexOrgUsers(url, users)
  return users
}

export async function resolveOrgUsersUrl(url?: string): Promise<string | undefined> {
  return url || (await window.api?.getSettings?.())?.url
}

export function resolveOrgUserByLoginOrEmail(raw: string): OrgUser | null {
  const lower = parseActivityAuthor(raw).id.toLowerCase()
  return lower ? (userByEmail.get(lower) ?? userByLogin.get(loginKeyFrom(lower)) ?? null) : null
}
export function formatOrgCollaboratorLabel(raw: string, fallbackLogin?: string | null): string {
  const trimmed = raw.trim()
  const hint = fallbackLogin?.trim() ?? ''
  const user = resolveOrgUserByLoginOrEmail(trimmed || hint)
  if (!user) return hint || trimmed
  const login = user.login.trim()
  const dn = user.displayName?.trim() ?? ''
  return dn && dn.toLowerCase() !== login.toLowerCase()
    ? dn
    : login || user.email.trim() || trimmed || hint
}

export function resolveUserAvatar(login: string): string | null {
  const user = resolveOrgUserByLoginOrEmail(login)
  const key = user ? user.email : login.trim().toLowerCase()
  return key ? (photoCache.get(photoKey(activeUrl, key))?.uri ?? null) : null
}

export function subscribeOrgUsersCache(listener: () => void): () => void {
  listeners.add(listener)
  return () => listeners.delete(listener)
}
export function getOrgUsersListVersion(): number {
  return usersListVersion
}

export function applyLocalAvatar(
  login: string,
  photoUrl: string | null | undefined,
  displayName?: string,
  url: string = activeUrl
): void {
  const lk = loginKeyFrom(login)
  if (!lk) return
  const existing = userByEmail.get(login.trim().toLowerCase()) ?? userByLogin.get(lk) ?? null
  const ak = photoKey(url, existing?.email ?? login)
  if (photoUrl) photoCache.set(ak, { uri: photoUrl })
  else if (photoUrl === null) photoCache.delete(ak)
  if (existing) {
    const next = {
      ...existing,
      hasAvatar: photoUrl === undefined ? existing.hasAvatar : Boolean(photoUrl),
      avatarBytes: photoUrl === null ? 0 : existing.avatarBytes,
      ...(displayName !== undefined && { displayName })
    }
    if (userByLogin.get(existing.login.toLowerCase()) === existing) {
      userByLogin.set(existing.login.toLowerCase(), next)
    }
    const ek = existing.email.trim().toLowerCase()
    if (ek) userByEmail.set(ek, next)
  }
  indexedUsers = null
  if (displayName !== undefined) usersListVersion += 1
  cache.clear()
  inflight.clear()
  bump()
}

export function resolveOrgUserDisplayName(login: string): string {
  return resolveOrgUserByLoginOrEmail(login)?.displayName?.trim() || login.trim()
}

export function clearOrgUsersCache(): void {
  for (const m of [cache, inflight, photoCache, photoInflight, userByLogin, userByEmail]) m.clear()
  activeUrl = ''
  indexedUsers = null
  activationVersion = 0
  usersListVersion += 1
  bump()
}
