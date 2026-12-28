import { useEffect, useSyncExternalStore } from 'react'

import {
  ensureUserAvatar,
  getOrgUsersListVersion,
  resolveOrgUserByLoginOrEmail,
  resolveUserAvatar,
  subscribeOrgUsersCache
} from '@/shared/lib/org-users-cache'

export function useOrgUsersVersion(): number {
  return useSyncExternalStore(subscribeOrgUsersCache, getOrgUsersListVersion, () => 0)
}

export function useUserAvatar(login: string | undefined): string | null {
  const key = login?.trim().toLowerCase() ?? ''
  const avatar = useSyncExternalStore(
    subscribeOrgUsersCache,
    () => (key ? resolveUserAvatar(key) : null),
    () => null
  )
  const requestKey = useSyncExternalStore(
    subscribeOrgUsersCache,
    () => {
      if (!key) return ''
      const user = resolveOrgUserByLoginOrEmail(key)
      return user?.hasAvatar ? `${user.email}\0${user.avatarVersion}` : ''
    },
    () => ''
  )
  useEffect(() => {
    if (requestKey) ensureUserAvatar(key)
  }, [key, requestKey])
  return avatar
}
