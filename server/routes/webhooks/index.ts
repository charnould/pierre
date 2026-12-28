import { Hono } from 'hono'
import { bodyLimit } from 'hono/body-limit'

import { receiveEmailWebhook } from './email'
import { receiveRcsWebhook } from './rcs'

const RCS_WEBHOOK_MAX_BYTES = 256_000
const EMAIL_WEBHOOK_MAX_BYTES = 32_000_000

const rcsBodyLimit = bodyLimit({
  maxSize: RCS_WEBHOOK_MAX_BYTES,
  onError: (c) =>
    c.json(
      {
        error: {
          code: 'payload_too_large',
          message: 'Webhook trop volumineux'
        }
      },
      413
    )
})

const emailBodyLimit = bodyLimit({
  maxSize: EMAIL_WEBHOOK_MAX_BYTES,
  onError: (c) => c.body(null, 406)
})

export const webhooks = new Hono()

webhooks.post('/rcs', rcsBodyLimit, receiveRcsWebhook)
webhooks.post('/email', emailBodyLimit, receiveEmailWebhook)
