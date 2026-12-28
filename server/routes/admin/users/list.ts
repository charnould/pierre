import { BUSINESS_MODULES } from '../../../../shared/modules'
import type { AdminUsersData } from '../../../../shared/users'
import type { AuthContext } from '../../../utils/authenticate-user'
import { listChatbotSummaries } from '../../../utils/chatbot-config'
import { getAdminUsers, getUserProfiles } from '../../../utils/handle-user'

export async function listUsers(c: AuthContext) {
  const [users, profiles, chatbots] = await Promise.all([
    getAdminUsers(),
    getUserProfiles(),
    listChatbotSummaries()
  ])
  const data: AdminUsersData = {
    users,
    profiles,
    modules: [...BUSINESS_MODULES],
    chatbots
  }
  return c.json({ data })
}
