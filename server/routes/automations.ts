import { Hono } from 'hono'

import { type AuthContext, authenticate, type AuthEnv } from '../utils/authenticate-user'
import { authorizeModule } from '../utils/authorize-role'
import {
  abortAutomationRun,
  runAutomationNow,
  stopAutomationRun as cancelAutomationRun
} from '../utils/automations/run'
import { CreateAutomationBodySchema, PatchAutomationBodySchema } from '../utils/automations/schemas'
import {
  AutomationsError,
  createAutomation as insertAutomation,
  deleteAutomation as removeAutomation,
  listAutomations as queryAutomations,
  setAutomationPin,
  updateAutomation
} from '../utils/automations/store'
import { jsonDomainError, parseJsonBody } from '../utils/http-body'

async function runAutomationRoute(
  c: AuthContext,
  context: string,
  failureMessage: string,
  fn: () => Response | Promise<Response>
): Promise<Response> {
  try {
    return await fn()
  } catch (error) {
    if (error instanceof AutomationsError) return jsonDomainError(c, error)
    console.error(`[automations.${context}]`, error)
    return c.json({ error: { code: 'internal_error', message: failureMessage } }, 500)
  }
}

export function listAutomations(c: AuthContext) {
  return runAutomationRoute(c, 'list', 'Failed to list automations', () =>
    c.json({ data: queryAutomations(c.get('user')) })
  )
}

export async function createAutomation(c: AuthContext) {
  const parsed = await parseJsonBody(c, CreateAutomationBodySchema, 'Invalid JSON body')
  if (!parsed.ok) return parsed.response
  return runAutomationRoute(c, 'create', 'Failed to create automation', async () =>
    c.json({ data: await insertAutomation(c.get('user').email, parsed.data) }, 201)
  )
}

export async function patchAutomation(c: AuthContext) {
  const id = c.req.param('id')
  if (!id) return c.json({ error: { code: 'invalid_body', message: 'Missing id' } }, 400)
  const parsed = await parseJsonBody(c, PatchAutomationBodySchema, 'Invalid JSON body')
  if (!parsed.ok) return parsed.response
  return runAutomationRoute(c, 'patch', 'Failed to update automation', async () =>
    c.json({ data: await updateAutomation(id, c.get('user'), parsed.data) })
  )
}

export function deleteAutomation(c: AuthContext) {
  const id = c.req.param('id')
  if (!id) return c.json({ error: { code: 'invalid_body', message: 'Missing id' } }, 400)
  return runAutomationRoute(c, 'delete', 'Failed to delete automation', () => {
    removeAutomation(id, c.get('user'))
    abortAutomationRun(id)
    return c.json({ data: { deleted: true } })
  })
}

export function runAutomation(c: AuthContext) {
  const id = c.req.param('id')
  if (!id) return c.json({ error: { code: 'invalid_body', message: 'Missing id' } }, 400)
  return runAutomationRoute(c, 'run', 'Failed to run automation', async () =>
    c.json({ data: await runAutomationNow(id, c.get('user')) })
  )
}

export function stopAutomationRun(c: AuthContext) {
  const id = c.req.param('id')
  if (!id) return c.json({ error: { code: 'invalid_body', message: 'Missing id' } }, 400)
  return runAutomationRoute(c, 'stopRun', 'Failed to stop automation', () =>
    c.json({ data: cancelAutomationRun(id, c.get('user')) })
  )
}

function toggleAutomationPin(c: AuthContext, pinned: boolean) {
  const id = c.req.param('id')
  if (!id) return c.json({ error: { code: 'invalid_body', message: 'Missing id' } }, 400)
  return runAutomationRoute(
    c,
    pinned ? 'pin' : 'unpin',
    pinned ? 'Failed to pin automation' : 'Failed to unpin automation',
    () => c.json({ data: setAutomationPin(id, c.get('user'), pinned) })
  )
}

export function pinAutomation(c: AuthContext) {
  return toggleAutomationPin(c, true)
}
export function unpinAutomation(c: AuthContext) {
  return toggleAutomationPin(c, false)
}

export const automations = new Hono<AuthEnv>()

automations.use('*', authenticate, authorizeModule('automations'))
automations.get('/', listAutomations)
automations.post('/', createAutomation)
automations.patch('/:id', patchAutomation)
automations.delete('/:id', deleteAutomation)
automations.post('/:id/run', runAutomation)
automations.delete('/:id/run', stopAutomationRun)
automations.post('/:id/pin', pinAutomation)
automations.delete('/:id/pin', unpinAutomation)
