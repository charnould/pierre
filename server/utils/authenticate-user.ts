import type { Context, Env } from 'hono'
import { bearerAuth } from 'hono/bearer-auth'
import { createMiddleware } from 'hono/factory'

import { getUser } from '../utils/handle-user'
import type { User } from './_schema'
import { getAuth } from './auth'

export type AppEnv = { Variables: { user: User | null } }
export type AuthEnv = { Variables: { user: User } }
export type AppContext = Context<AppEnv>
export type AuthContext = Context<AuthEnv>

const readSessionUser = async (c: Context): Promise<User | null> => {
  if (!c.req.header('cookie')) return null
  const { headers, response: session } = await getAuth().api.getSession({
    headers: c.req.raw.headers,
    returnHeaders: true
  })
  for (const cookie of headers.getSetCookie()) {
    c.header('Set-Cookie', cookie, { append: true })
  }
  if (!session) return null
  return (await getUser(session.user.email)) ?? null
}

export const authenticateOtto = createMiddleware<Env>(async (c, next) => {
  const token = Bun.env['OTTO_TOKEN']
  if (!token) {
    return c.json({ error: { code: 'misconfigured', message: 'OTTO_TOKEN is required' } }, 503)
  }
  const auth = c.req.header('authorization')
  if (!auth?.startsWith('Bearer ')) {
    return c.json({ error: { code: 'unauthorized', message: 'Authentication required' } }, 401)
  }
  return await bearerAuth({ token })(c, next)
})

export const authenticate = createMiddleware<AuthEnv>(async (c, next) => {
  const user = await readSessionUser(c)
  if (user === null) {
    return c.json({ error: { code: 'unauthorized', message: 'Authentication required' } }, 401)
  }
  c.set('user', user)
  return next()
})

export const authenticateOptional = createMiddleware<AppEnv>(async (c, next) => {
  c.set('user', await readSessionUser(c))
  return next()
})
