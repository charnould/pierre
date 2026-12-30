import { Database } from 'bun:sqlite'
import { describe, expect, it, spyOn } from 'bun:test'

import { Hono } from 'hono'

import { postExternal as externalCommunication } from '../../../routes/communications/external'
import { receiveEmailWebhook as emailWebhook } from '../../../routes/webhooks/email'
import { receiveRcsWebhook as rcsWebhook } from '../../../routes/webhooks/rcs'
import type { User } from '../../../utils/_schema'
import { listActivities } from '../../../utils/activities/query'
import { createOutbound } from '../../../utils/communications/storage'
import { emptyProviders, writeProviders } from '../../../utils/providers'
import { withTestDatastore } from '../../helpers/with-test-datastore'

const SECRET = 'secret-test-key'

const paths = withTestDatastore('communication_controllers', {
  afterInit: async () => {
    await writeProviders({
      ...emptyProviders(),
      mobile: {
        provider: 'cm',
        token: 'token',
        from: 'PIERRE',
        secret: SECRET
      }
    })
  }
})

describe('webhooks de communication', () => {
  it('refuse un webhook email sans signature', async () => {
    const app = new Hono().post('/webhooks/email', emailWebhook)
    const response = await app.request('/webhooks/email', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: '{}'
    })
    expect(response.status).toBe(401)
  })

  it('rejects unknown RCS statuses as validation errors', async () => {
    const app = new Hono().post('/webhooks/rcs', rcsWebhook)
    const response = await app.request('/webhooks/rcs', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'Webhook-Secret': SECRET },
      body: JSON.stringify({
        reference: 'p1',
        status: { code: 999 },
        received: '2030-08-26T20:00:00Z'
      })
    })
    expect(response.status).toBe(400)
    expect(await response.json()).toEqual({
      error: { code: 'invalid_webhook', message: 'Statut webhook inconnu' }
    })
  })

  it('rejoue un SMS de secours transitoirement indisponible sans le dupliquer', async () => {
    let sendAttempts = 0
    const fetchSpy = spyOn(globalThis, 'fetch').mockImplementation((async (
      url: unknown,
      init?: { body?: unknown }
    ) => {
      if (!String(url).includes('gw.messaging.cm.com')) return new Response(null, { status: 204 })
      sendAttempts += 1
      if (sendAttempts === 1) throw new TypeError('network unavailable')
      const reference = JSON.parse(String(init?.body)).messages.msg[0].reference
      return new Response(
        JSON.stringify({
          errorCode: 0,
          messages: {
            msg: [{ reference, status: 'Accepted', messageErrorCode: 0 }]
          }
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      )
    }) as typeof fetch)
    const { activity: rcs } = createOutbound({
      actor: 'alice@example.org',
      module: 'automatisations',
      targetRef: 'RCS-FALLBACK',
      channel: 'rcs',
      recipient: '+33612345678',
      body: 'Relance RCS',
      smsFallback: 'Relance SMS',
      idempotencyKey: Bun.randomUUIDv7()
    })
    const app = new Hono().post('/webhooks/rcs', rcsWebhook)
    function request() {
      return app.request('/webhooks/rcs', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Webhook-Secret': SECRET
        },
        body: JSON.stringify({
          reference: `${rcs.id}`,
          status: { code: 1 },
          received: '2030-08-26T20:00:00Z'
        })
      })
    }

    expect((await request()).status).toBe(500)
    expect((await request()).status).toBe(200)
    expect((await request()).status).toBe(200)
    expect(
      (
        await app.request('/webhooks/rcs', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'Webhook-Secret': SECRET
          },
          body: JSON.stringify({
            reference: `${rcs.id}`,
            status: { code: 2 },
            received: '2030-08-26T20:01:00Z'
          })
        })
      ).status
    ).toBe(200)

    const rows = listActivities('alice@example.org', {
      module: 'automatisations',
      targetRef: 'RCS-FALLBACK',
      limit: 10
    })
    const sms = rows.filter((row) => row.channel === 'sms' && row.type === 'message_sortant')
    expect(sms).toHaveLength(1)
    expect(sms[0]?.type).toBe('message_sortant')
    expect(sms[0]?.content).toBe('Relance SMS')
    expect(sms[0]?.status).toBe('envoye')
    expect(sms[0]?.threadId).toBe(rcs.id)
    const rcsRow = rows.find((row) => row.id === rcs.id)
    expect(rcsRow?.type).toBe('message_sortant')
    expect(rcsRow?.status).toBe('echoue')
    const calls = fetchSpy.mock.calls.filter((call) => {
      const target = call[0]
      const url =
        typeof target === 'string' ? target : target instanceof URL ? target.href : target.url
      return url.includes('gw.messaging.cm.com')
    })
    expect(calls).toHaveLength(2)
    const body = (calls[1] as [string, RequestInit])[1].body
    const message = JSON.parse(typeof body === 'string' ? body : '').messages.msg[0]
    expect(message.allowedChannels).toEqual(['SMS'])
    expect(message.body).toEqual({ type: 'auto', content: 'Relance SMS' })
    expect(message.richContent).toBeUndefined()
    const db = new Database(paths.database, { readonly: true })
    const contact = db
      .query<{ status: string }, [string]>('SELECT status FROM contacts WHERE address = ?')
      .get('+33612345678')
    db.close()
    expect(contact?.status).toBe('sms_compatible')
    fetchSpy.mockRestore()
  })

  it('mappe les statuts CM et rattache une réponse au thread référencé', async () => {
    const { activity } = createOutbound({
      actor: 'alice@example.org',
      module: 'automatisations',
      targetRef: 'RCS-1',
      channel: 'rcs',
      recipient: '+33612345678',
      body: 'Choisissez',
      choices: [{ type: 'reply', label: 'Être rappelé' }],
      idempotencyKey: Bun.randomUUIDv7()
    })
    const app = new Hono().post('/webhooks/rcs', rcsWebhook)
    const headers = {
      'Content-Type': 'application/json',
      'Webhook-Secret': SECRET
    }

    expect(
      (
        await app.request('/webhooks/rcs', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            reference: `${activity.id}`,
            status: { code: 2 }
          })
        })
      ).status
    ).toBe(401)
    expect(
      (
        await app.request('/webhooks/rcs', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'Webhook-Secret': 'wrong'
          },
          body: JSON.stringify({
            reference: `${activity.id}`,
            status: { code: 2 }
          })
        })
      ).status
    ).toBe(401)
    expect(
      (
        await app.request(`/webhooks/rcs?webhook_secret=${SECRET}`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            reference: `${activity.id}`,
            status: { code: 2 },
            received: '2030-08-26T19:59:00Z'
          })
        })
      ).status
    ).toBe(401)

    const status = await app.request('/webhooks/rcs', {
      method: 'POST',
      headers,
      body: JSON.stringify({
        reference: `${activity.id}`,
        status: { code: 2 },
        received: '2030-08-26T20:00:00Z'
      })
    })
    expect(status.status).toBe(200)
    expect(
      listActivities('alice@example.org', {
        module: activity.module,
        targetRef: activity.targetRef,
        limit: 10
      }).some(
        (row) =>
          row.id === activity.id && row.type === 'message_sortant' && row.status === 'distribue'
      )
    ).toBe(true)

    const inboundPayload = {
      reference: Bun.randomUUIDv7(),
      messageContext: `${activity.id}`,
      from: { number: '+33612345678' },
      timeUtc: '2030-08-26T20:01:00Z',
      event: { custom: { postbackdata: 'Être rappelé' } }
    }
    const inbound = await app.request('/webhooks/rcs', {
      method: 'POST',
      headers,
      body: JSON.stringify(inboundPayload)
    })
    expect(inbound.status).toBe(200)
    expect(
      (
        await app.request('/webhooks/rcs', {
          method: 'POST',
          headers,
          body: JSON.stringify(inboundPayload)
        })
      ).status
    ).toBe(200)
    expect(
      (
        await app.request('/webhooks/rcs', {
          method: 'POST',
          headers,
          body: JSON.stringify({
            ...inboundPayload,
            reference: Bun.randomUUIDv7(),
            messageContext: inboundPayload.reference,
            timeUtc: '2030-08-26T20:02:00Z',
            event: { custom: { postbackdata: 'confirmer' } }
          })
        })
      ).status
    ).toBe(200)
    const rows = listActivities('alice@example.org', {
      module: 'automatisations',
      targetRef: 'RCS-1',
      limit: 10,
      offset: 0
    })
    const received = rows.filter((row) => row.type === 'message_entrant')
    expect(received.every((row) => row.threadId === activity.id)).toBe(true)
    expect(received.some((row) => row.content.includes('Être rappelé'))).toBe(true)
    expect(received.some((row) => row.content.includes('confirmer'))).toBe(true)
    expect(received).toHaveLength(2)
    expect(received.some((row) => row.externalId === inboundPayload.reference)).toBe(true)
  })

  it('rattache un texte RCS au fil cité, sinon au plus récent', async () => {
    const { activity: first } = createOutbound({
      actor: 'alice@example.org',
      module: 'automatisations',
      targetRef: 'RCS-LINK-1',
      channel: 'rcs',
      recipient: '+33698765432',
      body: 'Premier',
      idempotencyKey: Bun.randomUUIDv7()
    })
    const { activity: second } = createOutbound({
      actor: 'alice@example.org',
      module: 'automatisations',
      targetRef: 'RCS-LINK-2',
      channel: 'rcs',
      recipient: '+33698765432',
      body: 'Second',
      idempotencyKey: Bun.randomUUIDv7()
    })
    const app = new Hono().post('/webhooks/rcs', rcsWebhook)
    const headers = {
      'Content-Type': 'application/json',
      'Webhook-Secret': SECRET
    }
    const timeUtc = new Date().toISOString().replace(/\.\d{3}Z$/, '')
    expect(
      (
        await app.request('/webhooks/rcs', {
          method: 'POST',
          headers,
          body: JSON.stringify({
            from: { number: '+33698765432' },
            message: { text: 'Bien reçu' },
            timeUtc
          })
        })
      ).status
    ).toBe(200)
    expect(
      listActivities('alice@example.org', {
        module: 'automatisations',
        targetRef: 'RCS-LINK-2',
        limit: 10
      }).some((row) => row.type === 'message_entrant' && row.threadId === second.id)
    ).toBe(true)
    expect(
      (
        await app.request('/webhooks/rcs', {
          method: 'POST',
          headers,
          body: JSON.stringify({
            reference: '2f2d42ac-3809-40fb-bce5-dc720e400000',
            messageContext: `${first.id}`,
            from: { number: '+33698765432' },
            message: { text: 'Sur le premier' },
            timeUtc
          })
        })
      ).status
    ).toBe(200)
    expect(
      listActivities('alice@example.org', {
        module: 'automatisations',
        targetRef: 'RCS-LINK-1',
        limit: 10
      }).some(
        (row) =>
          row.type === 'message_entrant' &&
          row.threadId === first.id &&
          row.content.includes('premier')
      )
    ).toBe(true)
    expect(
      (
        await app.request('/webhooks/rcs', {
          method: 'POST',
          headers,
          body: JSON.stringify({
            reference: '2f2d42ac-3809-40fb-bce5-dc720e400000',
            from: { number: '+33698765432' },
            message: { text: 'Texte libre' },
            timeUtc
          })
        })
      ).status
    ).toBe(200)
    const free = listActivities('alice@example.org', { limit: 20 }).find((row) =>
      row.content?.includes('Texte libre')
    )
    expect(free?.threadId === first.id || free?.threadId === second.id).toBe(true)
    expect(
      (
        await app.request('/webhooks/rcs', {
          method: 'POST',
          headers,
          body: JSON.stringify({
            messageContext: '999999',
            from: { number: '+33698765432' },
            message: { text: 'Contexte inconnu' },
            timeUtc
          })
        })
      ).status
    ).toBe(200)
    const unmatched = listActivities('alice@example.org', { limit: 20 }).find((row) =>
      row.content?.includes('Contexte inconnu')
    )
    expect(unmatched?.module).toBe('a_qualifier')
    expect(unmatched?.threadId).not.toBe(first.id)
    expect(unmatched?.threadId).not.toBe(second.id)
  })

  it('rattache une réponse SMS avec reference quand messageContext manque', async () => {
    const { activity: sms } = createOutbound({
      actor: 'alice@example.org',
      module: 'automatisations',
      targetRef: 'SMS-REPLY',
      channel: 'sms',
      recipient: '+33611112222',
      body: 'Répondez à ce SMS',
      idempotencyKey: Bun.randomUUIDv7()
    })
    const app = new Hono().post('/webhooks/rcs', rcsWebhook)
    const response = await app.request('/webhooks/rcs', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'Webhook-Secret': SECRET },
      body: JSON.stringify({
        reference: String(sms.id),
        from: { number: '+33611112222' },
        message: { text: 'Réponse SMS' },
        timeUtc: '2030-08-26T20:00:00',
        channel: 'SMS'
      })
    })
    expect(response.status).toBe(200)
    const received = listActivities('alice@example.org', {
      module: 'automatisations',
      targetRef: 'SMS-REPLY',
      limit: 10
    }).find((row) => row.type === 'message_entrant')
    expect(received?.threadId).toBe(sms.id)
  })
})

