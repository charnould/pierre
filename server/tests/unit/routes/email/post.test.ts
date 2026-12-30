import { Database } from 'bun:sqlite'
import { describe, expect, it, spyOn } from 'bun:test'

import { Hono } from 'hono'

import { sendTestEmail as postEmailTest } from '../../../../routes/admin/email-test'
import { postEmail } from '../../../../routes/communications/email'
import { receiveEmailWebhook as emailWebhook } from '../../../../routes/webhooks/email'
import type { User } from '../../../../utils/_schema'
import { listActivities } from '../../../../utils/activities/query'
import { authorizeAdministrator } from '../../../../utils/authorize-role'
import { CM_EMAIL_URL } from '../../../../utils/channels/cm'
import { MAILPACE_SEND_URL } from '../../../../utils/channels/mailpace'
import { claimOutboundDispatch, createOutbound } from '../../../../utils/communications/storage'
import { emptyProviders, writeProviders } from '../../../../utils/providers'
import { writeSetup } from '../../../../utils/setup-store'
import { withTestDatastore } from '../../../helpers/with-test-datastore'
import { repaymentSchedule } from '../../../seed-setup'

const SECRET = 'email-webhook-secret'
const encoder = new TextEncoder()

function emailProviders(domain = 'dribble.football') {
  return writeProviders({
    ...emptyProviders(),
    email: {
      provider: 'cm',
      domain,
      token: '00000000-0000-0000-0000-000000000001',
      account: '00000000-0000-0000-0000-000000000002',
      secret: SECRET
    }
  })
}

let messageSeq = 0
function sentMessage() {
  messageSeq += 1
  return Response.json({
    status: 202,
    message: 'Accepted',
    success: true,
    messageId: `00000000-0000-4000-8000-${String(messageSeq).padStart(12, '0')}`
  })
}

const app = new Hono<{ Variables: { user: User } }>()
app.use('*', async (c, next) => {
  c.set('user', {
    email: 'alice@example.org',
    isAdministrator: false,
    moduleIds: ['repayment'],
    profileId: null
  })
  await next()
})
app.post('/communications/email', postEmail)
app.post('/webhooks/email', emailWebhook)

const administrator = new Hono<{ Variables: { user: User } }>()
administrator.use('*', async (c, next) => {
  c.set('user', {
    email: 'alice@example.org',
    isAdministrator: true,
    moduleIds: ['repayment'],
    profileId: null
  })
  await next()
})
administrator.post('/admin/providers/email/test', authorizeAdministrator, postEmailTest)

const member = new Hono<{ Variables: { user: User } }>()
member.use('*', async (c, next) => {
  c.set('user', {
    email: 'alice@example.org',
    isAdministrator: false,
    moduleIds: ['repayment'],
    profileId: null
  })
  await next()
})
member.post('/admin/providers/email/test', authorizeAdministrator, postEmailTest)

async function sign(id: string, timestamp: string, body: string): Promise<string> {
  const key = await crypto.subtle.importKey(
    'raw',
    encoder.encode(SECRET),
    { name: 'HMAC', hash: 'SHA-512' },
    false,
    ['sign']
  )
  const prefix = encoder.encode(`${id}.${timestamp}.`)
  const bytes = encoder.encode(body)
  const data = new Uint8Array(prefix.length + bytes.length)
  data.set(prefix)
  data.set(bytes, prefix.length)
  return new Uint8Array(await crypto.subtle.sign('HMAC', key, data)).toBase64()
}

async function postWebhook(payload: unknown, id: string) {
  const body = JSON.stringify(payload)
  const timestamp = String(Date.now())
  return app.request('/webhooks/email', {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      'svix-id': id,
      'svix-timestamp': timestamp,
      'svix-signature': await sign(id, timestamp, body)
    },
    body
  })
}

function event(
  type: string,
  eventId: string,
  reference: string,
  extra: Record<string, unknown> = {},
  messageId?: string
) {
  return {
    type,
    createdAt: new Date().toISOString(),
    ...(messageId ? { messageId } : {}),
    data: { id: eventId, customerReference: reference, ...extra }
  }
}

