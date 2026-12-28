import { type AiStreamEvent, parseAiStreamLine } from '@pierre/shared/ai-stream-events'

import { warnRenderer } from './renderer-log'

export function createNdjsonLineBuffer(onLine: (line: string) => void) {
  let buffer = ''
  return {
    push(chunk: string) {
      buffer += chunk
      const lines = buffer.split('\n')
      buffer = lines.pop() ?? ''
      for (const line of lines) onLine(line)
    },
    flush() {
      if (buffer.trim()) onLine(buffer)
      buffer = ''
    },
    clear() {
      buffer = ''
    }
  }
}

export function cancelNdjsonStream(requestId: string): void {
  void window.api.cancelStream(requestId)
}

export async function runNdjsonStream({
  requestId,
  start,
  onEvent,
  isCancelled = () => false
}: {
  requestId: string
  start: (requestId: string) => Promise<boolean>
  onEvent: (event: AiStreamEvent) => void
  isCancelled?: () => boolean
}): Promise<{ ok: boolean; cancelled: boolean }> {
  const lineBuffer = createNdjsonLineBuffer((line) => {
    const event = parseAiStreamLine(line)
    if (event) onEvent(event)
  })
  const unsubscribe = window.api.onAiChunk(requestId, (chunk) => lineBuffer.push(chunk))
  try {
    const ok = await start(requestId)
    const cancelled = isCancelled()
    unsubscribe()
    if (cancelled) {
      lineBuffer.clear()
      return { ok: false, cancelled: true }
    }
    lineBuffer.flush()
    return { ok, cancelled: false }
  } catch (error) {
    warnRenderer('run-ndjson-stream', error)
    unsubscribe()
    lineBuffer.clear()
    return { ok: false, cancelled: isCancelled() }
  }
}
