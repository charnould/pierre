import { describe, expect, it } from 'bun:test'

import { Hono } from 'hono'

import { createReleaseChatSession } from '../../../../routes/chat/release'
import type { AuthEnv } from '../../../../utils/authenticate-user'

const destroyCalls: string[] = []
const KNOWN_CONVERSATION_ID = '0198f1a0-7b6c-7000-8000-000000000001'
const OTHER_CONVERSATION_ID = '0198f1a0-7b6c-7000-8000-000000000003'
const ANONYMOUS_CONVERSATION_ID = '0198f1a0-7b6c-7000-8000-000000000004'
const MISSING_CONVERSATION_ID = '0198f1a0-7b6c-7000-8000-000000000002'

const owners = new Map<string, string | null>([
  [KNOWN_CONVERSATION_ID, 'staff:alice@example.org'],
  [OTHER_CONVERSATION_ID, 'staff:bob@example.org'],
  [ANONYMOUS_CONVERSATION_ID, null]
])

async function destroyVm(conversationId: string) {
  destroyCalls.push(conversationId)
}

const app = new Hono<AuthEnv>()
app.use('*', async (c, next) => {
  const email = c.req.header('x-test-email') ?? 'alice@example.org'
  const isAdministrator = c.req.header('x-test-admin') === 'true'
  c.set('user', { email, isAdministrator, moduleIds: [], profileId: null })
  await next()
})
app.delete(
  '/chat/sessions/:conversationId',
  createReleaseChatSession(destroyVm, (id) => (owners.has(id) ? owners.get(id) : undefined))
)

describe('DELETE /chat/sessions/:conversationId', () => {
  it('returns 204 and destroys a session owned by the caller', async () => {
    destroyCalls.length = 0
    const response = await app.request(`/chat/sessions/${KNOWN_CONVERSATION_ID}`, {
      method: 'DELETE'
    })
    expect(response.status).toBe(204)
    expect(destroyCalls).toEqual([KNOWN_CONVERSATION_ID])
  })

  it('returns 403 and preserves a session owned by another user', async () => {
    destroyCalls.length = 0
    const response = await app.request(`/chat/sessions/${OTHER_CONVERSATION_ID}`, {
      method: 'DELETE'
    })
    expect(response.status).toBe(403)
    expect(await response.json()).toEqual({
      error: { code: 'forbidden', message: 'Forbidden conversation' }
    })
    expect(destroyCalls).toEqual([])
  })

  it('returns 403 when a non-admin tries to destroy an anonymous session', async () => {
    destroyCalls.length = 0
    const response = await app.request(`/chat/sessions/${ANONYMOUS_CONVERSATION_ID}`, {
      method: 'DELETE'
    })
    expect(response.status).toBe(403)
    expect(destroyCalls).toEqual([])
  })

  it('allows an administrator to destroy any session', async () => {
    destroyCalls.length = 0
    const response = await app.request(`/chat/sessions/${OTHER_CONVERSATION_ID}`, {
      method: 'DELETE',
      headers: {
        'x-test-email': 'admin@example.org',
        'x-test-admin': 'true'
      }
    })
    expect(response.status).toBe(204)
    expect(destroyCalls).toEqual([OTHER_CONVERSATION_ID])
  })

  it('returns 204 when no session is registered', async () => {
    destroyCalls.length = 0
    const response = await app.request(`/chat/sessions/${MISSING_CONVERSATION_ID}`, {
      method: 'DELETE'
    })
    expect(response.status).toBe(204)
    expect(destroyCalls).toEqual([MISSING_CONVERSATION_ID])
  })

  it('returns 400 when the conversation id is not canonical', async () => {
    const response = await app.request('/chat/sessions/not-a-uuid', {
      method: 'DELETE'
    })
    expect(response.status).toBe(400)
    expect(await response.json()).toMatchObject({
      error: { code: expect.any(String) }
    })
  })
})
