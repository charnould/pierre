import type { Context } from 'hono'

import { TelemetryBatchSchema } from '../../shared/telemetry'
import { clientAddress } from '../utils/client-address'
import { openDatastore } from '../utils/datastore-db'
import { parseJsonBody } from '../utils/http-body'
import { checkTelemetryRateLimit } from '../utils/public-rate-limit'
import {
  isTelemetryCollector,
  isTelemetryHostAllowed,
  normalizeHost,
  persistTelemetryEvents
} from '../utils/telemetry'

/**
 * POST /telemetry
 *
 * Public endpoint that receives usage event batches from Pierre instances
 * when this server runs in telemetry collector mode.
 * Stores `(created_at, host, event)` rows in the local `telemetry` table.
 */
export const postTelemetry = async (c: Context) => {
  if (!isTelemetryCollector()) {
    return c.json({ error: { code: 'not_found', message: 'Not found' } }, 404)
  }

  const limit = checkTelemetryRateLimit(clientAddress(c.req.raw))
  if (!limit.ok) {
    c.header('retry-after', String(limit.retryAfter))
    return c.json({ error: { code: 'rate_limited', message: 'Too many requests' } }, 429)
  }

  const parsed = await parseJsonBody(c, TelemetryBatchSchema, 'Invalid telemetry body')
  if (!parsed.ok) return parsed.response

  const host = normalizeHost(parsed.data.host)
  if (!isTelemetryHostAllowed(host)) {
    return c.json({ error: { code: 'invalid_host', message: 'Invalid telemetry host' } }, 400)
  }

  try {
    using db = openDatastore()
    db.run('BEGIN IMMEDIATE')
    try {
      persistTelemetryEvents(db, host, parsed.data.events)
      db.run('COMMIT')
    } catch (error) {
      if (db.inTransaction) db.run('ROLLBACK')
      throw error
    }
    return c.body(null, 204)
  } catch {
    return c.json({ error: { code: 'internal_error', message: 'Internal Server Error' } }, 500)
  }
}
