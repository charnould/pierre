import type { Context, Env } from 'hono'
import { bearerAuth } from 'hono/bearer-auth'
import { createMiddleware } from 'hono/factory'

import type { User } from './_schema'
import { assertSameOrigin, resolveSessionUser } from './auth'
import { verifyOttoToken } from './otto-tokens'

export type AppEnv = { Variables: { user: User | null } }
export type AuthEnv = { Variables: { user: User } }
export type AppContext = Context<AppEnv>
export type AuthContext = Context<AuthEnv>

const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS'])

const unauthorizedOtto = (c: Context) =>
  c.json({ error: { code: 'unauthorized', message: 'Authentication required' } }, 401)

export const authenticateOtto = bearerAuth<Env>({
  verifyToken: (token) => verifyOttoToken(token),
  noAuthenticationHeader: { message: unauthorizedOtto },
  invalidAuthenticationHeader: { message: unauthorizedOtto },
  invalidToken: { message: unauthorizedOtto }
})

export const authenticate = createMiddleware<AuthEnv>(async (c, next) => {
  const user = resolveSessionUser(c)
  if (user === null) {
    return c.json({ error: { code: 'unauthorized', message: 'Authentication required' } }, 401)
  }
  if (!SAFE_METHODS.has(c.req.method)) {
    const originError = assertSameOrigin(c)
    if (originError) return originError
  }
  c.set('user', user)
  return next()
})

export const authenticateOptional = createMiddleware<AppEnv>(async (c, next) => {
  const user = resolveSessionUser(c)
  if (user !== null && !SAFE_METHODS.has(c.req.method)) {
    const originError = assertSameOrigin(c)
    if (originError) return originError
  }
  c.set('user', user)
  return next()
})
