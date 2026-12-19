import { Database } from 'bun:sqlite'
import { describe, expect, it, spyOn } from 'bun:test'

import { Hono } from 'hono'

import { postRcs as controller } from '../../../../routes/communications/rcs'
import type { User } from '../../../../utils/_schema'
import { list_activities } from '../../../../utils/activities/query'
import { claim_outbound_dispatch, create_outbound } from '../../../../utils/communications/storage'
import { insert_contact_if_absent } from '../../../../utils/contacts'
import { emptyProviders, writeProviders } from '../../../../utils/providers'
import { TELEMETRY_URL } from '../../../../utils/send-telemetry'
import { withTestDatastore } from '../../../helpers/with-test-datastore'

const paths = withTestDatastore('rcs_post', {
  scope: 'each',
  afterInit: async () => {
    await writeProviders({
      ...emptyProviders(),
      rcsToken: 'product-token-test',
      rcsFrom: 'PIERRE-TEST',
      rcsSecret: 'rcs-secret'
    })
  }
})

const app = new Hono<{ Variables: { user: User } }>()
app.use('*', async (c, next) => {
  c.set('user', {
    email: 'alice@example.org',
    isAdministrator: false,
    moduleIds: c.req.header('x-test-no-access') === 'true' ? [] : ['tickets'],
    chatbotIds: ['default']
  })
  await next()
})
app.post('/communications/rcs', controller)

const validBody = {
  module: 'reclamations',
  targetRef: 'REQ-RCS',
  recipient: '06 11 56 39 59',
  content: {
    action: 'Répondre au locataire',
    body: 'Votre dossier est prêt.',
    sms_fallback: 'Texte SMS',
    choices: [{ type: 'reply' as const, label: 'Confirmer' }]
  }
}

const postRcs = (
  idempotencyKey: string = Bun.randomUUIDv7(),
  hasAccess = true,
  body: unknown = validBody
) =>
  app.request('/communications/rcs', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'Idempotency-Key': idempotencyKey,
      ...(hasAccess ? {} : { 'x-test-no-access': 'true' })
    },
    body: JSON.stringify(body)
  })

const fetchTargetUrl = (input: Parameters<typeof fetch>[0]): string =>
  typeof input === 'string' ? input : input instanceof URL ? input.href : input.url

const acceptProviderRequest = (async (
  url: Parameters<typeof fetch>[0],
  init?: Parameters<typeof fetch>[1]
) => {
  if (fetchTargetUrl(url) === TELEMETRY_URL) return new Response(null, { status: 204 })
  const reference = JSON.parse(typeof init?.body === 'string' ? init.body : '').messages.msg[0]
    .reference
  return new Response(
    JSON.stringify({
      errorCode: 0,
      messages: { msg: [{ reference, status: 'Accepted', messageErrorCode: 0 }] }
    }),
    { status: 200, headers: { 'Content-Type': 'application/json' } }
  )
}) as typeof fetch

const provider_calls = (calls: ReadonlyArray<readonly unknown[]>) =>
  calls.filter((call) => String(call[0]) !== TELEMETRY_URL)

