import type { Context } from 'hono'
import { z } from 'zod'

import { getDocumentBytes, streamDocumentResponse } from '../../utils/documents'
import { parseJsonBody } from '../../utils/http-body'
import {
  ackOttoActivities,
  getOttoManifest,
  getOttoRowById,
  OTTO_DEFAULT_PAGE_LIMIT,
  OTTO_MAX_PAGE_LIMIT,
  OttoQueryError,
  queryOttoTable
} from '../../utils/otto/query'
import { ensureOttoDb } from '../../utils/otto/snapshot'
import { recordTelemetry } from '../../utils/telemetry'

const AckBodySchema = z
  .object({
    ids: z.array(z.number().int().positive()).min(1).max(5000),
    status: z.enum(['envoye', 'echoue']).default('envoye'),
    reason: z.string().trim().min(1).max(500).optional()
  })
  .strict()
  .superRefine((data, ctx) => {
    if (data.reason !== undefined && data.status !== 'echoue') {
      ctx.addIssue({
        code: 'custom',
        path: ['reason'],
        message: 'Le motif reason n’est accepté qu’avec status = "echoue".'
      })
    }
  })

const RESERVED_QUERY_KEYS = new Set(['after', 'limit'])

function handleOttoQueryError(c: Context, error: unknown): Response {
  if (error instanceof OttoQueryError) {
    c.header('Cache-Control', 'private, no-store')
    return c.json({ error: { code: error.code, message: error.message } }, error.status)
  }
  throw error
}

export async function getOttoDbHandler(c: Context) {
  const result = ensureOttoDb(c.req.header('if-none-match'))
  const etagHeader = `"${result.etag}"`
  if (result.notModified) {
    return new Response(null, {
      status: 304,
      headers: {
        'Cache-Control': 'private, no-store',
        ETag: etagHeader,
        Vary: 'Accept-Encoding'
      }
    })
  }

  const raw = await Bun.file(result.path).bytes()
  const acceptEncoding = (c.req.header('accept-encoding') ?? '').toLowerCase()
  const useZstd = acceptEncoding.includes('zstd')
  const payload = useZstd ? new Uint8Array(Bun.zstdCompressSync(raw)) : raw

  recordTelemetry('donnees.otto_sortant')
  const headers: Record<string, string> = {
    'Content-Type': 'application/vnd.sqlite3',
    'Cache-Control': 'private, no-store',
    ETag: etagHeader,
    Vary: 'Accept-Encoding'
  }
  if (useZstd) headers['Content-Encoding'] = 'zstd'
  return new Response(payload, { status: 200, headers })
}

export function getOttoManifestHandler(c: Context) {
  const manifest = getOttoManifest()
  c.header('Cache-Control', 'private, no-store')
  return c.json({ data: manifest })
}

export function getOttoTableHandler(c: Context) {
  const tableName = c.req.param('table')?.trim() ?? ''
  if (!tableName) {
    c.header('Cache-Control', 'private, no-store')
    return c.json({ error: { code: 'table_not_found', message: 'Nom de table requis.' } }, 404)
  }

  const searchParams = new URL(c.req.url).searchParams
  const after = searchParams.get('after') ?? undefined
  const rawLimit = searchParams.get('limit')

  let limit = OTTO_DEFAULT_PAGE_LIMIT
  if (rawLimit !== null && rawLimit !== '') {
    const parsed = Number(rawLimit)
    if (!Number.isInteger(parsed) || parsed < 1 || parsed > OTTO_MAX_PAGE_LIMIT) {
      c.header('Cache-Control', 'private, no-store')
      return c.json(
        {
          error: {
            code: 'invalid_query',
            message: `limit doit être un entier entre 1 et ${OTTO_MAX_PAGE_LIMIT}.`
          }
        },
        400
      )
    }
    limit = parsed
  }

  const filters: Array<[string, string]> = []
  for (const [key, value] of searchParams.entries()) {
    if (RESERVED_QUERY_KEYS.has(key)) continue
    filters.push([key, value])
  }

  try {
    const page = queryOttoTable({ table: tableName, after, limit, filters })
    recordTelemetry('donnees.otto_sortant')
    c.header('Cache-Control', 'private, no-store')
    return c.json({
      data: page.rows,
      meta: {
        table: page.table,
        primaryKey: page.primaryKey,
        columns: page.columns,
        nextAfter: page.nextAfter
      }
    })
  } catch (error) {
    return handleOttoQueryError(c, error)
  }
}

export function getOttoRowHandler(c: Context) {
  const tableName = c.req.param('table')?.trim() ?? ''
  const id = c.req.param('id')?.trim() ?? ''
  if (!id) {
    c.header('Cache-Control', 'private, no-store')
    return c.json({ error: { code: 'invalid_id', message: 'Identifiant requis.' } }, 400)
  }
  try {
    const row = getOttoRowById(tableName, id)
    if (!row) {
      c.header('Cache-Control', 'private, no-store')
      return c.json(
        {
          error: {
            code: 'not_found',
            message: `Enregistrement introuvable dans ${tableName}.`
          }
        },
        404
      )
    }
    recordTelemetry('donnees.otto_sortant')
    c.header('Cache-Control', 'private, no-store')
    return c.json({ data: row })
  } catch (error) {
    return handleOttoQueryError(c, error)
  }
}

export function getOttoDocumentContentHandler(c: Context) {
  const id = c.req.param('id')?.trim() ?? ''
  if (!id) {
    c.header('Cache-Control', 'private, no-store')
    return c.json(
      {
        error: {
          code: 'invalid_id',
          message: 'Identifiant de document requis.'
        }
      },
      400
    )
  }
  const doc = getDocumentBytes(id, { onlyValid: true })
  if (!doc) {
    c.header('Cache-Control', 'private, no-store')
    return c.json({ error: { code: 'not_found', message: 'Document validé introuvable.' } }, 404)
  }
  recordTelemetry('donnees.otto_sortant')
  return streamDocumentResponse(c, doc)
}

export async function patchOttoActivitiesHandler(c: Context) {
  c.header('Cache-Control', 'private, no-store')
  const parsed = await parseJsonBody(c, AckBodySchema)
  if (!parsed.ok) return parsed.response
  const updated = ackOttoActivities(parsed.data)
  return c.json({ data: { updated } })
}
