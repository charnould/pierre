import { Hono } from 'hono'
import { bodyLimit } from 'hono/body-limit'

import { authenticate, type AuthEnv } from '../../utils/authenticate-user'
import { postEmail } from './email'
import { postErp } from './erp'
import { postExternal } from './external'
import { postMaileva } from './maileva'
import { postRcs } from './rcs'

// 10 MB PDF/DOCX base64-encoded (~13.4 MB) plus JSON envelope overhead.
const MAILEVA_BODY_LIMIT = bodyLimit({
  maxSize: 15 * 1024 * 1024,
  onError: (c) =>
    c.json(
      {
        error: { code: 'invalid_body', message: 'Le document dépasse la taille maximale autorisée' }
      },
      413
    )
})

export const communications = new Hono<AuthEnv>()

communications.post('/rcs', authenticate, postRcs)
communications.post('/email', authenticate, postEmail)
communications.post('/courrier', authenticate, MAILEVA_BODY_LIMIT, postMaileva('courrier'))
communications.post('/lrar', authenticate, MAILEVA_BODY_LIMIT, postMaileva('lrar'))
communications.post('/lre', authenticate, MAILEVA_BODY_LIMIT, postMaileva('lre'))
communications.post('/ere', authenticate, MAILEVA_BODY_LIMIT, postMaileva('ere'))
communications.post('/erp', authenticate, postErp)
communications.post('/external', authenticate, postExternal)
