import { Hono } from 'hono'

import { CreateOttoTokenBody } from '../../../shared/otto-tokens'
import type { AuthEnv } from '../../utils/authenticate-user'
import { createOttoToken, listOttoTokens, revokeOttoToken } from '../../utils/otto-tokens'

export const ottoTokens = new Hono<AuthEnv>()

ottoTokens.get('/', (c) => c.json({ data: listOttoTokens() }))

ottoTokens.post('/', async (c) => {
  const raw = await c.req.json().catch(() => null)
  const parsed = CreateOttoTokenBody.safeParse(raw)
  if (!parsed.success) {
    return c.json(
      {
        error: {
          code: 'validation_error',
          message: parsed.error.issues[0]?.message ?? 'Nom de jeton invalide.'
        }
      },
      400
    )
  }
  return c.json({ data: createOttoToken(parsed.data.name) }, 201)
})

ottoTokens.delete('/:id', (c) => {
  const id = c.req.param('id')
  if (!id || !revokeOttoToken(id)) {
    return c.json({ error: { code: 'not_found', message: 'Jeton OTTO introuvable.' } }, 404)
  }
  return c.body(null, 204)
})
