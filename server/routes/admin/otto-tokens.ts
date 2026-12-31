import { Hono } from 'hono'

import { CreateOttoTokenBodySchema } from '../../../shared/otto-tokens'
import type { AuthEnv } from '../../utils/authenticate-user'
import { parseJsonBody } from '../../utils/http-body'
import { createOttoToken, listOttoTokens, revokeOttoToken } from '../../utils/otto-tokens'

export const ottoTokens = new Hono<AuthEnv>()

ottoTokens.get('/', (c) => c.json({ data: listOttoTokens() }))

ottoTokens.post('/', async (c) => {
  const parsed = await parseJsonBody(c, CreateOttoTokenBodySchema, {
    code: 'validation_error',
    invalidJsonMessage: 'Nom de jeton invalide.'
  })
  if (!parsed.ok) return parsed.response
  return c.json({ data: createOttoToken(parsed.data.name, parsed.data.access) }, 201)
})

ottoTokens.delete('/:id', (c) => {
  const id = c.req.param('id')
  if (!id || !revokeOttoToken(id)) {
    return c.json({ error: { code: 'not_found', message: 'Jeton OTTO introuvable.' } }, 404)
  }
  return c.body(null, 204)
})
