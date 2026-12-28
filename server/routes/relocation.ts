import { Hono } from 'hono'

import { authenticate, type AuthEnv } from '../utils/authenticate-user'
import { authorizeModule } from '../utils/authorize-role'
import { listRelocationRotations } from '../utils/relocation/query'

export const relocation = new Hono<AuthEnv>()

relocation.get('/', authenticate, authorizeModule('relocation'), (c) => {
  try {
    return c.json({ data: listRelocationRotations() })
  } catch (error) {
    console.error('[relocation] Error:', error)
    return c.json(
      {
        error: {
          code: 'internal_error',
          message: 'Erreur lors de la lecture de la relocation.'
        }
      },
      500
    )
  }
})
