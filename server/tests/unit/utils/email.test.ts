import { describe, expect, it } from 'bun:test'

import { receiveCmEmail } from '../../../utils/channels/cm'
import { receiveMailpace } from '../../../utils/channels/mailpace'
import { ChannelError } from '../../../utils/channels/types'

const SECRET = 'email-webhook-secret'
const encoder = new TextEncoder()

async function signCm(id: string, timestamp: string, body: Uint8Array): Promise<string> {
  const key = await crypto.subtle.importKey(
    'raw',
    encoder.encode(SECRET),
    { name: 'HMAC', hash: 'SHA-512' },
    false,
    ['sign']
  )
  const prefix = encoder.encode(`${id}.${timestamp}.`)
  const data = new Uint8Array(prefix.length + body.length)
  data.set(prefix)
  data.set(body, prefix.length)
  return new Uint8Array(await crypto.subtle.sign('HMAC', key, data)).toBase64()
}

describe('signature email CM.com', () => {
  const config = {
    provider: 'cm' as const,
    domain: 'dribble.football',
    token: '00000000-0000-0000-0000-000000000001',
    account: '00000000-0000-0000-0000-000000000002',
    secret: SECRET
  }

  it('accepte le corps brut et refuse un corps altéré ou horodatage trop ancien', async () => {
    const body = encoder.encode('{"type":"sent"}')
    const timestamp = String(Date.now())
    const signature = await signCm('evt-1', timestamp, body)
    const headers = new Headers({
      'svix-id': 'evt-1',
      'svix-timestamp': timestamp,
      'svix-signature': signature
    })

    await expect(receiveCmEmail(body, headers, config)).resolves.toEqual([])
    await expect(receiveCmEmail(encoder.encode('{}'), headers, config)).rejects.toBeInstanceOf(
      ChannelError
    )
    const stale = new Headers({
      'svix-id': 'evt-1',
      'svix-timestamp': '1000000000000',
      'svix-signature': signature
    })
    await expect(receiveCmEmail(body, stale, config)).rejects.toMatchObject({
      code: 'unauthorized',
      status: 401
    })
  })
})

describe('signature email MailPace (Ed25519)', () => {
  it('vérifie la signature Ed25519 sur le corps brut et refuse une signature invalide', async () => {
    const pair = await crypto.subtle.generateKey('Ed25519', true, ['sign', 'verify'])
    const rawPub = new Uint8Array(await crypto.subtle.exportKey('raw', pair.publicKey))
    const config = {
      provider: 'mailpace' as const,
      domain: 'dribble.football',
      token: 'mp-token',
      webhookKey: rawPub.toBase64()
    }
    const body = encoder.encode(
      JSON.stringify({
        event: 'email.delivered',
        payload: {
          id: 456,
          tags: ['42'],
          message_id: '<msg-456@mailer.mailpace.com>',
          updated_at: '2026-12-28T10:00:00Z'
        }
      })
    )
    const sig = new Uint8Array(await crypto.subtle.sign('Ed25519', pair.privateKey, body))
    const events = await receiveMailpace(
      body,
      new Headers({ 'X-MailPace-Signature': sig.toBase64() }),
      config
    )
    expect(events).toEqual([
      {
        kind: 'receipt',
        reference: '42',
        status: 'distribue',
        occurredAt: '2026-12-28T10:00:00.000Z',
        externalId: 'msg-456@mailer.mailpace.com',
        idempotencyKey: 'event:456:distribue'
      }
    ])
    await expect(
      receiveMailpace(
        encoder.encode('{}'),
        new Headers({ 'X-MailPace-Signature': sig.toBase64() }),
        config
      )
    ).rejects.toMatchObject({ code: 'unauthorized', status: 401 })
  })
})
