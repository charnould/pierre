import type { Context } from 'hono'
import { createMiddleware } from 'hono/factory'

import type { User } from './_schema'
import { assertSameOrigin, resolveSessionUser } from './auth'
import { type VerifiedOttoToken, verifyOttoToken } from './otto-tokens'

export type AppEnv = { Variables: { user: User | null } }
export type AuthEnv = { Variables: { user: User } }
export type OttoEnv = { Variables: { ottoToken: VerifiedOttoToken } }
export type AppContext = Context<AppEnv>
export type AuthContext = Context<AuthEnv>

const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS'])
const BEARER_HEADER_RE = /^Bearer\s+(\S+)$/i

function unauthorizedOtto(c: Context) {
  return c.json({ error: { code: 'unauthorized', message: 'Authentication required' } }, 401)
}

export const authenticateOtto = createMiddleware<OttoEnv>(async (c, next) => {
  const header = c.req.header('Authorization')?.trim()
  const match = header ? BEARER_HEADER_RE.exec(header) : null
  const verified = match?.[1] ? verifyOttoToken(match[1]) : null
  if (!verified) return unauthorizedOtto(c)
  c.set('ottoToken', verified)
  return next()
})

export function requireOttoAccess(required: 'push' | 'pull') {
  return createMiddleware<OttoEnv>(async (c, next) => {
    const { access } = c.get('ottoToken')
    if (access !== 'all' && access !== required) {
      return c.json(
        { error: { code: 'forbidden', message: 'Droits du jeton OTTO insuffisants' } },
        403
      )
    }
    return next()
  })
}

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
