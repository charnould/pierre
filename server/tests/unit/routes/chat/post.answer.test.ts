import { beforeAll, describe, expect, it, spyOn } from 'bun:test'

import { Hono } from 'hono'

import type { BusinessModuleId } from '../../../../../shared/modules'
import { createPostAnswerController } from '../../../../routes/workflows/generate'
import type { User } from '../../../../utils/_schema'
import { conversationReservationCount } from '../../../../utils/vm-registry'

let streamShouldFail = false
const CONV_ID = '0198f1a0-7b6c-7000-8000-000000000001'
let reservationObservedDuringStream = 0
let received: { prompt: string; history?: unknown } | null = null

const controller = createPostAnswerController({
  stream: async function* (_convId, _skill, prompt, options) {
    received = { prompt, history: options.history }
    reservationObservedDuringStream = conversationReservationCount(CONV_ID)
    if (streamShouldFail) throw new Error('stream failed')
    yield { type: 'done' as const, fullContent: 'Réponse test' }
  }
})

const app = new Hono<{ Variables: { user: User | null } }>()
app.use('/workflows', async (c, next) => {
  if (c.req.header('x-test-user') !== 'true') {
    return c.json({ error: { code: 'unauthorized', message: 'Authentication required' } }, 401)
  }
  c.set('user', {
    email: 'review@example.com',
    isAdministrator: false,
    moduleIds: (c.req.header('x-test-modules') ?? 'tickets,about')
      .split(',')
      .filter(Boolean) as BusinessModuleId[],
    profileId: null
  })
  return await next()
})
app.post('/workflows', controller)

function postAnswer(
  skillId: string,
  authenticated = true,
  modules?: string,
  extra: Record<string, unknown> = {}
) {
  return app.fetch(
    new Request('http://localhost/workflows', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...(authenticated ? { 'x-test-user': 'true' } : {}),
        ...(modules === undefined ? {} : { 'x-test-modules': modules })
      },
      body: JSON.stringify({
        conversationId: CONV_ID,
        skillId,
        payload: { id_bail: '121284' },
        ...extra
      })
    })
  )
}

describe('POST /workflows', () => {
  beforeAll(() => {
    streamShouldFail = false
    reservationObservedDuringStream = 0
  })

  it('streams NDJSON and releases the conversation reservation on success', async () => {
    streamShouldFail = false

    const res = await postAnswer('about')

    expect(res.status).toBe(200)
    expect(res.headers.get('content-type')).toContain('application/x-ndjson')
    const body = await res.text()
    expect(body).toContain('"type":"stream_end"')

    expect(reservationObservedDuringStream).toBe(1)
    expect(conversationReservationCount(CONV_ID)).toBe(0)
  })

  it('emits an error event and releases the reservation when the stream fails', async () => {
    streamShouldFail = true
    const errorSpy = spyOn(console, 'error').mockImplementation(() => {})

    try {
      const res = await postAnswer('about')

      expect(res.status).toBe(200)
      const body = await res.text()
      expect(body).toContain('{"type":"error"}')
      expect(errorSpy).toHaveBeenCalled()
      expect(conversationReservationCount(CONV_ID)).toBe(0)
    } finally {
      errorSpy.mockRestore()
      streamShouldFail = false
    }
  })

  it('rejects traversal and unknown skill IDs with structured errors', async () => {
    const traversal = await postAnswer('../ticket.answer-ticket')
    expect(traversal.status).toBe(400)
    expect(await traversal.json()).toEqual({
      error: { code: 'invalid_skill_id', message: 'Skill ID is invalid' }
    })

    const unknown = await postAnswer('ticket.does-not-exist')
    expect(unknown.status).toBe(404)
    expect(await unknown.json()).toEqual({
      error: { code: 'skill_not_found', message: 'Skill is not configured' }
    })
  })

  it('rejects anonymous requests', async () => {
    const anonymous = await postAnswer('about', false)
    expect(anonymous.status).toBe(401)
    expect(await anonymous.json()).toEqual({
      error: { code: 'unauthorized', message: 'Authentication required' }
    })
  })

  it('allows an authenticated user', async () => {
    streamShouldFail = false
    const res = await postAnswer('about')
    expect(res.status).toBe(200)
    await res.text()
  })

  it('rejects a workflow whose module is not assigned', async () => {
    const res = await postAnswer('replies', true, 'about')
    expect(res.status).toBe(403)
    expect(await res.json()).toEqual({
      error: { code: 'forbidden', message: 'Insufficient permissions' }
    })
  })

  it('defaults to the mission prompt and forwards message and history', async () => {
    await (await postAnswer('about')).text()
    expect(received).toEqual({ prompt: 'Exécute la mission.', history: [] })
    const history = [
      { role: 'user', text: 'Prépare mon rendez-vous' },
      { role: 'assistant', text: 'En bref…' }
    ]
    await (await postAnswer('about', true, undefined, { message: 'Et la fuite ?', history })).text()
    expect(received).toEqual({ prompt: 'Et la fuite ?', history })
  })

  it.each([
    [{ message: 'x'.repeat(10_001) }],
    [{ message: '  ' }],
    [{ history: [{ role: 'system', text: 'x' }] }],
    [{ history: Array.from({ length: 21 }, () => ({ role: 'user', text: 'x' })) }],
    [{ payload: { id_client: 'C-1' } }],
    [{ payload: { id_bail: 'B-1', id_lot: 'L-1' } }],
    [{ payload: { id_bail: 'B-1', context: 'x' } }],
    [{ conversationId: 'nope' }],
    [{ files: [] }]
  ])('rejects %j', async (extra) => {
    expect((await postAnswer('about', true, undefined, extra)).status).toBe(400)
  })
})
