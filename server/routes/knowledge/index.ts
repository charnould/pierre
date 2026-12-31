import { Hono } from 'hono'
import { bodyLimit } from 'hono/body-limit'

import { authenticate, type AuthEnv } from '../../utils/authenticate-user'
import { authorizeAdministrator } from '../../utils/authorize-role'
import {
  deleteKnowledgeSourceController,
  getKnowledge,
  getKnowledgeSourcePreview,
  MAX_KNOWLEDGE_UPLOAD_BYTES,
  patchKnowledgeSource,
  postKnowledgeSources
} from './handlers'

const uploadBodyLimit = bodyLimit({
  maxSize: MAX_KNOWLEDGE_UPLOAD_BYTES + 64 * 1024,
  onError: (c) =>
    c.json(
      {
        error: {
          code: 'file_too_large',
          message: 'Le fichier dépasse 256 Mo.'
        }
      },
      413
    )
})

export const knowledge = new Hono<AuthEnv>()

knowledge.use('*', authenticate, authorizeAdministrator)
knowledge.get('/', getKnowledge)
knowledge.post('/sources', uploadBodyLimit, postKnowledgeSources)
knowledge.get('/sources/:id/preview', getKnowledgeSourcePreview)
knowledge.patch('/sources/:id', patchKnowledgeSource)
knowledge.delete('/sources/:id', deleteKnowledgeSourceController)
