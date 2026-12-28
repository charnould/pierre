import type { BusinessModuleId } from './modules'

export type OrgUser = {
  login: string
  email: string
  hasAvatar: boolean
  avatarBytes: number
  avatarVersion: number
  displayName: string
}

export type UserPrincipal = {
  email: string
  isAdministrator: boolean
  moduleIds: BusinessModuleId[]
  chatbotIds: string[]
  preferredName: string | null
}

export type AdminUserProfile = {
  id: string
  name: string
  moduleIds: BusinessModuleId[]
  chatbotIds: string[]
}

export type AdminUser = Omit<UserPrincipal, 'preferredName'> & {
  profileId: string | null
}

export type AdminUsersData = {
  users: AdminUser[]
  profiles: AdminUserProfile[]
  modules: Array<{ id: BusinessModuleId; label: string }>
  chatbots: Array<{ id: string; label: string }>
}

export type AdminApiError = {
  error: {
    code: string
    message: string
    details?: Array<{ row: number; message: string }>
  }
}

export type ImportAdminUsersResponse =
  { data: { created: number; updated: number } } | AdminApiError

export type UploadMyAvatarResponse = {
  data: {
    hasAvatar: boolean
    avatarBytes: number
    avatarVersion: number
    displayName: string
  }
}
