import type { AuthContext } from '../../../utils/authenticate-user'
import { createUserProfile, deleteUserProfile, saveUserProfile } from '../../../utils/handle-user'
import { readJsonBody } from '../../../utils/http-body'
import {
  invalidBody,
  PatchProfileBodySchema,
  ProfileBodySchema,
  profileError,
  validateChatbotIds
} from './shared'

export async function post(c: AuthContext) {
  const raw = await readJsonBody(c)
  const parsed = ProfileBodySchema.safeParse(raw.ok ? raw.data : null)
  if (!parsed.success) return c.json(invalidBody(parsed.error), 400)
  if (!(await validateChatbotIds(parsed.data.chatbotIds))) {
    return c.json(
      {
        error: { code: 'invalid_chatbot', message: 'Un chatbot est inconnu.' }
      },
      400
    )
  }
  const created = await createUserProfile(parsed.data)
  if (!created.ok) {
    const { error, status } = profileError(created.code)
    return c.json({ error }, status)
  }
  return c.json({ data: { profile: created.profile } }, 201)
}

export async function patch(c: AuthContext) {
  const id = c.req.param('id') ?? ''
  const raw = await readJsonBody(c)
  const parsed = PatchProfileBodySchema.safeParse(raw.ok ? raw.data : null)
  if (!parsed.success) return c.json(invalidBody(parsed.error), 400)
  if (parsed.data.chatbotIds && !(await validateChatbotIds(parsed.data.chatbotIds))) {
    return c.json(
      {
        error: { code: 'invalid_chatbot', message: 'Un chatbot est inconnu.' }
      },
      400
    )
  }
  const saved = await saveUserProfile(id, parsed.data)
  if (!saved.ok) {
    const { error, status } = profileError(saved.code)
    return c.json({ error }, status)
  }
  return c.json({ data: { profile: saved.profile } })
}

export async function remove(c: AuthContext) {
  const id = c.req.param('id') ?? ''
  const deleted = await deleteUserProfile(id)
  if (!deleted.ok) {
    const { error, status } = profileError(deleted.code)
    return c.json({ error }, status)
  }
  return c.json({ data: { id } })
}
