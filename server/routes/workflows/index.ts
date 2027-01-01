import { Hono } from 'hono'
import { bodyLimit } from 'hono/body-limit'

import { authenticate, type AuthEnv } from '../../utils/authenticate-user'
import { generateWorkflow } from './generate'

export const workflows = new Hono<AuthEnv>()

// 20 tours de 10 000 caractères, en UTF-8.
workflows.post(
  '/',
  bodyLimit({
    maxSize: 1024 * 1024,
    onError: (c) =>
      c.json({ error: { code: 'body_too_large', message: 'Request body is too large' } }, 413)
  }),
  authenticate,
  generateWorkflow
)
