import type { Context } from 'hono'
import { z } from 'zod'

import { type Row, toCsv } from '../../../shared/csv'
import { getDocumentBytes, streamDocumentResponse } from '../../utils/documents'
import { parseJsonBody } from '../../utils/http-body'
import {
  ackOttoActivities,
  getOttoManifest,
  getOttoRowById,
  isOttoPublicTable,
  OTTO_DEFAULT_PAGE_LIMIT,
  OTTO_MAX_PAGE_LIMIT,
  OttoQueryError,
  queryOttoTable
} from '../../utils/otto/query'
import { recordTelemetry } from '../../utils/telemetry'

const AckBodySchema = z
  .object({
    sentActivityIds: z.array(z.number().int().positive()).min(1).max(5000)
  })
  .strict()

const RESERVED_QUERY_KEYS = new Set(['since', 'after', 'limit'])

function toCsvCell(value: unknown): string {
  if (value === null || value === undefined) return ''
  if (typeof value === 'string') return value
  if (typeof value === 'number' || typeof value === 'boolean') return String(value)
  return JSON.stringify(value)
}

function wantsCsv(c: Context, rawTableParam: string): { tableName: string; asCsv: boolean } {
  if (rawTableParam.endsWith('.csv')) {
    return { tableName: rawTableParam.slice(0, -4), asCsv: true }
  }
  const accept = (c.req.header('accept') ?? '').toLowerCase()
  const asCsv = accept.includes('text/csv') && !accept.includes('application/json')
  return { tableName: rawTableParam, asCsv }
}

function handleOttoQueryError(c: Context, error: unknown): Response {
  if (error instanceof OttoQueryError) {
    return c.json({ error: { code: error.code, message: error.message } }, error.status)
  }
  throw error
}

export function getOttoManifestHandler(c: Context) {
  const manifest = getOttoManifest()
  c.header('Cache-Control', 'private, no-store')
  return c.json({ data: manifest })
}

export function getOttoTableHandler(c: Context) {
  const rawTable = c.req.param('table')?.trim() ?? ''
  const { tableName, asCsv } = wantsCsv(c, rawTable)
  if (!isOttoPublicTable(tableName)) {
    return c.json(
      {
        error: {
          code: 'table_not_found',
          message: `Table inconnue : ${tableName}`
        }
      },
      404
    )
  }

  const searchParams = new URL(c.req.url).searchParams
  const since = searchParams.get('since') ?? undefined
  const after = searchParams.get('after') ?? undefined
  const rawLimit = searchParams.get('limit')

  let limit: number | null
  if (rawLimit === null || rawLimit === '') {
    limit = asCsv ? null : OTTO_DEFAULT_PAGE_LIMIT
  } else {
    const parsed = Number(rawLimit)
    if (!Number.isInteger(parsed) || parsed < 1 || parsed > OTTO_MAX_PAGE_LIMIT) {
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

  const filters: Record<string, string> = {}
  for (const [key, value] of searchParams.entries()) {
    if (RESERVED_QUERY_KEYS.has(key)) continue
    filters[key] = value
  }

  try {
    const page = queryOttoTable({
      table: tableName,
      since,
      after,
      limit,
      filters
    })
    recordTelemetry('donnees.otto_sortant')

    if (asCsv) {
      const csvRows: Row[] = page.rows.map((row) => {
        const out: Row = {}
        for (const col of page.columns) {
          out[col] = toCsvCell(row[col])
        }
        return out
      })
      const csv = toCsv(page.columns, csvRows)
      const headers: Record<string, string> = {
        'Content-Type': 'text/csv; charset=utf-8',
        'Content-Disposition': `inline; filename="${tableName}.csv"`,
        'Cache-Control': 'private, no-store',
        'X-Otto-Synced-At': page.syncedAt
      }
      if (page.nextAfter !== null) headers['X-Otto-Next-After'] = page.nextAfter
      return new Response(csv, { status: 200, headers })
    }

    c.header('Cache-Control', 'private, no-store')
    return c.json({
      data: page.rows,
      meta: {
        table: page.table,
        primaryKey: page.primaryKey,
        columns: page.columns,
        syncedAt: page.syncedAt,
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
  if (!isOttoPublicTable(tableName)) {
    return c.json(
      {
        error: {
          code: 'table_not_found',
          message: `Table inconnue : ${tableName}`
        }
      },
      404
    )
  }
  if (!id) {
    return c.json({ error: { code: 'invalid_id', message: 'Identifiant requis.' } }, 400)
  }
  try {
    const row = getOttoRowById(tableName, id)
    if (!row) {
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
    return c.json({ error: { code: 'not_found', message: 'Document validé introuvable.' } }, 404)
  }
  recordTelemetry('donnees.otto_sortant')
  return streamDocumentResponse(c, doc)
}

export async function patchOttoActivitiesHandler(c: Context) {
  const parsed = await parseJsonBody(c, AckBodySchema)
  if (!parsed.ok) return parsed.response
  const updated = ackOttoActivities(parsed.data.sentActivityIds)
  return c.json({ data: { updated } })
}
