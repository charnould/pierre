import { BUSINESS_MODULES } from '../../../../shared/modules'
import type { AdminUsersData } from '../../../../shared/users'
import type { AuthContext } from '../../../utils/authenticate-user'
import { getAdminUsers, getUserProfiles } from '../../../utils/handle-user'

export async function listUsers(c: AuthContext) {
  const [users, profiles] = await Promise.all([getAdminUsers(), getUserProfiles()])
  const data: AdminUsersData = {
    users,
    profiles,
    modules: [...BUSINESS_MODULES]
  }
  return c.json({ data })
}
