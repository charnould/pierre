import { cancelNdjsonStream, runNdjsonStream } from '@/shared/lib/ndjson-stream'

import type { ChatTransport } from './chat-transport'

export function createIpcChatTransport(url: string): ChatTransport {
  return {
    async stream({ configId, convId, message, files, history }, onEvent, signal) {
      const requestId = crypto.randomUUID()
      function abort() {
        return cancelNdjsonStream(requestId)
      }
      signal.addEventListener('abort', abort)
      try {
        const { ok, cancelled } = await runNdjsonStream({
          requestId,
          start: (id) =>
            window.api.startStream({
              requestId: id,
              url,
              config: configId,
              message,
              conv_id: convId,
              files,
              history
            }),
          isCancelled: () => signal.aborted,
          onEvent
        })
        if (cancelled || signal.aborted) throw new DOMException('Aborted', 'AbortError')
        if (!ok) throw new Error('Chat stream failed')
      } finally {
        signal.removeEventListener('abort', abort)
      }
    },
    submitQuestionnaire: ({ convId, requestId, responseSecret, answers }) =>
      window.api.postAiUiResponse({
        url,
        conv_id: convId,
        request_id: requestId,
        response_secret: responseSecret,
        answers
      })
  }
}
