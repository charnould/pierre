import type { Context } from 'hono'
import { z } from 'zod/v4'

import { clientAddress } from '../utils/client-address'
import { openDatastore } from '../utils/datastore-db'
import { checkTelemetryRateLimit } from '../utils/public-rate-limit'
import { persist_telemetry } from '../utils/send-telemetry'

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
  try {
    const body = await c.req.json()
    const payload = TelemetryPayload.safeParse(body)

    if (!payload.success) {
      return c.json({ error: { code: 'invalid_body', message: 'Invalid telemetry body' } }, 400)
    }

    using sql = openDatastore()
    persist_telemetry(sql, payload.data.host, payload.data.event)

    return c.body(null, 204)
  } catch {
    return c.json({ error: { code: 'internal_error', message: 'Internal Server Error' } }, 500)
  }
}
