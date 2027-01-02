import type { Context } from 'hono'
import { stream } from 'hono/streaming'

import type { ChatTurn } from '../../shared/chat'
import type { AiContext } from './_schema'
import type { PreparedAiSession } from './ai-access'
import type { PiImageContent, ProcessedPiAttachments } from './ai-attachments'
import { saveReply } from './handle-conversation'
import { streamChatAnswer } from './stream-chat'
import { ndjsonLine } from './stream-to-ndjson'

type StreamChatRequestDependencies = {
  saveReply: typeof saveReply
  streamAnswer: typeof streamChatAnswer
}

const defaultDependencies: StreamChatRequestDependencies = {
  saveReply,
  streamAnswer: streamChatAnswer
}

/** Saves a chat turn and streams its canonical NDJSON response for POST /chat. */
export async function streamChatRequest(
  c: Context,
  context: AiContext,
  session: PreparedAiSession,
  history: ChatTurn[],
  attachments?: PiImageContent[],
  attachmentLifecycle?: Pick<ProcessedPiAttachments, 'claim' | 'rollback'>,
  dependencies: StreamChatRequestDependencies = defaultDependencies,
  onFinished?: () => void
) {
  c.header('Content-Type', 'application/x-ndjson; charset=utf-8')
  try {
    await dependencies.saveReply(context, session.ownerKey)
  } catch (error) {
    await attachmentLifecycle?.rollback()
    throw error
  }

  return stream(
    c,
    async (output) => {
      try {
        const abortController = new AbortController()
        output.onAbort(() => {
          console.log('[STREAM] Client disconnected — aborting')
          abortController.abort()
        })

        const { textStream } = dependencies.streamAnswer(
          context,
          session,
          history,
          abortController.signal,
          attachments,
          attachmentLifecycle
        )
        for await (const chunk of textStream) {
          if (chunk) await output.write(chunk)
        }
      } finally {
        onFinished?.()
      }
    },
    async (error, output) => {
      console.error('[STREAM_ERROR]', error)
      await attachmentLifecycle?.rollback()
      await output.write(ndjsonLine({ type: 'error' }))
      onFinished?.()
    }
  )
}

export function streamChatRequestError(c: Context, error: unknown) {
  console.error('[CONTROLLER_ERROR]', error)
  return stream(c, async (output) => {
    await output.write(ndjsonLine({ type: 'error' }))
  })
}
