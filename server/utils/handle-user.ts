import { Database } from 'bun:sqlite'

import { isValidUserLogin, loginFromEmail } from '../../shared/activities'
import type { AdminUser, AdminUserProfile } from '../../shared/users'
import { type User, UserSchema } from './_schema'
import { createVersionedCache, openDatastore } from './datastore-db'

const PASSWORD_HASH = {
  algorithm: 'argon2id',
  memoryCost: 65536,
  timeCost: 2
} as const

function hashPassword(password: string): Promise<string> {
  return Bun.password.hash(password, PASSWORD_HASH)
}

export type UserRow = {
  id: string
  email: string
  role: string
  profile_id: string | null
  user_module_ids: string
  profile_module_ids: string | null
}

type ProfileRow = {
  id: string
  name: string
  module_ids: string
}

export type UserProfile = AdminUserProfile

export type StoredUser = AdminUser & { id: string }

export type UserWrite = User & { password: string }

type UserAccess = { profileId: string } | { profileId: null; moduleIds: User['moduleIds'] }

const USER_SELECT = `SELECT users.id, users.email, users.role, users.profile_id,
       users.module_ids AS user_module_ids,
       user_profiles.module_ids AS profile_module_ids
FROM users
LEFT JOIN user_profiles ON users.profile_id = user_profiles.id`

function normalizeAccess(access: Pick<User, 'moduleIds'>) {
  const moduleIds = UserSchema.shape.moduleIds.parse(access.moduleIds)
  return {
    moduleIds: [...new Set(moduleIds)]
  }
}

function normalizeUser(user: User): User {
  const parsed = UserSchema.parse(user)
  return { ...parsed, ...normalizeAccess(parsed) }
}

function normalizeProfile(profile: UserProfile): UserProfile {
  return {
    id: profile.id,
    name: profile.name.trim(),
    ...normalizeAccess(profile)
  }
}

function accessColumns(access: UserAccess) {
  if (access.profileId !== null) {
    return { profileId: access.profileId, moduleIds: '[]' }
  }
  const normalized = normalizeAccess(access)
  return {
    profileId: null,
    moduleIds: JSON.stringify(normalized.moduleIds)
  }
}

function accessFromPatch(
  existing: AdminUser,
  patch: Partial<Pick<User, 'moduleIds'>> & {
    profileId?: string | null
  }
): UserAccess {
  if (patch.profileId) return { profileId: patch.profileId }
  if (patch.profileId === null || !existing.profileId) {
    return {
      profileId: null,
      moduleIds: patch.moduleIds ?? existing.moduleIds
    }
  }
  return { profileId: existing.profileId }
}

function deserializeProfile(row: ProfileRow): UserProfile {
  return normalizeProfile({
    id: row.id,
    name: row.name,
    moduleIds: UserSchema.shape.moduleIds.parse(JSON.parse(row.module_ids) as unknown)
  })
}

export function deserializeUser(row: UserRow): StoredUser {
  const profileId = row.profile_id
  let moduleIdsJson = row.user_module_ids
  if (profileId) {
    if (row.profile_module_ids === null) {
      throw new Error(`User ${row.email} references missing profile ${profileId}`)
    }
    moduleIdsJson = row.profile_module_ids
  }
  return {
    id: row.id,
    ...normalizeUser({
      email: row.email,
      isAdministrator: row.role === 'admin',
      profileId,
      moduleIds: UserSchema.shape.moduleIds.parse(JSON.parse(moduleIdsJson) as unknown)
    })
  }
}

function toUser({ id: _id, ...user }: StoredUser): User {
  return user
}

function toAdminUser({ id: _id, ...user }: StoredUser): AdminUser {
  return user
}

function getStoredUserFromDatabase(db: Database, email: string): StoredUser | undefined {
  const row = db
    .query<UserRow, [string]>(`${USER_SELECT} WHERE users.email = ?`)
    .get(email.trim().toLowerCase())
  return row ? deserializeUser(row) : undefined
}

function getProfileFromDatabase(db: Database, id: string): UserProfile | undefined {
  const row = db
    .query<ProfileRow, [string]>(`SELECT id, name, module_ids FROM user_profiles WHERE id = ?`)
    .get(id)
  return row ? deserializeProfile(row) : undefined
}

