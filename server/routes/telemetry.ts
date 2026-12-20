import type { Context } from 'hono'
import { z } from 'zod'

import { clientAddress } from '../utils/client-address'
import { openDatastore } from '../utils/datastore-db'
import { readJsonBody } from '../utils/http-body'
import { checkTelemetryRateLimit } from '../utils/public-rate-limit'
import { persistTelemetry } from '../utils/send-telemetry'

const TelemetryPayload = z.object({
  host: z.string().trim().min(1).max(255),
  event: z.string().trim().min(1).max(128)
})

/**
 * POST /telemetry
 *
 * Public endpoint that receives usage pings from Pierre instances.
 * Stores host, event, and recorded_at in the local telemetry table.
 */
export const postTelemetry = async (c: Context) => {
  const limit = checkTelemetryRateLimit(clientAddress(c.req.raw))
  if (!limit.ok) {
    c.header('retry-after', String(limit.retryAfter))
    return c.json({ error: { code: 'rate_limited', message: 'Too many requests' } }, 429)
  }
  const raw = await readJsonBody(c, 'Invalid telemetry body')
  if (!raw.ok) return raw.response
  const payload = TelemetryPayload.safeParse(raw.data)
  if (!payload.success) {
    return c.json({ error: { code: 'invalid_body', message: 'Invalid telemetry body' } }, 400)
  }

  try {
    using sql = openDatastore()
    persistTelemetry(sql, payload.data.host, payload.data.event)

    return c.body(null, 204)
  } catch {
    return c.json({ error: { code: 'internal_error', message: 'Internal Server Error' } }, 500)
  }
}
