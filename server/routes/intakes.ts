import { type Context, Hono } from 'hono'
import { bodyLimit } from 'hono/body-limit'

import { authenticate, type AuthEnv } from '../utils/authenticate-user'
import { authorizeModule } from '../utils/authorize-role'
import { jsonDomainError, parseJsonBody } from '../utils/http-body'
import { IntakesError } from '../utils/intakes/errors'
import { exportIntakeZip } from '../utils/intakes/export-zip'
import { CreateIntakeBodySchema, PatchIntakeBodySchema } from '../utils/intakes/schemas'
import {
  closeIntake,
  createIntake,
  deleteIntake,
  getIntakeLogo,
  listIntakes,
  publishIntake,
  purgeIntake,
  reopenIntake,
  revokeIntake,
  updateIntake
} from '../utils/intakes/store'
import { getIntakeSubmissionFile } from '../utils/intakes/submissions'

async function runIntake(
  c: Context<AuthEnv>,
  context: string,
  fn: () => Response | Promise<Response>
): Promise<Response> {
  try {
    return await fn()
  } catch (error) {
    if (error instanceof IntakesError) return jsonDomainError(c, error)
    console.error(`[intakes.${context}]`, error)
    return c.json(
      {
        error: { code: 'internal_error', message: 'Erreur interne Collectes' }
      },
      500
    )
  }
}

function contentDispositionFilename(filename: string): string {
  const ascii = filename.replace(/[^\x20-\x7e]|["\\]/g, '_')
  return `attachment; filename="${ascii}"; filename*=UTF-8''${encodeURIComponent(filename)}`
}

export function sendBinary(
  c: Context,
  bytes: Uint8Array,
  headers: Record<string, string>
): Response {
  const body =
    bytes.buffer instanceof ArrayBuffer
      ? new Uint8Array(bytes.buffer, bytes.byteOffset, bytes.byteLength)
      : bytes.slice()
  return c.body(body, 200, headers)
}

const INTAKE_JSON_BODY_LIMIT = 1024 * 1024

const intakeBodyLimit = bodyLimit({
  maxSize: INTAKE_JSON_BODY_LIMIT,
  onError: (c) =>
    c.json(
      {
        error: { code: 'body_too_large', message: 'Requête trop volumineuse' }
      },
      413
    )
})

export const intakes = new Hono<AuthEnv>()

intakes.use('*', authenticate, authorizeModule('intake'))

intakes.get('/', (c) => runIntake(c, 'list', () => c.json({ data: listIntakes(c.get('user')) })))

intakes.post('/', intakeBodyLimit, (c) =>
  runIntake(c, 'create', async () => {
    const parsed = await parseJsonBody(c, CreateIntakeBodySchema)
    if (!parsed.ok) return parsed.response
    return c.json({ data: createIntake(c.get('user').email, parsed.data) }, 201)
  })
)

intakes.patch('/:id', intakeBodyLimit, (c) =>
  runIntake(c, 'patch', async () => {
    const parsed = await parseJsonBody(c, PatchIntakeBodySchema)
    if (!parsed.ok) return parsed.response
    return c.json({
      data: updateIntake(c.req.param('id'), c.get('user'), parsed.data)
    })
  })
)

intakes.delete('/:id', (c) =>
  runIntake(c, 'delete', () => {
    deleteIntake(c.req.param('id'), c.get('user'))
    return c.json({ data: { deleted: true } })
  })
)

intakes.post('/:id/publish', (c) =>
  runIntake(c, 'publish', () => c.json({ data: publishIntake(c.req.param('id'), c.get('user')) }))
)

intakes.post('/:id/revoke', (c) =>
  runIntake(c, 'revoke', () => c.json({ data: revokeIntake(c.req.param('id'), c.get('user')) }))
)

intakes.post('/:id/close', (c) =>
  runIntake(c, 'close', () => c.json({ data: closeIntake(c.req.param('id'), c.get('user')) }))
)

intakes.post('/:id/reopen', (c) =>
  runIntake(c, 'reopen', () => c.json({ data: reopenIntake(c.req.param('id'), c.get('user')) }))
)

intakes.post('/:id/purge', (c) =>
  runIntake(c, 'purge', () => c.json({ data: purgeIntake(c.req.param('id'), c.get('user')) }))
)

intakes.get('/:id/logo', (c) =>
  runIntake(c, 'logo', () => {
    const logo = getIntakeLogo(c.req.param('id'), c.get('user'))
    if (!logo) {
      return c.json({ error: { code: 'not_found', message: 'Logo introuvable' } }, 404)
    }
    return sendBinary(c, logo.bytes, {
      'content-type': 'image/png',
      'cache-control': 'no-store',
      'x-content-type-options': 'nosniff'
    })
  })
)

intakes.get('/:id/export.zip', (c) =>
  runIntake(c, 'export', async () => {
    const exported = await exportIntakeZip(c.req.param('id'), c.get('user'))
    return sendBinary(c, exported.bytes, {
      'content-type': 'application/zip',
      'content-disposition': contentDispositionFilename(exported.filename),
      'cache-control': 'no-store'
    })
  })
)

intakes.get('/:id/submissions/:submissionId/files/:filename', (c) =>
  runIntake(c, 'file', () => {
    const file = getIntakeSubmissionFile(
      c.req.param('id'),
      c.req.param('submissionId'),
      c.req.param('filename'),
      c.get('user')
    )
    if (!file) {
      return c.json({ error: { code: 'not_found', message: 'Pièce jointe introuvable' } }, 404)
    }
    return sendBinary(c, file.bytes, {
      'content-type': file.mimeType,
      'content-disposition': contentDispositionFilename(file.filename),
      'cache-control': 'no-store',
      'x-content-type-options': 'nosniff'
    })
  })
)