const paths = withTestDatastore('email_post', {
  scope: 'each',
  afterInit: async () => {
    function text(value: unknown) {
      return new TextEncoder().encode(JSON.stringify(value))
    }
    await writeSetup('global', text({ name: 'PIERRE', timezone: 'Europe/Paris' }))
    await writeSetup('email/html', new TextEncoder().encode('{{ logo_inline_cid }} {{ message }}'))
    await writeSetup('email/logo.png', new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0, 0, 0, 0]))
    await emailProviders()
    await writeSetup(
      'repayment',
      text({
        phases: ['Non traités', 'Amiable', 'Partis'],
        actions: { dossier: ['Analyser'], lot: ['Relancer'] },
        tags: ['décès'],
        senderEmail: 'loyer@dribble.football',
        schedule: repaymentSchedule
      })
    )
  }
})

describe('email transactionnel', () => {
  it('refuse l’envoi sans email_from', async () => {
    await writeSetup(
      'repayment',
      new TextEncoder().encode(
        JSON.stringify({
          phases: ['Non traités', 'Amiable', 'Partis'],
          actions: { dossier: ['Analyser'], lot: ['Relancer'] },
          tags: ['décès'],
          schedule: repaymentSchedule
        })
      )
    )
    const response = await app.request('/communications/email', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Idempotency-Key': Bun.randomUUIDv7()
      },
      body: JSON.stringify({
        module: 'impayes',
        targetRef: 'LOC-1',
        recipient: 'ada@example.org',
        content: { subject: 'Loyer', body: 'Bonjour' }
      })
    })
    expect(response.status).toBe(503)
  })

  it('envoie le gabarit et met à jour le statut sur la même activité', async () => {
    const fetchSpy = spyOn(globalThis, 'fetch').mockImplementation((async () =>
      sentMessage()) as unknown as typeof fetch)
    try {
      const response = await app.request('/communications/email', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Idempotency-Key': Bun.randomUUIDv7()
        },
        body: JSON.stringify({
          module: 'impayes',
          targetRef: 'LOC-1',
          recipient: 'ada@example.org',
          content: { subject: 'Loyer', body: 'Bonjour\nAda' }
        })
      })
      expect(response.status).toBe(201)
      const sent = (await response.json()) as {
        data: { id: number; threadId: number | null }
      }
      const call = fetchSpy.mock.calls.find(
        (entry) =>
          (typeof entry[0] === 'string'
            ? entry[0]
            : entry[0] instanceof URL
              ? entry[0].href
              : entry[0].url) === CM_EMAIL_URL
      )
      const [url, init] = call as [string, RequestInit]
      expect(url).toBe(CM_EMAIL_URL)
      expect((init.headers as Record<string, string>)['x-cm-producttoken']).toBe(
        '00000000-0000-0000-0000-000000000001'
      )
      const payload = JSON.parse(typeof init.body === 'string' ? init.body : '') as {
        from: { email: string; name: string }
        replyTo?: unknown
        html: string
        customerReference: string
        references?: string
        attachments: Array<{ contentId: string; content: string }>
      }
      expect(payload.from).toEqual({
        email: 'loyer@dribble.football',
        name: 'PIERRE'
      })
      expect(payload.replyTo).toBeUndefined()
      expect(payload.customerReference).toBe(String(sent.data.id))
      expect(payload.references).toBeUndefined()
      expect(payload.html).toContain('cid:logo.png')
      expect(payload.html).toContain('Bonjour<br>Ada')
      expect(payload.attachments[0]?.contentId).toBe('logo.png')
      expect(payload.attachments[0]?.content).toBe(
        new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0, 0, 0, 0]).toBase64()
      )

      const messageId = listActivities('alice@example.org', {
        module: 'impayes',
        targetRef: 'LOC-1',
        limit: 10
      }).find((row) => row.externalId)?.externalId
      expect(messageId).toMatch(/^[0-9a-f-]{36}$/)
      const delivered = event(
        'delivered',
        'evt-delivered',
        String(sent.data.id),
        {},
        messageId ?? undefined
      )
      expect((await postWebhook(delivered, 'svix-delivered')).status).toBe(200)
      expect((await postWebhook(delivered, 'svix-delivered-again')).status).toBe(200)
      const afterDelivered = listActivities('alice@example.org', {
        module: 'impayes',
        targetRef: 'LOC-1',
        limit: 10
      }).find((row) => row.id === sent.data.id)
      expect(afterDelivered?.type).toBe('message_sortant')
      expect(afterDelivered?.status).toBe('distribue')
      expect(afterDelivered?.externalId).toBe(messageId)
      expect(
        (
          await postWebhook(
            event('opened', 'evt-opened', String(sent.data.id), {}, messageId ?? undefined),
            'svix-opened'
          )
        ).status
      ).toBe(200)
      const afterOpened = listActivities('alice@example.org', {
        module: 'impayes',
        targetRef: 'LOC-1',
        limit: 10
      }).find((row) => row.id === sent.data.id)
      expect(afterOpened?.type).toBe('message_sortant')
      expect(afterOpened?.status).toBe('lu')
      expect(
        (
          await app.request('/webhooks/email', {
            method: 'POST',
            headers: { 'content-type': 'application/json' },
            body: '{}'
          })
        ).status
      ).toBe(401)
    } finally {
      fetchSpy.mockRestore()
    }
  })

  it('retourne une erreur rejouable quand le dispatch est déjà réservé', async () => {
    const idempotencyKey = Bun.randomUUIDv7()
    const { activity } = createOutbound({
      actor: 'alice@example.org',
      module: 'impayes',
      targetRef: 'LOC-PENDING',
      channel: 'email',
      recipient: 'ada@example.org',
      subject: 'Loyer',
      body: 'Bonjour',
      idempotencyKey
    })
    expect(claimOutboundDispatch(activity.id)).toBe('claimed')
    const fetchSpy = spyOn(globalThis, 'fetch')
    try {
      const response = await app.request('/communications/email', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Idempotency-Key': idempotencyKey
        },
        body: JSON.stringify({
          module: 'impayes',
          targetRef: 'LOC-PENDING',
          recipient: 'ada@example.org',
          content: { subject: 'Loyer', body: 'Bonjour' }
        })
      })
      expect(response.status).toBe(503)
      expect(response.headers.get('retry-after')).toBe('30')
      expect(await response.json()).toMatchObject({
        error: { code: 'dispatch_pending' },
        data: { id: activity.id }
      })
      expect(fetchSpy).not.toHaveBeenCalled()
    } finally {
      fetchSpy.mockRestore()
    }
  })

  it('ignore un soft bounce et enregistre l’échec après délivrance', async () => {
    const fetchSpy = spyOn(globalThis, 'fetch').mockImplementation((async () =>
      sentMessage()) as unknown as typeof fetch)
    try {
      const response = await app.request('/communications/email', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Idempotency-Key': Bun.randomUUIDv7()
        },
        body: JSON.stringify({
          module: 'impayes',
          targetRef: 'LOC-2',
          recipient: 'ada@example.org',
          content: { subject: 'Loyer', body: 'Bonjour' }
        })
      })
      const sent = (await response.json()) as { data: { id: number } }
      const reference = String(sent.data.id)
      const messageId = listActivities('alice@example.org', {
        module: 'impayes',
        targetRef: 'LOC-2',
        limit: 10
      }).find((row) => row.externalId)?.externalId
      expect(
        (
          await postWebhook(
            event(
              'bounced',
              'evt-soft',
              reference,
              { bounce: { type: 'Soft Bounce', message: 'plus tard' } },
              messageId ?? undefined
            ),
            'svix-soft'
          )
        ).status
      ).toBe(200)
      expect(
        (
          await postWebhook(
            event('delivered', 'evt-delivered-2', reference, {}, messageId ?? undefined),
            'svix-delivered-2'
          )
        ).status
      ).toBe(200)
      expect(
        (
          await postWebhook(
            event(
              'bounced',
              'evt-hard',
              reference,
              { bounce: { type: 'Hard Bounce', message: 'boîte pleine' } },
              messageId ?? undefined
            ),
            'svix-hard'
          )
        ).status
      ).toBe(200)
      const rows = listActivities('alice@example.org', {
        module: 'impayes',
        targetRef: 'LOC-2',
        limit: 10
      })
      const item = rows.find((row) => row.id === sent.data.id)
      expect(item?.type).toBe('message_sortant')
      expect(item?.status).toBe('echoue')
      if (item?.type === 'message_sortant') {
        expect(item.details.motif_echec).toBe('boîte pleine')
      }
    } finally {
      fetchSpy.mockRestore()
    }
  })

  it('range la réponse dans le fil de l’activité citée', async () => {
    const fetchSpy = spyOn(globalThis, 'fetch').mockImplementation((async () =>
      sentMessage()) as unknown as typeof fetch)
    try {
      const response = await app.request('/communications/email', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Idempotency-Key': Bun.randomUUIDv7()
        },
        body: JSON.stringify({
          module: 'impayes',
          targetRef: 'LOC-3',
          recipient: 'ada@example.org',
          content: { subject: 'Loyer', body: 'Bonjour' }
        })
      })
      const sent = (await response.json()) as { data: { id: number } }
      const messageId = listActivities('alice@example.org', {
        module: 'impayes',
        targetRef: 'LOC-3',
        limit: 10
      }).find((row) => row.externalId)?.externalId
      expect(messageId).toBeDefined()
      const cited = `<20261015184000.${messageId}@dribble.football>`
      const inbound = {
        type: 'Inbound',
        from: 'ada@example.org',
        originalRecipient: 'loyer@dribble.football',
        subject: 'Re: Loyer',
        messageId: '<reply-1@example.org>',
        textBody: 'Bien reçu',
        inReplyTo: cited,
        references: []
      }
      expect((await postWebhook(inbound, 'svix-reply-1')).status).toBe(200)
      expect((await postWebhook(inbound, 'svix-reply-1')).status).toBe(200)
      const received = listActivities('alice@example.org', {
        module: 'impayes',
        targetRef: 'LOC-3',
        limit: 10
      }).filter((row) => row.type === 'message_entrant')
      expect(received).toHaveLength(1)
      expect(received[0]?.threadId).toBe(sent.data.id)
      expect(received[0]).toMatchObject({
        subject: 'Re: Loyer',
        content: 'Bien reçu',
        author: 'locataire'
      })
      expect(received[0]?.externalId).toBe('reply-1@example.org')
      expect(
        (
          await postWebhook(
            {
              ...inbound,
              textBody: 'Via references',
              messageId: '<reply-2@example.org>',
              inReplyTo: '<reply-1@example.org>',
              references: []
            },
            'svix-reply-2'
          )
        ).status
      ).toBe(200)
      expect(
        (
          await postWebhook(
            {
              ...inbound,
              textBody: 'Via en-tête',
              inReplyTo: '',
              references: [],
              headers: [{ Name: 'References', Value: cited }]
            },
            'svix-reply-3'
          )
        ).status
      ).toBe(200)
      const both = listActivities('alice@example.org', {
        module: 'impayes',
        targetRef: 'LOC-3',
        limit: 10
      }).filter((row) => row.type === 'message_entrant')
      expect(both).toHaveLength(3)
    } finally {
      fetchSpy.mockRestore()
    }
  })

  it('laisse à qualifier une réponse qui ne cite pas l’activité', async () => {
    const fetchSpy = spyOn(globalThis, 'fetch').mockImplementation((async () =>
      sentMessage()) as unknown as typeof fetch)
    try {
      const response = await app.request('/communications/email', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Idempotency-Key': Bun.randomUUIDv7()
        },
        body: JSON.stringify({
          module: 'impayes',
          targetRef: 'LOC-4',
          recipient: 'ada@example.org',
          content: { subject: 'Loyer', body: 'Bonjour' }
        })
      })
      expect(response.status).toBe(201)
      expect(
        (
          await postWebhook(
            {
              type: 'Inbound',
              from: 'ada@example.org',
              originalRecipient: 'loyer@dribble.football',
              subject: 'Autre sujet',
              textBody: 'Sans citation'
            },
            'svix-unlinked'
          )
        ).status
      ).toBe(200)
      const onThread = listActivities('alice@example.org', {
        module: 'impayes',
        targetRef: 'LOC-4',
        limit: 10
      }).filter((row) => row.type === 'message_entrant')
      expect(onThread).toHaveLength(0)
      const received = listActivities('alice@example.org', {
        modules: ['a_qualifier'],
        type: 'message_entrant',
        limit: 10
      })
      expect(received).toHaveLength(1)
      expect(received[0]?.content).toBe('Sans citation')
    } finally {
      fetchSpy.mockRestore()
    }
  })

  it('refuse l’envoi sans gabarit complet', async () => {
    const db = new Database(paths.database)
    db.run("DELETE FROM settings WHERE key = 'email/html'")
    db.close()
    const fetchSpy = spyOn(globalThis, 'fetch')
    try {
      const response = await app.request('/communications/email', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Idempotency-Key': Bun.randomUUIDv7()
        },
        body: JSON.stringify({
          module: 'impayes',
          targetRef: 'LOC-5',
          recipient: 'ada@example.org',
          content: { subject: 'Loyer', body: 'Bonjour' }
        })
      })
      expect(response.status).toBe(503)
      expect(await response.json()).toMatchObject({
        error: { code: 'not_configured', message: 'Gabarit email incomplet' }
      })
      expect(
        fetchSpy.mock.calls.some((call) => {
          const target = call[0]
          const u =
            typeof target === 'string' ? target : target instanceof URL ? target.href : target.url
          return u.includes('api.cm.com')
        })
      ).toBe(false)
    } finally {
      fetchSpy.mockRestore()
    }
  })

  it('envoie l’email de test à l’administrateur sans créer d’activité', async () => {
    expect((await member.request('/admin/providers/email/test', { method: 'POST' })).status).toBe(
      403
    )
    const fetchSpy = spyOn(globalThis, 'fetch').mockImplementation((async () =>
      sentMessage()) as unknown as typeof fetch)
    try {
      const response = await administrator.request('/admin/providers/email/test', {
        method: 'POST'
      })
      expect(response.status).toBe(200)
      const call = fetchSpy.mock.calls.find(
        (entry) =>
          (typeof entry[0] === 'string'
            ? entry[0]
            : entry[0] instanceof URL
              ? entry[0].href
              : entry[0].url) === CM_EMAIL_URL
      )
      const body = (call as [string, RequestInit])[1].body
      const payload = JSON.parse(typeof body === 'string' ? body : '') as {
        to: Array<{ email: string }>
        from: { email: string; name: string }
        subject: string
        text: string
        customerReference?: string
        html: string
      }
      expect(payload.to).toEqual([{ email: 'alice@example.org' }])
      expect(payload.from).toEqual({
        email: 'loyer@dribble.football',
        name: 'PIERRE'
      })
      expect(payload.subject).toBe('Email de test')
      expect(payload.text).toBe('Ceci est un email de test.')
      expect(payload.customerReference).toBeUndefined()
      expect(payload.html).toContain('cid:logo.png')
      expect(payload.html).toContain('Ceci est un email de test.')
      expect(listActivities('alice@example.org', { limit: 10 })).toHaveLength(0)
    } finally {
      fetchSpy.mockRestore()
    }
  })

  it('ignore un entrant hors domaine', async () => {
    expect(
      (
        await postWebhook(
          {
            type: 'Inbound',
            from: 'ada@example.org',
            originalRecipient: 'ada@example.org',
            textBody: 'Ailleurs'
          },
          'svix-foreign'
        )
      ).status
    ).toBe(200)
    expect(
      listActivities('alice@example.org', {
        modules: ['a_qualifier'],
        type: 'message_entrant',
        limit: 10
      })
    ).toHaveLength(0)
  })

  it('demande un rejeu si le domaine entrant manque', async () => {
    await emailProviders('')
    const response = await postWebhook(
      {
        type: 'Inbound',
        from: 'ada@example.org',
        originalRecipient: 'loyer@dribble.football',
        textBody: 'À rejouer'
      },
      'svix-no-domain'
    )
    expect(response.status).toBe(503)
    expect(await response.json()).toMatchObject({
      error: { code: 'not_configured' }
    })
  })

  it('rejoue un succès CM ambigu sans terminaliser la communication', async () => {
    let attempts = 0
    const fetchSpy = spyOn(globalThis, 'fetch').mockImplementation((async (url: unknown) => {
      if (String(url) !== CM_EMAIL_URL) return new Response(null, { status: 204 })
      attempts += 1
      return attempts === 1 ? new Response('Accepted', { status: 202 }) : sentMessage()
    }) as typeof fetch)
    try {
      const idempotencyKey = Bun.randomUUIDv7()
      function request() {
        return app.request('/communications/email', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'Idempotency-Key': idempotencyKey
          },
          body: JSON.stringify({
            module: 'impayes',
            targetRef: 'LOC-NO-ID',
            recipient: 'ada@example.org',
            content: { subject: 'Loyer', body: 'Bonjour' }
          })
        })
      }
      const response = await request()
      expect(response.status).toBe(503)
      expect(response.headers.get('retry-after')).toBe('30')
      expect(await response.json()).toMatchObject({
        error: {
          code: 'provider_invalid_response',
          message: 'Réponse prestataire invalide'
        },
        data: { type: 'message_sortant', status: 'soumis' }
      })
      let rows = listActivities('alice@example.org', {
        module: 'impayes',
        targetRef: 'LOC-NO-ID',
        limit: 10
      })
      expect(rows).toHaveLength(1)
      expect(rows[0]?.status).toBe('soumis')

      expect((await request()).status).toBe(200)
      rows = listActivities('alice@example.org', {
        module: 'impayes',
        targetRef: 'LOC-NO-ID',
        limit: 10
      })
      expect(
        rows.some(
          (row) => row.type === 'message_sortant' && row.status === 'envoye' && row.externalId
        )
      ).toBe(true)
      expect(attempts).toBe(2)
    } finally {
      fetchSpy.mockRestore()
    }
  })

  it('terminalise uniquement un rejet CM explicite', async () => {
    let attempts = 0
    const fetchSpy = spyOn(globalThis, 'fetch').mockImplementation((async (url: unknown) => {
      if (String(url) !== CM_EMAIL_URL) return new Response(null, { status: 204 })
      attempts += 1
      return new Response('Recipient rejected', { status: 422 })
    }) as typeof fetch)
    try {
      const idempotencyKey = Bun.randomUUIDv7()
      const response = await app.request('/communications/email', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Idempotency-Key': idempotencyKey
        },
        body: JSON.stringify({
          module: 'impayes',
          targetRef: 'LOC-REJECTED',
          recipient: 'ada@example.org',
          content: { subject: 'Loyer', body: 'Bonjour' }
        })
      })
      expect(response.status).toBe(502)
      expect(await response.json()).toMatchObject({
        error: { code: 'provider_rejected', message: 'Recipient rejected' },
        data: { type: 'message_sortant', status: 'echoue' }
      })
      const rows = listActivities('alice@example.org', {
        module: 'impayes',
        targetRef: 'LOC-REJECTED',
        limit: 10
      })
      expect(rows).toHaveLength(1)
      expect(rows[0]?.status).toBe('echoue')
      expect(attempts).toBe(1)
    } finally {
      fetchSpy.mockRestore()
    }
  })

  it('envoie via MailPace, signe en Ed25519, rattache l’inbound sur inbound.<domaine> et traite delivered/bounced/spam', async () => {
    const pair = await crypto.subtle.generateKey('Ed25519', true, ['sign', 'verify'])
    const rawPub = new Uint8Array(await crypto.subtle.exportKey('raw', pair.publicKey))
    await writeProviders({
      ...emptyProviders(),
      email: {
        provider: 'mailpace',
        domain: 'dribble.football',
        token: 'mp-live-token',
        webhookKey: rawPub.toBase64()
      }
    })

    async function postMailpaceWebhook(payload: unknown) {
      const raw = encoder.encode(JSON.stringify(payload))
      const sig = new Uint8Array(await crypto.subtle.sign('Ed25519', pair.privateKey, raw))
      return app.request('/webhooks/email', {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          'X-MailPace-Signature': sig.toBase64()
        },
        body: raw
      })
    }

    let mpId = 100
    const fetchSpy = spyOn(globalThis, 'fetch').mockImplementation((async (url: unknown) => {
      if (String(url) !== MAILPACE_SEND_URL) return new Response(null, { status: 204 })
      mpId += 1
      return Response.json({ id: mpId, status: 'queued' })
    }) as typeof fetch)

    try {
      // 1. Test email (no reference -> no tags, no replyto)
      const testRes = await administrator.request('/admin/providers/email/test', { method: 'POST' })
      expect(testRes.status).toBe(200)
      const testCall = fetchSpy.mock.calls.find((entry) => {
        const target = entry[0]
        const href =
          typeof target === 'string' ? target : target instanceof URL ? target.href : target.url
        return href === MAILPACE_SEND_URL
      })
      const rawTestBody = testCall?.[1]?.body
      const testBody = JSON.parse(typeof rawTestBody === 'string' ? rawTestBody : '{}') as {
        tags?: string[]
        replyto?: string
        attachments: Array<{ cid: string }>
      }
      expect(testBody.tags).toBeUndefined()
      expect(testBody.replyto).toBeUndefined()
      expect(testBody.attachments[0]?.cid).toBe('<logo.png>')

      // 2. Outbound dossier email
      const sendRes = await app.request('/communications/email', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Idempotency-Key': Bun.randomUUIDv7()
        },
        body: JSON.stringify({
          module: 'impayes',
          targetRef: 'LOC-MP',
          recipient: 'ada@example.org',
          content: { subject: 'Relance', body: 'Bonjour MailPace' }
        })
      })
      expect(sendRes.status).toBe(201)
      const sent = (await sendRes.json()) as { data: { id: number } }
      const sendCall = fetchSpy.mock.calls.at(-1)
      const sendInit = sendCall?.[1] as RequestInit
      expect((sendInit.headers as Record<string, string>)['MailPace-Server-Token']).toBe(
        'mp-live-token'
      )
      const sentBody = JSON.parse(typeof sendInit.body === 'string' ? sendInit.body : '{}') as {
        from: string
        to: string
        tags: string[]
        replyto: string
        htmlbody: string
        textbody: string
      }
      expect(sentBody.from).toBe('PIERRE <loyer@dribble.football>')
      expect(sentBody.to).toBe('ada@example.org')
      expect(sentBody.tags).toEqual([String(sent.data.id)])
      expect(sentBody.replyto).toBe(`${sent.data.id}@inbound.dribble.football`)
      expect(sentBody.htmlbody).toContain('cid:logo.png')

      // 3. Delivery webhook: delivered
      expect(
        (
          await postMailpaceWebhook({
            event: 'email.delivered',
            payload: {
              id: mpId,
              tags: [String(sent.data.id)],
              message_id: '<mp-msg-1@mailer.mailpace.com>',
              updated_at: new Date().toISOString()
            }
          })
        ).status
      ).toBe(200)

      let items = listActivities('alice@example.org', {
        module: 'impayes',
        targetRef: 'LOC-MP',
        limit: 10
      })
      expect(items.find((row) => row.id === sent.data.id)?.status).toBe('distribue')

      // 4. Inbound reply on inbound.<domain>
      expect(
        (
          await postMailpaceWebhook({
            from: 'Ada <ada@example.org>',
            to: `${sent.data.id}@inbound.dribble.football`,
            subject: 'Re: Relance',
            text: 'Je paie demain.',
            messageId: '<reply-1@example.org>',
            headers: ['Date: Mon, 28 Dec 2026 12:00:00 +0000']
          })
        ).status
      ).toBe(200)

      items = listActivities('alice@example.org', {
        module: 'impayes',
        targetRef: 'LOC-MP',
        limit: 10
      })
      const inbound = items.find((row) => row.type === 'message_entrant')
      expect(inbound).toMatchObject({
        channel: 'email',
        content: 'Je paie demain.',
        threadId: sent.data.id
      })

      // 5. Bounce on a second outbound email
      const sendRes2 = await app.request('/communications/email', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Idempotency-Key': Bun.randomUUIDv7()
        },
        body: JSON.stringify({
          module: 'impayes',
          targetRef: 'LOC-MP-BOUNCE',
          recipient: 'bad@example.org',
          content: { subject: 'Relance', body: 'Bonjour' }
        })
      })
      const sent2 = (await sendRes2.json()) as { data: { id: number } }
      expect(
        (
          await postMailpaceWebhook({
            event: 'email.bounced',
            payload: {
              id: mpId,
              tags: [String(sent2.data.id)],
              updated_at: new Date().toISOString()
            }
          })
        ).status
      ).toBe(200)
      const bounced = listActivities('alice@example.org', {
        module: 'impayes',
        targetRef: 'LOC-MP-BOUNCE',
        limit: 10
      })
      expect(bounced.find((row) => row.id === sent2.data.id)?.status).toBe('echoue')

      // 6. Spam event on a third outbound email
      const sendRes3 = await app.request('/communications/email', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Idempotency-Key': Bun.randomUUIDv7()
        },
        body: JSON.stringify({
          module: 'impayes',
          targetRef: 'LOC-MP-SPAM',
          recipient: 'spam@example.org',
          content: { subject: 'Relance', body: 'Bonjour' }
        })
      })
      const sent3 = (await sendRes3.json()) as { data: { id: number } }
      expect(
        (
          await postMailpaceWebhook({
            event: 'email.spam',
            payload: {
              id: mpId,
              tags: [String(sent3.data.id)],
              updated_at: new Date().toISOString()
            }
          })
        ).status
      ).toBe(200)
      const spammed = listActivities('alice@example.org', {
        module: 'impayes',
        targetRef: 'LOC-MP-SPAM',
        limit: 10
      })
      expect(spammed.find((row) => row.id === sent3.data.id)?.status).toBe('echoue')
    } finally {
      fetchSpy.mockRestore()
    }
  })
})
