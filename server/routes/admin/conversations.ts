import { z } from 'zod'

import {
  REVIEW_CATEGORIES,
  REVIEW_STATUSES,
  type ReviewCategory
} from '../../../shared/admin-conversations'
import type { AuthContext } from '../../utils/authenticate-user'
import {
  getConversation as readConversation,
  listConversations as queryConversations,
  saveConversationReview
} from '../../utils/handle-conversation'
import { parseJsonBody } from '../../utils/http-body'

const ListQuerySchema = z.object({
  q: z.string().optional(),
  reviewStatus: z.enum(['unreviewed', ...REVIEW_STATUSES]).optional(),
  audience: z.enum(['public', 'collaborator']).optional(),
  chatbot: z.string().optional(),
  offset: z.coerce.number().int().min(0).optional()
})

const ReviewBodySchema = z.object({
  expectedUpdatedAt: z.string().nullable(),
  status: z.enum(REVIEW_STATUSES),
  score: z.number().int().min(1).max(5).nullable(),
  categories: z.array(z.enum(REVIEW_CATEGORIES)),
  comment: z.string().max(4000).optional()
})

export function listConversations(c: AuthContext) {
  const parsed = ListQuerySchema.safeParse({
    q: c.req.query('q'),
    reviewStatus: c.req.query('reviewStatus'),
    audience: c.req.query('audience'),
    chatbot: c.req.query('chatbot'),
    offset: c.req.query('offset')
  })
  if (!parsed.success) {
    return c.json({ error: { code: 'invalid_query', message: 'Requête invalide.' } }, 400)
  }
  return c.json({ data: queryConversations(parsed.data) })
}

export function getConversation(c: AuthContext) {
  const conversation = readConversation(c.req.param('convId') ?? '')
  if (!conversation) {
    return c.json({ error: { code: 'not_found', message: 'Conversation introuvable.' } }, 404)
  }
  return c.json({ data: conversation })
}

export async function putConversationReview(c: AuthContext) {
  const body = await parseJsonBody(c, ReviewBodySchema, {
    invalidJsonMessage: 'Revue invalide.',
    validationMessage: 'Revue invalide.'
  })
  if (!body.ok) return body.response
  const categories = [...new Set(body.data.categories)] as ReviewCategory[]
  const saved = saveConversationReview(c.req.param('convId') ?? '', c.get('user').email, {
    ...body.data,
    categories
  })
  if (saved === 'missing') {
    return c.json({ error: { code: 'not_found', message: 'Conversation introuvable.' } }, 404)
  }
  if (saved === 'conflict') {
    return c.json(
      {
        error: {
          code: 'review_conflict',
          message: 'Cette revue a été modifiée par un autre administrateur.'
        }
      },
      409
    )
  }
  return c.json({ data: saved })
}
