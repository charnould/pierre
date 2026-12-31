import { Hono } from 'hono'
import { bodyLimit } from 'hono/body-limit'

import { authenticateOtto, type OttoEnv, requireOttoAccess } from '../../utils/authenticate-user'
import { MAX_OTTO_PUT_BYTES, postOttoCommit, postOttoPlan, putOttoFile } from './handlers'
import {
  getOttoDocumentContentHandler,
  getOttoManifestHandler,
  getOttoRowHandler,
  getOttoTableHandler,
  patchOttoActivitiesHandler
} from './out'

const planBodyLimit = bodyLimit({
  maxSize: 512 * 1024,
  onError: (c) =>
    c.json(
      {
        error: {
          code: 'body_too_large',
          message: 'Le manifeste PLAN est trop volumineux.'
        }
      },
      413
    )
})

const putBodyLimit = bodyLimit({
  maxSize: MAX_OTTO_PUT_BYTES,
  onError: (c) =>
    c.json(
      {
        error: {
          code: 'file_too_large',
          message: 'Le fichier compressé dépasse 256 Mo.'
        }
      },
      413
    )
})

export const otto = new Hono<OttoEnv>()

otto.use('*', authenticateOtto)
otto.get('/', requireOttoAccess('pull'), getOttoManifestHandler)
otto.get('/documents/:id/content', requireOttoAccess('pull'), getOttoDocumentContentHandler)
otto.get('/:table/:id', requireOttoAccess('pull'), getOttoRowHandler)
otto.get('/:table', requireOttoAccess('pull'), getOttoTableHandler)
otto.patch('/activites', requireOttoAccess('pull'), planBodyLimit, patchOttoActivitiesHandler)
otto.post('/', requireOttoAccess('push'), planBodyLimit, postOttoPlan)
otto.post('/:id/commit', requireOttoAccess('push'), postOttoCommit)
otto.put('/:id/:filename', requireOttoAccess('push'), putBodyLimit, putOttoFile)
