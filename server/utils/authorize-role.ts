import type { Context } from 'hono'
import { createMiddleware } from 'hono/factory'

import { ACTIVITY_MODULES, type ActivityModule } from '../../shared/activities'
import {
  businessModuleForActivityModule,
  type BusinessModuleId,
  LEASE_WRITER_MODULES
} from '../../shared/modules'
import type { User } from './_schema'
import type { AuthEnv } from './authenticate-user'

const forbidden = (c: Context) =>
  c.json({ error: { code: 'forbidden', message: 'Insufficient permissions' } }, 403)

export const userCanAccessModule = (user: User, moduleId: BusinessModuleId | null): boolean =>
  moduleId !== null && user.moduleIds.includes(moduleId)

export const userCanWriteActivityModule = (user: User, module: ActivityModule): boolean => {
  if (module === 'bail') {
    return LEASE_WRITER_MODULES.some((id) => user.moduleIds.includes(id))
  }
  return userCanAccessModule(user, businessModuleForActivityModule(module))
}

export const activityModulesForUser = (user: User): ActivityModule[] =>
  ACTIVITY_MODULES.filter((module) =>
    module === 'bail'
      ? LEASE_WRITER_MODULES.some((id) => user.moduleIds.includes(id))
      : userCanAccessModule(user, businessModuleForActivityModule(module))
  )

export const authorizeAdministrator = createMiddleware<AuthEnv>(async (c, next) => {
  const user = c.get('user')
  if (!user.isAdministrator) return forbidden(c)
  return next()
})

export const authorizeModule = (moduleId: BusinessModuleId) =>
  createMiddleware<AuthEnv>(async (c, next) => {
    const user = c.get('user')
    if (!userCanAccessModule(user, moduleId)) return forbidden(c)
    return next()
  })

export const authorizeAnyModule = (...moduleIds: BusinessModuleId[]) =>
  createMiddleware<AuthEnv>(async (c, next) => {
    const user = c.get('user')
    if (!moduleIds.some((moduleId) => user.moduleIds.includes(moduleId))) return forbidden(c)
    return next()
  })
