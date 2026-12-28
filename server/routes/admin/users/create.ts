import type { AuthContext } from '../../../utils/authenticate-user'
import { createUser as createUserRecord } from '../../../utils/handle-user'
import { readJsonBody } from '../../../utils/http-body'
import { CreateUserBodySchema, invalidBody, profileError, validateChatbotIds } from './shared'

export async function createUser(c: AuthContext) {
  const raw = await readJsonBody(c)
  const parsed = CreateUserBodySchema.safeParse(raw.ok ? raw.data : null)
  if (!parsed.success) return c.json(invalidBody(parsed.error), 400)

  const input = parsed.data
  const profileId = input.profileId ?? null
  if (!profileId && !(await validateChatbotIds(input.chatbotIds))) {
    return c.json(
      {
        error: { code: 'invalid_chatbot', message: 'Un chatbot est inconnu.' }
      },
      400
    )
  }

  const created = await createUserRecord({
    email: input.email,
    isAdministrator: input.isAdministrator,
    moduleIds: input.moduleIds,
    chatbotIds: input.chatbotIds,
    profileId,
    password: input.password
  })
  if (!created.ok) {
    if (created.code === 'profile_not_found') {
      const { error, status } = profileError(created.code)
      return c.json({ error }, status)
    }
    if (created.code === 'invalid_login') {
      return c.json(
        {
          error: {
            code: 'invalid_login',
            message:
              'L’identifiant avant @ ne peut contenir que [a-z0-9._-] et ne peut pas être "agent".'
          }
        },
        400
      )
    }
    if (created.code === 'login_taken') {
      return c.json(
        {
          error: {
            code: 'login_taken',
            message: 'Un utilisateur utilise déjà cet identifiant avant @.'
          }
        },
        409
      )
    }
    return c.json(
      {
        error: {
          code: 'user_exists',
          message: 'Un utilisateur avec cet e-mail existe déjà.'
        }
      },
      409
    )
  }

  return c.json({ data: { user: created.user } }, 201)
}