function findProfileIdByName(db: Database, name: string): string | undefined {
  return db.query<{ id: string }, [string]>(`SELECT id FROM user_profiles WHERE name = ?`).get(name)
    ?.id
}

function loginTaken(db: Database, email: string): boolean {
  const login = loginFromEmail(email)
  return (
    db
      .query<{ found: number }, [string]>(
        `SELECT 1 AS found FROM users
         WHERE instr(email, '@') > 1
           AND lower(substr(email, 1, instr(email, '@') - 1)) = ?
         LIMIT 1`
      )
      .get(login) != null
  )
}

function insertUser(db: Database, user: User, passwordHash: string) {
  const login = loginFromEmail(user.email)
  if (!isValidUserLogin(login)) {
    throw new Error(`Invalid login derived from email: ${user.email}`)
  }
  const id = Bun.randomUUIDv7()
  const now = new Date().toISOString()
  const columns = accessColumns(
    user.profileId
      ? { profileId: user.profileId }
      : {
          profileId: null,
          moduleIds: user.moduleIds
        }
  )
  db.run(
    `INSERT INTO users
       (id, email, password_hash, role, module_ids, profile_id, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      id,
      user.email,
      passwordHash,
      user.isAdministrator ? 'admin' : 'user',
      columns.moduleIds,
      columns.profileId,
      now,
      now
    ]
  )
}

function setPassword(db: Database, userId: string, passwordHash: string): void {
  const now = new Date().toISOString()
  db.run('UPDATE users SET password_hash = ?, updated_at = ? WHERE id = ?', [
    passwordHash,
    now,
    userId
  ])
  db.run('DELETE FROM sessions WHERE user_id = ?', [userId])
}

const storedUserCache = createVersionedCache<string, StoredUser | undefined>()

export function getStoredUser(email: string): Promise<StoredUser | undefined> {
  return Promise.try(() => {
    const normalized = email.trim().toLowerCase()
    return storedUserCache.getOrLoad(normalized, (db) => getStoredUserFromDatabase(db, email))
  })
}

export async function getUser(email: string): Promise<User | undefined> {
  const stored = await getStoredUser(email)
  return stored ? toUser(stored) : undefined
}

export function getUsers(): Promise<User[]> {
  return Promise.try(() => {
    using db = openDatastore()
    return db
      .query<UserRow, []>(`${USER_SELECT} ORDER BY users.email`)
      .all()
      .map((row) => toUser(deserializeUser(row)))
  })
}

export function getAdminUsers(): Promise<AdminUser[]> {
  return Promise.try(() => {
    using db = openDatastore()
    return db
      .query<UserRow, []>(`${USER_SELECT} ORDER BY users.email`)
      .all()
      .map((row) => toAdminUser(deserializeUser(row)))
  })
}

export function getUserProfiles(): Promise<UserProfile[]> {
  return Promise.try(() => {
    using db = openDatastore()
    return db
      .query<ProfileRow, []>(`SELECT id, name, module_ids FROM user_profiles ORDER BY name`)
      .all()
      .map(deserializeProfile)
  })
}

type CreateUserResult =
  | { ok: true; user: AdminUser }
  | {
      ok: false
      code: 'user_exists' | 'profile_not_found' | 'invalid_login' | 'login_taken'
    }

export async function createUser(input: UserWrite): Promise<CreateUserResult> {
  const user = normalizeUser(input)
  if (!isValidUserLogin(loginFromEmail(user.email))) {
    return { ok: false, code: 'invalid_login' }
  }
  const passwordHash = await hashPassword(input.password)
  using db = openDatastore()
  const create = db.transaction((): CreateUserResult => {
    if (getStoredUserFromDatabase(db, user.email)) return { ok: false, code: 'user_exists' }
    if (loginTaken(db, user.email)) return { ok: false, code: 'login_taken' }
    if (user.profileId) {
      const profile = getProfileFromDatabase(db, user.profileId)
      if (!profile) return { ok: false, code: 'profile_not_found' }
      insertUser(db, user, passwordHash)
      return {
        ok: true,
        user: {
          ...user,
          profileId: user.profileId,
          moduleIds: profile.moduleIds
        }
      }
    }
    insertUser(db, { ...user, profileId: null }, passwordHash)
    return { ok: true, user: { ...user, profileId: null } }
  })
  return create.immediate()
}

type UserGuardCode =
  'user_not_found' | 'cannot_demote_self' | 'cannot_delete_self' | 'last_administrator'

type SaveUserResult =
  { ok: true; user: AdminUser } | { ok: false; code: UserGuardCode | 'profile_not_found' }

type DeleteUserResult =
  { ok: true; user: AdminUser; runningAutomationIds: string[] } | { ok: false; code: UserGuardCode }

type ProfileMutationResult =
  | { ok: true; profile: UserProfile }
  | {
      ok: false
      code: 'profile_not_found' | 'profile_in_use' | 'profile_name_taken'
    }

function countAdministrators(db: Database): number {
  return db
    .query<{ count: number }, []>(`SELECT COUNT(*) AS count FROM users WHERE role = 'admin'`)
    .get()!.count
}

export async function saveUserAsAdministrator(
  actorEmail: string,
  email: string,
  patch: Partial<Pick<User, 'isAdministrator' | 'moduleIds'>> & {
    password?: string
    profileId?: string | null
  }
): Promise<SaveUserResult> {
  const normalizedEmail = email.trim().toLowerCase()
  const passwordHash = patch.password === undefined ? undefined : await hashPassword(patch.password)
  using db = openDatastore()
  const save = db.transaction((): SaveUserResult => {
    const existing = getStoredUserFromDatabase(db, normalizedEmail)
    if (!existing) return { ok: false, code: 'user_not_found' }

    if (existing.isAdministrator && patch.isAdministrator === false) {
      if (normalizedEmail === actorEmail.trim().toLowerCase()) {
        return { ok: false, code: 'cannot_demote_self' }
      }
      if (countAdministrators(db) <= 1) {
        return { ok: false, code: 'last_administrator' }
      }
    }

    const access = accessFromPatch(existing, patch)
    const isAdministrator = patch.isAdministrator ?? existing.isAdministrator
    let user: AdminUser
    if (access.profileId === null) {
      user = {
        email: normalizedEmail,
        isAdministrator,
        profileId: null,
        ...normalizeAccess(access)
      }
    } else {
      const profile = getProfileFromDatabase(db, access.profileId)
      if (!profile) return { ok: false, code: 'profile_not_found' }
      user = {
        email: normalizedEmail,
        isAdministrator,
        profileId: profile.id,
        moduleIds: profile.moduleIds
      }
    }

    const columns = accessColumns(access)
    db.run(
      `UPDATE users
       SET role = ?, profile_id = ?, module_ids = ?, updated_at = ?
       WHERE id = ?`,
      [
        user.isAdministrator ? 'admin' : 'user',
        columns.profileId,
        columns.moduleIds,
        new Date().toISOString(),
        existing.id
      ]
    )
    if (passwordHash !== undefined) setPassword(db, existing.id, passwordHash)
    return { ok: true, user }
  })
  return save.immediate()
}

export function deleteUserAsAdministrator(
  actorEmail: string,
  email: string
): Promise<DeleteUserResult> {
  return Promise.try(() => {
    const normalizedEmail = email.trim().toLowerCase()
    if (normalizedEmail === actorEmail.trim().toLowerCase()) {
      return { ok: false, code: 'cannot_delete_self' }
    }
    using db = openDatastore()
    const remove = db.transaction((): DeleteUserResult => {
      const existing = getStoredUserFromDatabase(db, normalizedEmail)
      if (!existing) return { ok: false, code: 'user_not_found' }
      if (existing.isAdministrator && countAdministrators(db) <= 1) {
        return { ok: false, code: 'last_administrator' }
      }
      const runningAutomationIds = db
        .query<{ id: string }, [string]>(
          `SELECT id FROM automations WHERE lower(created_by) = ? AND status = 'running'`
        )
        .all(normalizedEmail)
        .map((row) => row.id)
      db.run(
        `UPDATE automations
         SET status = 'paused', next_run_at = NULL, run_token = NULL, lease_expires_at = NULL
         WHERE lower(created_by) = ?`,
        [normalizedEmail]
      )
      db.run('DELETE FROM users WHERE id = ?', [existing.id])
      return { ok: true, user: toAdminUser(existing), runningAutomationIds }
    })
    return remove.immediate()
  })
}

export function createUserProfile(input: Omit<UserProfile, 'id'>): Promise<ProfileMutationResult> {
  return Promise.try(() => {
    const name = input.name.trim()
    using db = openDatastore()
    const create = db.transaction((): ProfileMutationResult => {
      if (findProfileIdByName(db, name)) return { ok: false, code: 'profile_name_taken' }
      const profile = normalizeProfile({
        id: Bun.randomUUIDv7(),
        name,
        moduleIds: input.moduleIds
      })
      db.run(`INSERT INTO user_profiles (id, name, module_ids) VALUES (?, ?, ?)`, [
        profile.id,
        profile.name,
        JSON.stringify(profile.moduleIds)
      ])
      return { ok: true, profile }
    })
    return create.immediate()
  })
}

export function saveUserProfile(
  id: string,
  patch: Partial<Omit<UserProfile, 'id'>>
): Promise<ProfileMutationResult> {
  return Promise.try(() => {
    using db = openDatastore()
    const save = db.transaction((): ProfileMutationResult => {
      const existing = getProfileFromDatabase(db, id)
      if (!existing) return { ok: false, code: 'profile_not_found' }
      const name = (patch.name ?? existing.name).trim()
      const owner = findProfileIdByName(db, name)
      if (owner && owner !== id) return { ok: false, code: 'profile_name_taken' }
      const profile = normalizeProfile({
        id,
        name,
        moduleIds: patch.moduleIds ?? existing.moduleIds
      })
      db.run(`UPDATE user_profiles SET name = ?, module_ids = ? WHERE id = ?`, [
        profile.name,
        JSON.stringify(profile.moduleIds),
        id
      ])
      return { ok: true, profile }
    })
    return save.immediate()
  })
}

export function deleteUserProfile(id: string): Promise<ProfileMutationResult> {
  return Promise.try(() => {
    using db = openDatastore()
    const remove = db.transaction((): ProfileMutationResult => {
      const existing = getProfileFromDatabase(db, id)
      if (!existing) return { ok: false, code: 'profile_not_found' }
      const used = db
        .query<{ count: number }, [string]>(
          `SELECT COUNT(*) AS count FROM users WHERE profile_id = ?`
        )
        .get(id)!.count
      if (used > 0) return { ok: false, code: 'profile_in_use' }
      db.run('DELETE FROM user_profiles WHERE id = ?', [id])
      return { ok: true, profile: existing }
    })
    return remove.immediate()
  })
}

export async function importUserPasswords(
  users: ReadonlyArray<{ email: string; password: string; profileId?: string }>
): Promise<{ created: number; updated: number }> {
  const prepared: Array<{ email: string; passwordHash: string; profileId?: string }> = []
  for (const user of users) {
    prepared.push({
      email: UserSchema.shape.email.parse(user.email),
      passwordHash: await hashPassword(user.password),
      ...(user.profileId !== undefined ? { profileId: user.profileId } : {})
    })
  }
  using db = openDatastore()
  const importUsers = db.transaction(() => {
    let created = 0
    let updated = 0
    const now = new Date().toISOString()
    for (const user of prepared) {
      if (user.profileId !== undefined && !getProfileFromDatabase(db, user.profileId)) {
        throw new Error(`Unknown profile ${user.profileId}`)
      }
      const existing = getStoredUserFromDatabase(db, user.email)
      if (existing) {
        setPassword(db, existing.id, user.passwordHash)
        if (user.profileId !== undefined) {
          db.run(
            `UPDATE users SET profile_id = ?, module_ids = '[]', updated_at = ? WHERE id = ?`,
            [user.profileId, now, existing.id]
          )
        }
        updated += 1
      } else {
        insertUser(
          db,
          {
            email: user.email,
            isAdministrator: false,
            moduleIds: [],
            profileId: user.profileId ?? null
          },
          user.passwordHash
        )
        created += 1
      }
    }
    return { created, updated }
  })
  return importUsers.immediate()
}

export function deleteAllUsers(): Promise<void> {
  return Promise.try(() => {
    using db = openDatastore()
    const remove = db.transaction(() => {
      db.run('DELETE FROM sessions')
      db.run('DELETE FROM users')
      db.run('DELETE FROM user_profiles')
    })
    remove.immediate()
  })
}
