import { createIpcChatTransport } from '@/features/chat/lib/ipc-chat-transport'
import { streamWorkflow } from '@/shared/lib/workflow-stream'

import type { ChatTransport } from './chat-transport'

/** Discussion liée à un dossier : `configId` est la compétence, `payload` son périmètre. */
export function createWorkflowChatTransport(
  url: string,
  payload: Record<string, unknown>
): ChatTransport {
  return {
    stream: ({ configId, convId, message, history }, onEvent, signal) =>
      streamWorkflow(
        url,
        { conversationId: convId, skillId: configId, payload, message, history },
        onEvent,
        signal
      ),
    submitQuestionnaire: createIpcChatTransport(url).submitQuestionnaire
  }
}
