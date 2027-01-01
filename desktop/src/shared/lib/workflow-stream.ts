import {
  type AiStreamEvent,
  createAiStreamState,
  reduceAiStreamState
} from '@pierre/shared/ai-stream-events'
import type { WorkflowRequest } from '@pierre/shared/chat'

import { cancelNdjsonStream, runNdjsonStream } from '@/shared/lib/ndjson-stream'
import { releaseConversationVm } from '@/shared/lib/release-conversation-vm'

/** Un tour de `POST /workflows`. Rejette une `AbortError` si `signal` est annulé. */
export async function streamWorkflow(
  url: string,
  body: WorkflowRequest,
  onEvent: (event: AiStreamEvent) => void,
  signal: AbortSignal
): Promise<void> {
  const requestId = crypto.randomUUID()
  function abort() {
    cancelNdjsonStream(requestId)
  }
  signal.addEventListener('abort', abort)
  try {
    const { ok, cancelled } = await runNdjsonStream({
      requestId,
      start: () => window.api.generateAnswer({ requestId, url, body }),
      isCancelled: () => signal.aborted,
      onEvent
    })
    if (cancelled) throw new DOMException('Aborted', 'AbortError')
    if (!ok) throw new Error('Workflow stream failed')
  } finally {
    signal.removeEventListener('abort', abort)
  }
}

/** Une mission isolée : sa session IA est libérée aussitôt. `null` si elle échoue ou s’arrête. */
export async function generateWorkflowText(
  url: string,
  request: Pick<WorkflowRequest, 'skillId' | 'payload'>,
  signal: AbortSignal
): Promise<string | null> {
  const conversationId = crypto.randomUUID()
  const state = createAiStreamState()
  try {
    await streamWorkflow(
      url,
      { conversationId, ...request },
      (event) => void reduceAiStreamState(state, event),
      signal
    )
    return state.error ? null : state.text.trim() || null
  } catch {
    return null
  } finally {
    releaseConversationVm(url, conversationId)
  }
}
