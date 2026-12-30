import { stream } from 'hono/streaming'

import { staffOwnerKey } from '../../../shared/access'
import { businessModuleForSkillId } from '../../../shared/modules'
import type { PromptId } from '../../../shared/prompts'
import { prepareAiSession } from '../../utils/ai-access'
import {
  assertAttachmentLimits,
  assertCanonicalConversationId,
  assertMultipartRequestSize,
  AttachmentRequestError,
  bindAttachmentReservation,
  type ProcessedPiAttachments,
  processUploadedAttachments
} from '../../utils/ai-attachments'
import type { AuthContext } from '../../utils/authenticate-user'
import { userCanAccessModule } from '../../utils/authorize-role'
import { streamCopilot } from '../../utils/copilot-agent'
import { findConversationOwner } from '../../utils/handle-conversation'
import { loadConfiguredSkill, SkillRequestError } from '../../utils/skill-config'
import { getWorkspacesPath } from '../../utils/smolvm'
import { copilotChunkToNdjson, ndjsonLine } from '../../utils/stream-to-ndjson'
import { reserveConversation, vmOwnerKey } from '../../utils/vm-registry'
import { parseWorkflowPayload, WORKFLOW_USER_PROMPT } from '../../utils/workflow-payload'

type PostAnswerDependencies = {
  stream: typeof streamCopilot
  prepareSession: typeof prepareAiSession
}

const defaultDependencies: PostAnswerDependencies = {
  stream: streamCopilot,
  prepareSession: prepareAiSession
}

/**
 * POST /workflows
 *
 * Multipart: conversationId (optional), skillId, payload (JSON), files (optional).
 * Streams the canonical structured NDJSON contract.
 */
export function createPostAnswerController(dependencies: Partial<PostAnswerDependencies> = {}) {
  return async (c: AuthContext) => {
    const deps = { ...defaultDependencies, ...dependencies }
    let processed: ProcessedPiAttachments | undefined
    let releaseReservation: (() => void) | undefined
    try {
      assertMultipartRequestSize(c.req.header('content-length'))
      const formData = await c.req.formData()
      if (formData.get('conv_id') != null || formData.get('id_skill') != null) {
        return c.json({ error: { code: 'invalid_body', message: 'Unknown field' } }, 400)
      }
      const requestedConvId = (formData.get('conversationId') as string | null)?.trim()
      const convId = requestedConvId
        ? assertCanonicalConversationId(requestedConvId)
        : Bun.randomUUIDv7()
      const skillPart = formData.get('skillId')
      const skillConfig = await loadConfiguredSkill(typeof skillPart === 'string' ? skillPart : '')
      const skill = skillConfig.id as PromptId
      const user = c.get('user')
      if (!userCanAccessModule(user, businessModuleForSkillId(skill))) {
        return c.json({ error: { code: 'forbidden', message: 'Insufficient permissions' } }, 403)
      }
      if (requestedConvId) {
        const callerOwner = staffOwnerKey(user.email)
        const liveOwner = vmOwnerKey(convId)
        const existingOwner = liveOwner !== undefined ? liveOwner : findConversationOwner(convId)
        if (existingOwner !== undefined && existingOwner !== callerOwner) {
          return c.json({ error: { code: 'forbidden', message: 'Forbidden conversation' } }, 403)
        }
      }
      const payloadRaw = (formData.get('payload') as string | null) ?? ''

      const workflowPayload = parseWorkflowPayload(payloadRaw, skill)
      if (!workflowPayload) {
        return c.json(
          {
            error: {
              code: 'invalid_payload',
              message: 'Workflow payload is invalid'
            }
          },
          400
        )
      }

      const trace = skillConfig.trace

      const workspacesRoot = getWorkspacesPath(skill)
      const fileParts = formData.getAll('files')
      if (!fileParts.every((part): part is File => part instanceof File)) {
        throw new AttachmentRequestError('invalid_multipart', 'Invalid multipart file field')
      }
      const rawFiles = fileParts
      assertAttachmentLimits(rawFiles)
      releaseReservation = reserveConversation(convId)
      processed = bindAttachmentReservation(
        await processUploadedAttachments(rawFiles, workspacesRoot, WORKFLOW_USER_PROMPT, convId),
        releaseReservation
      )
      const attachmentLifecycle = processed
      const { images, content: prompt } = attachmentLifecycle

      const session = deps.prepareSession({
        convId,
        surface: { kind: 'workflow', skillId: skill, payload: workflowPayload },
        caller: { kind: 'staff', user }
      })

      c.header('Content-Type', 'application/x-ndjson; charset=utf-8')

      return stream(
        c,
        async (s) => {
          const ac = new AbortController()
          let attachmentsReady = false
          let attachmentsReadyEmitted = false
          function claimAttachments() {
            attachmentLifecycle.claim()
            attachmentsReady = true
          }
          async function emitAttachmentsReady() {
            if (!attachmentsReady || attachmentsReadyEmitted) return
            attachmentsReadyEmitted = true
            await s.write(
              ndjsonLine({
                type: 'attachment_uploads_ready',
                ...attachmentLifecycle.usage
              })
            )
          }
          s.onAbort(() => {
            ac.abort()
          })

          try {
            for await (const chunk of deps.stream(
              convId,
              skill,
              prompt,
              {
                session,
                workflowPayload,
                onVmAcquired: claimAttachments,
                usage: { operation: 'workflow', userEmail: user.email }
              },
              undefined,
              ac.signal,
              images
            )) {
              await emitAttachmentsReady()
              for (const event of copilotChunkToNdjson(chunk, trace)) {
                await s.write(ndjsonLine(event))
              }
            }

            claimAttachments()
            await emitAttachmentsReady()
          } catch (e) {
            await attachmentLifecycle.rollback()
            console.error('[post.ai.answer] Stream error:', e)
            await s.write(ndjsonLine({ type: 'error' }))
          }
        },
        async (e, s) => {
          await attachmentLifecycle.rollback()
          console.error('[post.ai.answer] Stream error:', e)
          await s.write(ndjsonLine({ type: 'error' }))
        }
      )
    } catch (e) {
      await processed?.rollback()
      releaseReservation?.()
      if (e instanceof AttachmentRequestError) {
        return c.json({ error: { code: e.code, message: e.message } }, e.status)
      }
      if (e instanceof SkillRequestError) {
        return c.json({ error: { code: e.code, message: e.message } }, e.status)
      }
      console.error('[post.ai.answer] Error:', e)
      return c.json({ error: { code: 'generation_failed', message: 'Generation failed' } }, 500)
    }
  }
}

export const generateWorkflow = createPostAnswerController()
