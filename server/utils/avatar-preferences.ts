import { loginFromEmail } from '../../shared/activities'
import {
  isReservedDisplayName,
  normalizeDisplayName,
  normalizePreferredName,
  type UserPreferences
} from '../../shared/user-preferences'
import { getUserPreferences, patchUserPreferences } from './automations/store'
import { openDatastore } from './datastore-db'
import { name } from './setup-store'
import { parseStoredUserPreferences, storedUserPreferences } from './user-preferences-stored'

function defaultDisplayName(email: string): string {
  return loginFromEmail(email)
}

function displayNameFromPrefs(email: string, prefs: UserPreferences): string {
  if (prefs.displayName) return prefs.displayName
  return defaultDisplayName(email)
}

/** Resolved display name (custom or email local-part). */
export function resolveDisplayName(email: string): string {
  return displayNameFromPrefs(email, getUserPreferences(email))
}

/**
 * Persist custom display name.
 * null / empty / equal to email local-part → clear (use default).
 */
export function setDisplayName(email: string, raw: string | null): string {
  const fallback = defaultDisplayName(email)
  let next = raw === null || raw === '' ? null : normalizeDisplayName(raw)
  if (next && next.toLowerCase() === fallback.toLowerCase()) next = null
  patchUserPreferences(email, { displayName: next })
  return next ?? fallback
}

export type MePreferencesPatch = {
  hasAvatar: boolean
  displayName: string
  preferredName: string | null
}

/** Apply a partial preferences patch for the current user. */
export function patchMePreferences(
  email: string,
  body: {
    avatar?: unknown
    displayName?: unknown
    preferredName?: unknown
  }
): MePreferencesPatch | { error: string } {
  const hasAvatar = 'avatar' in body
  const hasDisplayName = 'displayName' in body
  const hasPreferredName = 'preferredName' in body
  if (!hasAvatar && !hasDisplayName && !hasPreferredName) {
    return { error: 'avatar, displayName or preferredName required' }
  }

  if (hasDisplayName) {
    if (body.displayName !== null && typeof body.displayName !== 'string') {
      return { error: 'displayName must be a string or null' }
    }
    const normalized = normalizeDisplayName(body.displayName)
    const fallback = defaultDisplayName(email)
    const isCustom = normalized !== null && normalized.toLowerCase() !== fallback.toLowerCase()
    if (isCustom && isReservedDisplayName(normalized, name())) {
      return { error: 'displayName is reserved for the AI' }
    }
  }

  if (hasPreferredName && body.preferredName !== null && typeof body.preferredName !== 'string') {
    return { error: 'preferredName must be a string or null' }
  }

  if (hasAvatar && body.avatar !== null) {
    return { error: 'avatar must be null (use POST /me/avatar to upload)' }
  }

  const normalizedEmail = email.toLowerCase().trim()
  const db = openDatastore()
  try {
    return db
      .transaction(() => {
        const row = db
          .query<{ preferences: string | null; hasAvatar: number }, [string]>(
            `SELECT preferences, avatar IS NOT NULL AS hasAvatar
           FROM users WHERE email = ? LIMIT 1`
          )
          .get(normalizedEmail)
        if (!row) return { error: 'user not found' }
        const prefs = parseStoredUserPreferences(row.preferences)
        const fallback = defaultDisplayName(email)
        const normalized =
          hasDisplayName && body.displayName !== null
            ? normalizeDisplayName(body.displayName)
            : null
        const displayName = normalized?.toLowerCase() === fallback.toLowerCase() ? null : normalized
        const preferredName = hasPreferredName
          ? normalizePreferredName(body.preferredName)
          : prefs.preferredName
        const nextPrefs = {
          ...prefs,
          ...(hasDisplayName ? { displayName } : {}),
          ...(hasPreferredName ? { preferredName } : {})
        }
        db.run(
          `UPDATE users
         SET preferences = ?,
             avatar = CASE WHEN ? THEN NULL ELSE avatar END,
             avatar_version = avatar_version + CASE WHEN ? THEN 1 ELSE 0 END
         WHERE email = ?`,
          [
            JSON.stringify(storedUserPreferences(nextPrefs)),
            hasAvatar ? 1 : 0,
            hasAvatar ? 1 : 0,
            normalizedEmail
          ]
        )
        return {
          hasAvatar: hasAvatar ? false : row.hasAvatar === 1,
          displayName: nextPrefs.displayName ?? fallback,
          preferredName: nextPrefs.preferredName
        }
      })
      .immediate()
  } finally {
    db.close()
  }
}
