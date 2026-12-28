import type { Context } from 'hono'

import { ingest } from '../../utils/channels/index'
import { ChannelError } from '../../utils/channels/types'
import { CommunicationsError } from '../../utils/communications/storage'

const MAX_BYTES = 256_000

export async function receiveRcsWebhook(c: Context) {
  const declaredLength = Number(c.req.header('content-length') ?? '0')
  if (Number.isFinite(declaredLength) && declaredLength > MAX_BYTES) {
    return c.json(
      {
        error: {
          code: 'payload_too_large',
          message: 'Webhook trop volumineux'
        }
      },
      413
    )
  }
  const raw = new Uint8Array(await c.req.arrayBuffer())
  if (raw.byteLength > MAX_BYTES) {
    return c.json(
      {
        error: {
          code: 'payload_too_large',
          message: 'Webhook trop volumineux'
        }
      },
      413
    )
  }
  try {
    await ingest('mobile', raw, c.req.raw.headers)
  } catch (error) {
    if (error instanceof ChannelError) {
      if (error.code === 'unauthorized') {
        return c.json({ error: { code: 'unauthorized', message: error.message } }, 401)
      }
      if (error.code === 'invalid_webhook') {
        const code = error.message === 'JSON requis' ? 'invalid_body' : 'invalid_webhook'
        return c.json({ error: { code, message: error.message } }, 400)
      }
      return c.json(
        { error: { code: 'processing_failed', message: 'Webhook processing failed' } },
        500
      )
    }
    if (error instanceof CommunicationsError) {
      const status = error.code === 'not_found' ? 404 : error.code === 'forbidden' ? 403 : 400
      return c.json({ error: { code: error.code, message: error.message } }, status)
    }
    console.error('[post.webhook.rcs]', error)
    return c.json(
      {
        error: {
          code: 'processing_failed',
          message: 'Webhook processing failed'
        }
      },
      500
    )
  }
  return c.body(null, 200)
}