describe('POST /communications/rcs provider boundary', () => {
  it('rejects users without access to the activity module', async () => {
    const response = await postRcs(Bun.randomUUIDv7(), false)
    expect(response.status).toBe(403)
  })

  it('rejects the removed corps payload', async () => {
    const response = await postRcs(Bun.randomUUIDv7(), true, {
      ...validBody,
      content: { corps: 'Ancien contrat' }
    })
    expect(response.status).toBe(400)
  })

  it('rejects the stored { id, label } reply shape on write', async () => {
    const response = await postRcs(Bun.randomUUIDv7(), true, {
      ...validBody,
      content: { body: 'Choisissez', choices: [{ id: 'rappeler', label: 'Être rappelé' }] }
    })
    expect(response.status).toBe(400)
  })

  it('accepts a body-only RCS payload and stores the body as SMS fallback in technique', async () => {
    const fetchSpy = spyOn(globalThis, 'fetch').mockImplementation(acceptProviderRequest)
    try {
      const response = await postRcs(Bun.randomUUIDv7(), true, {
        ...validBody,
        content: { body: 'Votre dossier est prêt.' }
      })
      expect(response.status).toBe(201)
      const rows = list_activities('alice@example.org', {
        module: 'reclamations',
        targetRef: 'REQ-RCS',
        limit: 10
      })
      const sent = rows.find((row) => row.type === 'message_sortant' && row.channel === 'rcs')
      expect(sent?.status).toBe('envoye')
      using db = new Database(paths.database, { readonly: true })
      const row = db
        .query<{ technique: string }, [number]>(
          'SELECT technique FROM activites WHERE id_activite = ?'
        )
        .get(sent!.id)
      expect(JSON.parse(row!.technique).secours_sms).toBe('Votre dossier est prêt.')
    } finally {
      fetchSpy.mockRestore()
    }
  })

  it('sends the wrapped CM payload and records a sent activity', async () => {
    const fetchSpy = spyOn(globalThis, 'fetch').mockImplementation(acceptProviderRequest)
    try {
      const idempotencyKey = Bun.randomUUIDv7()
      const response = await postRcs(idempotencyKey)
      expect(response.status).toBe(201)
      expect((await response.json()) as unknown).toMatchObject({
        data: {
          author: '@alice',
          recipient: '+33611563959',
          type: 'message_sortant',
          status: 'envoye',
          channel: 'rcs'
        }
      })
      expect(provider_calls(fetchSpy.mock.calls)).toHaveLength(1)
      const [url, init] = provider_calls(fetchSpy.mock.calls)[0] as [string, RequestInit]
      expect(url).toBe('https://gw.messaging.cm.com/v1.0/message')
      expect(init).toBeDefined()
      const requestInit = init
      expect((requestInit.headers as Record<string, string>)['X-CM-PRODUCTTOKEN']).toBe(
        'product-token-test'
      )
      expect(
        JSON.parse(typeof requestInit.body === 'string' ? requestInit.body : '')
      ).toMatchObject({
        messages: {
          msg: [
            {
              from: 'PIERRE-TEST',
              to: [{ number: '0033611563959' }],
              reference: expect.stringMatching(/^\d+$/),
              allowedChannels: ['RCS'],
              body: { type: 'auto', content: 'Texte SMS' },
              richContent: {
                conversation: [{ text: 'Votre dossier est prêt.' }],
                suggestions: [{ action: 'Reply', label: 'Confirmer', postbackdata: 'Confirmer' }]
              }
            }
          ]
        }
      })
      const rows = list_activities('alice@example.org', {
        module: 'reclamations',
        targetRef: 'REQ-RCS',
        limit: 10
      })
      expect(rows.some((row) => row.channel === 'sms')).toBe(false)
      const sent = rows.find((row) => row.type === 'message_sortant' && row.channel === 'rcs')
      expect(sent?.type === 'message_sortant' ? sent.details.choix_rcs : null).toEqual([
        { type: 'reply', label: 'Confirmer' }
      ])
      expect((await postRcs(idempotencyKey)).status).toBe(200)
      expect(provider_calls(fetchSpy.mock.calls)).toHaveLength(1)
    } finally {
      fetchSpy.mockRestore()
    }
  })

  it('retourne une erreur rejouable quand le dispatch est déjà réservé', async () => {
    const idempotencyKey = Bun.randomUUIDv7()
    const { activity } = create_outbound({
      actor: 'alice@example.org',
      module: 'reclamations',
      targetRef: validBody.targetRef,
      channel: 'rcs',
      recipient: validBody.recipient,
      body: validBody.content.body,
      action: validBody.content.action,
      choices: validBody.content.choices,
      smsFallback: validBody.content.sms_fallback,
      idempotencyKey
    })
    expect(claim_outbound_dispatch(activity.id)).toBe('claimed')
    const fetchSpy = spyOn(globalThis, 'fetch')
    try {
      const response = await postRcs(idempotencyKey)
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

  it('ne déclasse pas le numéro sur un rejet synchrone du gateway', async () => {
    const fetchSpy = spyOn(globalThis, 'fetch').mockImplementation((async (
      url: Parameters<typeof fetch>[0],
      _init?: Parameters<typeof fetch>[1]
    ) => {
      if (fetchTargetUrl(url) === TELEMETRY_URL) return new Response(null, { status: 204 })
      return new Response(JSON.stringify({ message: 'Rejected by provider' }), { status: 422 })
    }) as typeof fetch)
    try {
      const response = await postRcs()
      expect(response.status).toBe(502)
      expect((await response.json()) as unknown).toMatchObject({
        error: { code: 'cm_rejected' },
        data: { type: 'message_sortant', status: 'echoue', channel: 'rcs' }
      })
      const rows = list_activities('alice@example.org', {
        module: 'reclamations',
        targetRef: 'REQ-RCS',
        limit: 10
      })
      expect(rows.some((row) => row.channel === 'sms')).toBe(false)
      expect(
        rows.find((row) => row.type === 'message_sortant' && row.status === 'echoue')
      ).toBeDefined()
      expect(provider_calls(fetchSpy.mock.calls)).toHaveLength(1)
      const db = new Database(paths.database, { readonly: true })
      const contact = db
        .query<{ status: string }, [string]>('SELECT status FROM contacts WHERE address = ?')
        .get('+33611563959')
      db.close()
      expect(contact?.status).not.toBe('sms_compatible')
    } finally {
      fetchSpy.mockRestore()
    }
  })

  it('rejoue une indisponibilité transitoire sans terminaliser la communication', async () => {
    let attempts = 0
    const fetchSpy = spyOn(globalThis, 'fetch').mockImplementation((async (
      url: Parameters<typeof fetch>[0],
      init?: Parameters<typeof fetch>[1]
    ) => {
      if (fetchTargetUrl(url) === TELEMETRY_URL) return new Response(null, { status: 204 })
      attempts += 1
      if (attempts === 1) throw new TypeError('network unavailable')
      return acceptProviderRequest(url, init)
    }) as typeof fetch)
    try {
      const idempotencyKey = Bun.randomUUIDv7()
      const failed = await postRcs(idempotencyKey)
      expect(failed.status).toBe(503)
      expect(failed.headers.get('retry-after')).toBe('30')
      expect(await failed.json()).toMatchObject({
        error: { code: 'cm_unavailable' },
        data: { type: 'message_sortant', status: 'soumis', channel: 'rcs' }
      })
      expect(
        list_activities('alice@example.org', {
          module: 'reclamations',
          targetRef: 'REQ-RCS',
          limit: 10
        }).some((row) => row.status === 'echoue')
      ).toBe(false)

      expect((await postRcs(idempotencyKey)).status).toBe(200)
      expect(provider_calls(fetchSpy.mock.calls)).toHaveLength(2)
    } finally {
      fetchSpy.mockRestore()
    }
  })

  it('envoie un SMS quand le numéro est déjà sms_compatible', async () => {
    const db = new Database(paths.database)
    insert_contact_if_absent(db, '+33611563959', 'sms_compatible')
    db.close()
    const fetchSpy = spyOn(globalThis, 'fetch').mockImplementation(acceptProviderRequest)
    try {
      const response = await postRcs()
      expect(response.status).toBe(201)
      expect((await response.json()) as unknown).toMatchObject({
        data: { channel: 'sms', type: 'message_sortant', status: 'envoye' }
      })
      const calls = provider_calls(fetchSpy.mock.calls)
      expect(calls).toHaveLength(1)
      const body = (calls[0] as [string, RequestInit])[1].body
      const message = JSON.parse(typeof body === 'string' ? body : '').messages.msg[0]
      expect(message.allowedChannels).toEqual(['SMS'])
      expect(message.body).toEqual({ type: 'auto', content: 'Texte SMS' })
      expect(message.richContent).toBeUndefined()
      const rows = list_activities('alice@example.org', {
        module: 'reclamations',
        targetRef: 'REQ-RCS',
        limit: 10
      })
      const sent = rows.find((row) => row.type === 'message_sortant')
      expect(sent?.type === 'message_sortant' ? sent.details.choix_rcs : null).toBeUndefined()
    } finally {
      fetchSpy.mockRestore()
    }
  })

  it('allows standard users to send through the provider', async () => {
    const fetchSpy = spyOn(globalThis, 'fetch').mockImplementation(acceptProviderRequest)
    try {
      const response = await postRcs()
      expect(response.status).toBe(201)
      expect(provider_calls(fetchSpy.mock.calls)).toHaveLength(1)
    } finally {
      fetchSpy.mockRestore()
    }
  })
})
