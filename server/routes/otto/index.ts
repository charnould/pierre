import { Hono } from 'hono'
import { bodyLimit } from 'hono/body-limit'

import { authenticateOtto } from '../../utils/authenticate-user'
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

export const otto = new Hono()

otto.use('*', authenticateOtto)
otto.get('/', getOttoManifestHandler)
otto.get('/documents/:id/content', getOttoDocumentContentHandler)
otto.get('/:table/:id', getOttoRowHandler)
otto.get('/:table', getOttoTableHandler)
otto.patch('/activites', planBodyLimit, patchOttoActivitiesHandler)
otto.post('/', planBodyLimit, postOttoPlan)
otto.post('/:id/commit', postOttoCommit)
otto.put('/:id/:filename', putBodyLimit, putOttoFile)
