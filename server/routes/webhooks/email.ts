import type { Context } from 'hono'

import { ingest } from '../../utils/channels/index'
import { ChannelError } from '../../utils/channels/types'

const MAX_BYTES = 32_000_000

export async function receiveEmailWebhook(c: Context) {
  const declared = Number(c.req.header('content-length') ?? '0')
  if (Number.isFinite(declared) && declared > MAX_BYTES) return c.body(null, 406)
  const raw = new Uint8Array(await c.req.arrayBuffer())
  if (raw.byteLength > MAX_BYTES) return c.body(null, 406)
  try {
    await ingest('email', raw, c.req.raw.headers)
  } catch (error) {
    if (error instanceof ChannelError) {
      const code = error.code === 'invalid_webhook' ? 'invalid_body' : error.code
      const status =
        error.status === 401 ? 401 : error.status === 400 ? 400 : error.status === 503 ? 503 : 500
      return c.json({ error: { code, message: error.message } }, status)
    }
    throw error
  }
  return c.body(null, 200)
}
