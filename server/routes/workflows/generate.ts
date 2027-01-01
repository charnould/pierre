import { stream } from 'hono/streaming'
import { z } from 'zod'

import { staffOwnerKey } from '../../../shared/access'
import { CHAT_HISTORY_MAX_TURNS, CHAT_TURN_MAX_CHARS } from '../../../shared/chat'
import { businessModuleForSkillId } from '../../../shared/modules'
import type { PromptId } from '../../../shared/prompts'
import { prepareAiSession } from '../../utils/ai-access'
import type { AuthContext } from '../../utils/authenticate-user'
import { userCanAccessModule } from '../../utils/authorize-role'
import { streamCopilot } from '../../utils/copilot-agent'
import { findConversationOwner } from '../../utils/handle-conversation'
import { parseJsonBody } from '../../utils/http-body'
import { loadConfiguredSkill, SkillRequestError } from '../../utils/skill-config'
import { copilotChunkToNdjson, ndjsonLine } from '../../utils/stream-to-ndjson'
import { reserveConversation, vmOwnerKey } from '../../utils/vm-registry'
import { parseWorkflowPayload, WORKFLOW_USER_PROMPT } from '../../utils/workflow-payload'

const TurnTextSchema = z.string().trim().min(1).max(CHAT_TURN_MAX_CHARS)

const WorkflowBodySchema = z
  .object({
    conversationId: z.uuid(),
    skillId: z.string(),
    payload: z.unknown(),
    message: TurnTextSchema.default(WORKFLOW_USER_PROMPT),
    history: z
      .array(z.object({ role: z.enum(['user', 'assistant']), text: TurnTextSchema }).strict())
      .max(CHAT_HISTORY_MAX_TURNS)
      .default([])
  })
  .strict()

type PostAnswerDependencies = {
  stream: typeof streamCopilot
  prepareSession: typeof prepareAiSession
}

const defaultDependencies: PostAnswerDependencies = {
  stream: streamCopilot,
  prepareSession: prepareAiSession
}

/** POST /workflows — JSON en entrée, NDJSON structuré en sortie. */
export function createPostAnswerController(dependencies: Partial<PostAnswerDependencies> = {}) {
  return async (c: AuthContext) => {
    const deps = { ...defaultDependencies, ...dependencies }
    const body = await parseJsonBody(c, WorkflowBodySchema)
    if (!body.ok) return body.response
    const { conversationId: convId, skillId, payload, message, history } = body.data
    try {
      const skillConfig = await loadConfiguredSkill(skillId)
      const skill = skillConfig.id as PromptId
      const user = c.get('user')
      if (!userCanAccessModule(user, businessModuleForSkillId(skill))) {
        return c.json({ error: { code: 'forbidden', message: 'Insufficient permissions' } }, 403)
      }
      const liveOwner = vmOwnerKey(convId)
      const owner = liveOwner !== undefined ? liveOwner : findConversationOwner(convId)
      if (owner !== undefined && owner !== staffOwnerKey(user.email)) {
        return c.json({ error: { code: 'forbidden', message: 'Forbidden conversation' } }, 403)
      }
      const workflowPayload = parseWorkflowPayload(payload, skill)
      if (!workflowPayload) {
        return c.json(
          { error: { code: 'invalid_payload', message: 'Workflow payload is invalid' } },
          400
        )
      }

      const session = deps.prepareSession({
        convId,
        surface: { kind: 'workflow', skillId: skill, payload: workflowPayload },
        caller: { kind: 'staff', user }
      })
      // Une libération demandée pendant la création de la VM la détruit dès la fin du tour.
      const releaseReservation = reserveConversation(convId)

      c.header('Content-Type', 'application/x-ndjson; charset=utf-8')
      return stream(c, async (s) => {
        const ac = new AbortController()
        s.onAbort(() => ac.abort())
        try {
          for await (const chunk of deps.stream(
            convId,
            skill,
            message,
            {
              session,
              workflowPayload,
              history,
              onVmAcquired: releaseReservation,
              usage: { operation: 'workflow', userEmail: user.email }
            },
            undefined,
            ac.signal
          )) {
            for (const event of copilotChunkToNdjson(chunk, skillConfig.trace)) {
              await s.write(ndjsonLine(event))
            }
          }
        } catch (e) {
          console.error('[post.ai.answer] Stream error:', e)
          await s.write(ndjsonLine({ type: 'error' }))
        } finally {
          releaseReservation()
        }
      })
    } catch (e) {
      if (e instanceof SkillRequestError) {
        return c.json({ error: { code: e.code, message: e.message } }, e.status)
      }
      console.error('[post.ai.answer] Error:', e)
      return c.json({ error: { code: 'generation_failed', message: 'Generation failed' } }, 500)
    }
  }
}

export const generateWorkflow = createPostAnswerController()