describe('POST /communications/external et action', () => {
  const app = new Hono<{ Variables: { user: User } }>()
  app.use('*', async (c, next) => {
    c.set('user', {
      email: 'alice@example.org',
      isAdministrator: false,
      moduleIds: ['tickets', 'automations'],
      profileId: null
    })
    await next()
  })
  app.post('/communications/external', externalCommunication)

  it('journalise un courriel sortant (statut importe) avec action', async () => {
    const response = await app.request('/communications/external', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Idempotency-Key': Bun.randomUUIDv7()
      },
      body: JSON.stringify({
        channel: 'email',
        module: 'automatisations',
        targetRef: 'MAILTO-1',
        recipient: 'caf@example.fr',
        content: {
          destinataire: 'caf',
          action: 'Contacter la CAF',
          subject: 'Dossier APL',
          body: 'Merci de rétablir l’APL.'
        }
      })
    })
    expect(response.status).toBe(201)
    const body = (await response.json()) as {
      data: {
        type: string
        status: string
        channel: string
        subject: string | null
        content: string | null
        details: Record<string, unknown>
      }
    }
    expect(body.data).toMatchObject({
      type: 'message_sortant',
      status: 'importe',
      channel: 'email',
      subject: 'Dossier APL',
      content: 'Merci de rétablir l’APL.',
      details: { destinataire: 'caf', action: 'Contacter la CAF' }
    })
    expect(body.data.details['choix_rcs']).toBeUndefined()
  })

  it('journalise un RCS avec boutons sans exiger sms_fallback', async () => {
    const response = await app.request('/communications/external', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Idempotency-Key': Bun.randomUUIDv7()
      },
      body: JSON.stringify({
        channel: 'rcs',
        module: 'reclamations',
        targetRef: 'RCS-JOURNAL-1',
        recipient: '+33600000000',
        content: {
          body: 'Choisissez',
          choices: [{ type: 'reply', label: 'Être rappelé' }]
        }
      })
    })
    expect(response.status).toBe(201)
    const body = (await response.json()) as {
      data: {
        channel: string
        content: string
        details: Record<string, unknown>
      }
    }
    expect(body.data).toMatchObject({
      channel: 'rcs',
      content: 'Choisissez',
      details: { choix_rcs: [{ type: 'reply', label: 'Être rappelé' }] }
    })
  })

  it('rejette les champs non canoniques (provider, externalApplication, external_application)', async () => {
    for (const content of [
      { body: 'Choisissez', provider: 'Izy' },
      { body: 'Choisissez', externalApplication: { name: 'Izy' } },
      { body: 'Choisissez', external_application: { name: 'Izy' } }
    ]) {
      const response = await app.request('/communications/external', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Idempotency-Key': Bun.randomUUIDv7()
        },
        body: JSON.stringify({
          channel: 'rcs',
          module: 'reclamations',
          targetRef: 'RCS-JOURNAL-PROVIDER',
          recipient: '+33600000000',
          content
        })
      })
      expect(response.status).toBe(400)
      expect(await response.json()).toMatchObject({
        error: { code: 'invalid_body' }
      })
    }
  })

  it('accepte une communication externe avec objet seul', async () => {
    const response = await app.request('/communications/external', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Idempotency-Key': Bun.randomUUIDv7()
      },
      body: JSON.stringify({
        channel: 'email',
        module: 'automatisations',
        targetRef: 'MAILTO-2',
        recipient: 'caf@example.fr',
        content: { subject: 'Dossier APL', body: '' }
      })
    })
    expect(response.status).toBe(201)
  })

  it('journalise une communication sortante externe sans coordonnée connue', async () => {
    const response = await app.request('/communications/external', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Idempotency-Key': Bun.randomUUIDv7()
      },
      body: JSON.stringify({
        channel: 'email',
        module: 'reclamations',
        targetRef: 'EXTERNAL-NO-DESTINATION',
        content: {
          body: 'Votre demande a été traitée.'
        }
      })
    })
    expect(response.status).toBe(201)
    const body = (await response.json()) as {
      data: { recipient: string | null; status: string }
    }
    expect(body.data.recipient).toBeNull()
    expect(body.data.status).toBe('importe')
  })

  it('journalise un message entrant importé (direction: entrante)', async () => {
    const response = await app.request('/communications/external', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Idempotency-Key': Bun.randomUUIDv7()
      },
      body: JSON.stringify({
        direction: 'entrante',
        channel: 'email',
        module: 'reclamations',
        targetRef: 'EML-1',
        content: {
          senderRole: 'locataire',
          senderAddress: 'bob@locataire.fr',
          subject: 'Relance loyer',
          body: 'Merci de régulariser.'
        }
      })
    })
    expect(response.status).toBe(201)
    const body = (await response.json()) as {
      data: {
        type: string
        channel: string
        author: string
        subject: string | null
        content: string
        details: Record<string, unknown> | null
      }
    }
    expect(body.data).toMatchObject({
      type: 'message_entrant',
      channel: 'email',
      author: 'locataire',
      subject: 'Relance loyer',
      content: 'Merci de régulariser.',
      details: { importe_par: '@alice' }
    })
  })

  it('journalise chaque canal sans fournisseur et reste idempotent', async () => {
    for (const channel of ['rcs', 'email', 'courrier_simple'] as const) {
      const idempotencyKey = Bun.randomUUIDv7()
      const recipient =
        channel === 'rcs'
          ? '+33600000000'
          : channel === 'email'
            ? 'locataire@example.org'
            : '1 rue du Test, 75001 Paris'
      function request() {
        return app.request('/communications/external', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'Idempotency-Key': idempotencyKey
          },
          body: JSON.stringify({
            channel,
            module: 'reclamations',
            targetRef: `EXTERNAL-${channel}`,
            recipient,
            content: { body: `Réponse ${channel}` }
          })
        })
      }

      const first = await request()
      expect(first.status).toBe(201)
      const firstBody = (await first.json()) as {
        data: { id: number; type: string; status: string; channel: string }
      }
      expect(firstBody.data).toMatchObject({
        type: 'message_sortant',
        status: 'importe',
        channel
      })

      const replay = await request()
      expect(replay.status).toBe(200)
      expect((await replay.json()) as unknown).toMatchObject({
        data: {
          id: firstBody.data.id,
          type: 'message_sortant',
          status: 'importe',
          channel
        }
      })
    }
  })
})
