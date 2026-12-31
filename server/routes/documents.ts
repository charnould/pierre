import { Hono } from 'hono'

import { isActivityModule } from '../../shared/activities'
import { authenticate, type AuthEnv } from '../utils/authenticate-user'
import { activityModulesForUser } from '../utils/authorize-role'
import { canAccessCollaboratorActivityTarget } from '../utils/collaborator-access'
import { readDatastore } from '../utils/datastore-db'
import { getDocumentBytes, streamDocumentResponse } from '../utils/documents'

export const documents = new Hono<AuthEnv>()

documents.get('/:id/content', authenticate, (c) => {
  const id = c.req.param('id')?.trim()
  if (!id) {
    return c.json(
      {
        error: {
          code: 'invalid_id',
          message: 'Identifiant de document requis'
        }
      },
      400
    )
  }

  const doc = getDocumentBytes(id)
  if (!doc) {
    return c.json({ error: { code: 'not_found', message: 'Document introuvable' } }, 404)
  }

  const user = c.get('user')
  if (
    !isActivityModule(doc.meta.module) ||
    !activityModulesForUser(user).includes(doc.meta.module) ||
    !canAccessCollaboratorActivityTarget(
      readDatastore().db,
      doc.meta.module,
      doc.meta.id_dossier,
      user
    )
  ) {
    return c.json({ error: { code: 'forbidden', message: 'Insufficient permissions' } }, 403)
  }

  return streamDocumentResponse(c, doc)
})
