import { loginFromEmail } from '../../shared/activities'
import { openDatastore, readDatastore } from './datastore-db'
import { parseStoredUserPreferences } from './user-preferences-stored'

export type AvatarMeta = {
  bytes: number
  version: number
}

export function listAvatarMeta(): Map<string, AvatarMeta> {
  const { db } = readDatastore()
  const rows = db
    .query<{ email: string; bytes: number; version: number }, []>(
      `SELECT email, length(avatar) AS bytes, avatar_version AS version
       FROM users
       WHERE avatar IS NOT NULL`
    )
    .all()
  const map = new Map<string, AvatarMeta>()
  for (const row of rows) map.set(row.email, { bytes: row.bytes, version: row.version })
  return map
}

export function userHasAvatar(email: string): boolean {
  const { db } = readDatastore()
  const row = db
    .query<{ present: number }, [string]>(
      'SELECT (avatar IS NOT NULL) AS present FROM users WHERE email = ? LIMIT 1'
    )
    .get(email.toLowerCase().trim())
  return row?.present === 1
}

export function getUserAvatar(email: string): Uint8Array | null {
  const { db } = readDatastore()
  const row = db
    .query<{ avatar: Uint8Array | null }, [string]>(
      'SELECT avatar FROM users WHERE email = ? LIMIT 1'
    )
    .get(email.toLowerCase().trim())
  return row?.avatar ?? null
}

export function setUserAvatar(email: string, bytes: Uint8Array): number {
  const db = openDatastore()
  try {
    const row = db
      .query<{ avatar_version: number }, [Uint8Array, string]>(
        `UPDATE users
         SET avatar = ?, avatar_version = avatar_version + 1
         WHERE email = ?
         RETURNING avatar_version`
      )
      .get(bytes, email.toLowerCase().trim())
    return row?.avatar_version ?? 0
  } finally {
    db.close()
  }
}

export function clearUserAvatar(email: string): number {
  const db = openDatastore()
  try {
    const row = db
      .query<{ avatar_version: number }, [string]>(
        `UPDATE users
         SET avatar = NULL, avatar_version = avatar_version + 1
         WHERE email = ?
         RETURNING avatar_version`
      )
      .get(email.toLowerCase().trim())
    return row?.avatar_version ?? 0
  } finally {
    db.close()
  }
}

export type UserIdentity = {
  login: string
  email: string
  hasAvatar: boolean
  avatarBytes: number
  avatarVersion: number
  displayName: string
}

export function listUserIdentities(): UserIdentity[] {
  const { db } = readDatastore()
  return db
    .query<
      {
        email: string
        preferences: string
        avatarBytes: number
        avatarVersion: number
      },
      []
    >(
      `SELECT email, preferences, COALESCE(length(avatar), 0) AS avatarBytes,
              avatar_version AS avatarVersion
       FROM users ORDER BY email`
    )
    .all()
    .map((row) => {
      const login = loginFromEmail(row.email)
      return {
        login,
        email: row.email,
        hasAvatar: row.avatarBytes > 0,
        avatarBytes: row.avatarBytes,
        avatarVersion: row.avatarVersion,
        displayName: parseStoredUserPreferences(row.preferences).displayName ?? login
      }
    })
}
