import { Hono } from 'hono'
import { bodyLimit } from 'hono/body-limit'

import { authenticateOtto, type OttoEnv, requireOttoAccess } from '../../utils/authenticate-user'
import {
  getOttoFilesHandler,
  headOttoCoreHandler,
  MAX_OTTO_PUT_BYTES,
  putOttoCoreHandler,
  putOttoFileHandler
} from './in'
import {
  getOttoDbHandler,
  getOttoDocumentContentHandler,
  getOttoManifestHandler,
  getOttoRowHandler,
  getOttoTableHandler,
  patchOttoActivitiesHandler
} from './out'

const ackBodyLimit = bodyLimit({
  maxSize: 512 * 1024,
  onError: (c) =>
    c.json(
      {
        error: {
          code: 'body_too_large',
          message: 'La charge JSON est trop volumineuse.'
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

// Entrant (push | all) — Hono dispatches HEAD through GET routes
otto.get('/core', requireOttoAccess('push'), headOttoCoreHandler)
otto.put('/core', requireOttoAccess('push'), putBodyLimit, putOttoCoreHandler)
otto.get('/files', requireOttoAccess('push'), getOttoFilesHandler)
otto.put('/files/:filename', requireOttoAccess('push'), putBodyLimit, putOttoFileHandler)

// Sortant (pull | all) — routes fixes enregistrées avant /:table
otto.get('/db', requireOttoAccess('pull'), getOttoDbHandler)
otto.get('/', requireOttoAccess('pull'), getOttoManifestHandler)
otto.get('/documents/:id/content', requireOttoAccess('pull'), getOttoDocumentContentHandler)
otto.patch('/activites', requireOttoAccess('pull'), ackBodyLimit, patchOttoActivitiesHandler)
otto.get('/:table/:id', requireOttoAccess('pull'), getOttoRowHandler)
otto.get('/:table', requireOttoAccess('pull'), getOttoTableHandler)
