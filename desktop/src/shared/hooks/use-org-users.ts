import type { OrgUser } from '@pierre/shared/users'
import { useEffect, useState } from 'react'

import { fetchOrgUsers, resolveOrgUsersUrl } from '@/shared/lib/org-users-cache'

export type OrgUsersState = {
  users: OrgUser[]
  loading: boolean
}

const EMPTY_USERS: OrgUser[] = []

/** Org users for @mentions and collaborator pickers. Cached per server URL. */
export function useOrgUsers(url?: string, enabled = true): OrgUsersState {
  const requestKey = url ?? ''
  const [snapshot, setSnapshot] = useState<{
    key: string
    users: OrgUser[]
  } | null>(null)

  useEffect(() => {
    if (!enabled) return
    let cancelled = false
    void resolveOrgUsersUrl(url)
      .then((base) => (base ? fetchOrgUsers(base) : []))
      .then((list) => {
        if (cancelled) return
        setSnapshot({ key: requestKey, users: list })
      })
      .catch(() => {
        if (cancelled) return
        setSnapshot({ key: requestKey, users: [] })
      })
    return () => {
      cancelled = true
    }
  }, [enabled, requestKey, url])

  if (!enabled) return { users: EMPTY_USERS, loading: false }

  return {
    users: snapshot?.key === requestKey ? snapshot.users : EMPTY_USERS,
    loading: snapshot?.key !== requestKey
  }
}
