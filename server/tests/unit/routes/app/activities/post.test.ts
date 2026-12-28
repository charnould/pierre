import { describe, expect, it } from 'bun:test'

import { Hono } from 'hono'

import {
  createActivity as postActivity,
  deleteActivity,
  patchActivity
} from '../../../../../routes/activities'
import type { User } from '../../../../../utils/_schema'
import { listActivities } from '../../../../../utils/activities/query'
import { getActivity } from '../../../../../utils/activities/rows'
import { createActivity } from '../../../../../utils/activities/write'
import { withTestDatastore } from '../../../../helpers/with-test-datastore'

withTestDatastore('activity_write_controllers', { scope: 'each' })

const app = new Hono<{ Variables: { user: User } }>()
app.use('*', async (c, next) => {
  c.set('user', {
    email: c.req.header('x-test-email') ?? 'alice@example.org',
    isAdministrator: false,
    moduleIds: ['tickets'],
    chatbotIds: ['default']
  })
  await next()
})
app.post('/activities', postActivity)
app.patch('/activities/:id', patchActivity)
app.delete('/activities/:id', deleteActivity)

const base = {
  module: 'reclamations',
  targetRef: 'TICKET-1',
  type: 'note',
  content: 'Bonjour'
}

function jsonRequest(method: string, body?: unknown, headers: Record<string, string> = {}) {
  return {
    method,
    headers: { 'Content-Type': 'application/json', ...headers },
    ...(body === undefined ? {} : { body: JSON.stringify(body) })
  }
}

describe('activity write routes', () => {
  for (const field of ['author', 'threadId', 'externalId', 'status'] as const) {
    it(`rejects client-provided ${field}`, async () => {
      const response = await app.request(
        '/activities',
        jsonRequest('POST', {
          ...base,
          [field]: field === 'author' ? '@spoofed' : 'spoofed'
        })
      )
      expect(response.status).toBe(400)
      expect(await response.json()).toMatchObject({
        error: { code: 'invalid_body' }
      })
    })
  }

  it('derives the author and enforces ownership for edits and deletion', async () => {
    const createdResponse = await app.request(
      '/activities',
      jsonRequest('POST', base, { 'x-test-email': 'alice@example.org' })
    )
    expect(createdResponse.status).toBe(201)
    const created = (await createdResponse.json()) as {
      data: { id: number; author: string }
    }
    expect(created.data.author).toBe('@alice')

    for (const method of ['PATCH', 'DELETE'] as const) {
      const response = await app.request(
        `/activities/${created.data.id}`,
        jsonRequest(
          method,
          method === 'PATCH' ? { operation: 'editNote', content: 'Tentative de Bob' } : undefined,
          { 'x-test-email': 'bob@example.org' }
        )
      )
      expect(response.status).toBe(403)
      expect(await response.json()).toMatchObject({
        error: { code: 'forbidden' }
      })
    }

    const edited = await app.request(
      `/activities/${created.data.id}`,
      jsonRequest('PATCH', { operation: 'editNote', content: 'Corrigé' })
    )
    expect(edited.status).toBe(200)
    expect((await edited.json()) as unknown).toMatchObject({
      data: { id: created.data.id, content: 'Corrigé' }
    })

    const deleted = await app.request(`/activities/${created.data.id}`, jsonRequest('DELETE'))
    expect(deleted.status).toBe(200)
    expect(getActivity(created.data.id)).toBeNull()
  })

  it('allows standard users on every mutation route', async () => {
    const created = await app.request('/activities', jsonRequest('POST', base))
    const id = ((await created.json()) as { data: { id: number } }).data.id
    for (const [method, path, body, expectedStatus] of [
      ['POST', '/activities', base, 201],
      ['PATCH', `/activities/${id}`, { operation: 'editNote', content: 'Non' }, 200],
      ['DELETE', `/activities/${id}`, undefined, 200]
    ] as const) {
      const response = await app.request(path, jsonRequest(method, body))
      expect(response.status).toBe(expectedStatus)
    }
  })

  it('runs a generated AI draft through in-place edit, evaluation and hard delete', async () => {
    const draft = createActivity('alice@example.org', {
      module: 'reclamations',
      targetRef: 'REQ-DRAFT',
      type: 'brouillon_ia',
      subject: 'Réponse',
      content: 'Version générée',
      competence: 'ticket.answer-ticket',
      mission: 'reponse',
      channel: 'email'
    })

    const edits = [
      { operation: 'updateAiDraft', content: 'Version relue' },
      { operation: 'evaluateAiDraft', score: 5, comment: 'Validé' }
    ]
    let activityId = draft.id
    for (const body of edits) {
      const response = await app.request(`/activities/${activityId}`, jsonRequest('PATCH', body))
      expect(response.status).toBe(200)
      activityId = ((await response.json()) as { data: { id: number } }).data.id
      expect(activityId).toBe(draft.id)
    }
    const stored = getActivity(activityId)
    expect(stored?.type).toBe('brouillon_ia')
    if (stored?.type === 'brouillon_ia') {
      expect(stored.content).toBe('Version relue')
      expect(stored.details.contenu_original).toBe('Version générée')
      expect(stored.details.evaluation).toMatchObject({
        note: 5,
        commentaire: 'Validé',
        par: '@alice'
      })
    }

    const discarded = await app.request(`/activities/${activityId}`, jsonRequest('DELETE'))
    expect(discarded.status).toBe(200)
    expect(
      listActivities('alice@example.org', {
        module: 'reclamations',
        targetRef: 'REQ-DRAFT'
      })
    ).toEqual([])

    const disposable = createActivity('alice@example.org', {
      module: 'reclamations',
      targetRef: 'REQ-DISPOSABLE',
      type: 'brouillon_ia',
      subject: 'Mémo',
      content: 'Mémo',
      competence: 'ticket.write-memo',
      mission: 'synthese'
    })
    expect((await app.request(`/activities/${disposable.id}`, jsonRequest('DELETE'))).status).toBe(
      200
    )
    expect(
      listActivities('alice@example.org', {
        module: 'reclamations',
        targetRef: 'REQ-DISPOSABLE'
      })
    ).toEqual([])
  })
})
