import { staffOwnerKey } from '../../../shared/access'
import { type AiContext, AiContextSchema } from '../../utils/_schema'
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
import type { AppContext } from '../../utils/authenticate-user'
import { ChatConfigAccessError, resolveAuthorizedChatConfig } from '../../utils/chat-config-access'
import { parseHistoryField } from '../../utils/chat-history'
import { loadChatbotConfig } from '../../utils/chatbot-config'
import { clientAddress } from '../../utils/client-address'
import { findConversationOwner } from '../../utils/handle-conversation'
import { beginPublicChat } from '../../utils/public-chat-limit'
import { getWorkspacesPath } from '../../utils/smolvm'
import { streamChatRequest, streamChatRequestError } from '../../utils/stream-chat-request'
import { tryReserveConversation, vmOwnerKey } from '../../utils/vm-registry'

type PostAiDependencies = {
  processAttachments: typeof processUploadedAttachments
  workspacesPath: typeof getWorkspacesPath
  parseContext: (value: unknown) => Promise<AiContext>
  loadConfig: (configName: string) => Promise<unknown>
  findOwner: typeof findConversationOwner
  prepareSession: typeof prepareAiSession
  streamRequest: typeof streamChatRequest
  streamError: typeof streamChatRequestError
}

const defaultDependencies: PostAiDependencies = {
  processAttachments: processUploadedAttachments,
  workspacesPath: getWorkspacesPath,
  parseContext: (value) => AiContextSchema.parseAsync(value),
  loadConfig: loadChatbotConfig,
  findOwner: findConversationOwner,
  prepareSession: prepareAiSession,
  streamRequest: streamChatRequest,
  streamError: streamChatRequestError
}

/**
 * POST /chat — chat stream with optional multipart file attachments.
 */
export function createPostAiController(dependencies: Partial<PostAiDependencies> = {}) {
  return async (c: AppContext) => {
    const deps = { ...defaultDependencies, ...dependencies }
    let processed: ProcessedPiAttachments | undefined
    let releaseReservation: (() => void) | undefined
    let releasePublicChat: (() => void) | undefined
    try {
      assertMultipartRequestSize(c.req.header('content-length'))
      const user = c.get('user')
      if (!user) {
        const gate = beginPublicChat(clientAddress(c.req.raw))
        if (!gate.ok) {
          return c.json({ error: { code: 'rate_limited', message: 'Trop de demandes.' } }, 429, {
            'retry-after': String(gate.retryAfter)
          })
        }
        releasePublicChat = gate.release
      }
      const formData = await c.req.formData()
      if (formData.get('conv_id') != null || formData.get('config') != null) {
        releasePublicChat?.()
        return c.json({ error: { code: 'invalid_body', message: 'Unknown field' } }, 400)
      }
      // Le chat public n’a pas de mémoire : son historique n’est pas lu.
      const history = user ? parseHistoryField(formData.get('history')) : []
      if (!history) {
        return c.json({ error: { code: 'invalid_body', message: 'Invalid history' } }, 400)
      }
      const configName = (formData.get('configId') as string | null) ?? ''
      const message = (formData.get('message') as string | null) ?? ''
      const requestedConvId = (formData.get('conversationId') as string | null)?.trim()
      const convId = requestedConvId
        ? assertCanonicalConversationId(requestedConvId)
        : Bun.randomUUIDv7()
      if (requestedConvId) {
        const callerOwner = user ? staffOwnerKey(user.email) : null
        const liveOwner = vmOwnerKey(convId)
        const existingOwner = liveOwner !== undefined ? liveOwner : deps.findOwner(convId)
        if (existingOwner !== undefined && existingOwner !== callerOwner) {
          releasePublicChat?.()
          return c.json({ error: { code: 'forbidden', message: 'Forbidden conversation' } }, 403)
        }
      }

      const config = await resolveAuthorizedChatConfig(configName, user, deps.loadConfig)
      const fileParts = formData.getAll('files')
      if (!fileParts.every((part): part is File => part instanceof File)) {
        throw new AttachmentRequestError('invalid_multipart', 'Invalid multipart file field')
      }
      const rawFiles = fileParts
      if (rawFiles.length > 0 && (config.id === 'default' || !config.attachments)) {
        throw new AttachmentRequestError(
          'attachments_disabled',
          'Attachments are disabled for this chatbot',
          403
        )
      }
      const workspacesRoot = deps.workspacesPath(config.id)
      assertAttachmentLimits(rawFiles)
      releaseReservation = tryReserveConversation(convId) ?? undefined
      if (!releaseReservation) {
        releasePublicChat?.()
        return c.json({ error: { code: 'capacity_reached', message: 'Serveur occupé.' } }, 429, {
          'retry-after': '1'
        })
      }
      processed = bindAttachmentReservation(
        await deps.processAttachments(rawFiles, workspacesRoot, message, convId),
        releaseReservation
      )
      const { images, content } = processed

      const context = await deps.parseContext({
        config,
        user_email: user?.email ?? null,
        content,
        conv_id: convId,
        role: 'user'
      })

      const session = deps.prepareSession({
        convId,
        surface: { kind: 'chatbot', config: context.config },
        caller: user ? { kind: 'staff', user } : { kind: 'anonymous' }
      })

      const response = await deps.streamRequest(
        c,
        context,
        session,
        history,
        images,
        processed,
        undefined,
        releasePublicChat
      )
      releasePublicChat = undefined
      return response
    } catch (e) {
      releasePublicChat?.()
      await processed?.rollback()
      releaseReservation?.()
      if (e instanceof AttachmentRequestError || e instanceof ChatConfigAccessError) {
        return c.json({ error: { code: e.code, message: e.message } }, e.status)
      }
      return deps.streamError(c, e)
    }
  }
}

export const postChat = createPostAiController()
