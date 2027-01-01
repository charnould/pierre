import { parseAiStreamLine } from '@pierre/shared/ai-stream-events'

import { createNdjsonLineBuffer } from '@/shared/lib/ndjson-stream'

import type { ChatTransport } from './chat-transport'

export function createHttpChatTransport(): ChatTransport {
  return {
    async stream({ configId, convId, message, files }, onEvent, signal) {
      const form = new FormData()
      for (const [k, v] of Object.entries({
        configId,
        message,
        conversationId: convId
      }))
        form.set(k, v)
      for (const file of files) form.append('files', file)
      const res = await fetch('/chat', { method: 'POST', body: form, signal })
      if (!res.ok || !res.body) throw new Error('Chat stream failed')
      const reader = res.body.getReader()
      const decoder = new TextDecoder('utf-8')
      const buf = createNdjsonLineBuffer((line) => {
        const event = parseAiStreamLine(line)
        if (event) onEvent(event)
      })
      try {
        for (let chunk = await reader.read(); !chunk.done; chunk = await reader.read()) {
          if (chunk.value) buf.push(decoder.decode(chunk.value, { stream: true }))
        }
        buf.push(decoder.decode())
        buf.flush()
      } catch (error) {
        buf.clear()
        throw error
      }
    },
    async submitQuestionnaire({ convId, requestId, responseSecret, answers }) {
      const res = await fetch('/chat/responses', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          conversationId: convId,
          requestId,
          responseSecret,
          answers
        })
      })
      return res.ok
    }
  }
}
