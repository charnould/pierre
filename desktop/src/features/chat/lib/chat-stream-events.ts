import {
  type AiMessageContent,
  type AiStreamEvent,
  createAiStreamState,
  reduceAiStreamState
} from '@pierre/shared/ai-stream-events'

import type { ChatMessagePart, ChatToolPart, Message } from '@/features/chat/lib/chat-session-types'

export type StreamEventResult = {
  messages: Message[]
  reasoningEndedAt: number | null
}

function sortParts(parts: ChatMessagePart[]) {
  return parts.toSorted((a, b) => a.contentIndex - b.contentIndex)
}
function maxIndex(parts: ChatMessagePart[]) {
  return parts.reduce((m, p) => Math.max(m, p.contentIndex), -1)
}
function updateLast(messages: Message[], fn: (last: Message) => Message) {
  const last = messages.at(-1)
  return last?.role === 'assistant' ? [...messages.slice(0, -1), fn(last)] : messages
}
function startSegment(m: Message): Message {
  return m.segmentFinalized
    ? { ...m, contentBase: maxIndex(m.parts) + 1, segmentFinalized: false }
    : m
}

function patchTool(
  m: Message,
  idx: number,
  contentIndex: number,
  patch: Partial<ChatToolPart>,
  defaultStatus: ChatToolPart['status'] = 'running'
): Message {
  const prev = idx >= 0 && m.parts[idx]?.type === 'tool' ? m.parts[idx] : undefined
  const next: ChatToolPart = {
    type: 'tool',
    status: defaultStatus,
    ...prev,
    ...patch,
    contentIndex
  }
  const parts = [...m.parts]
  if (idx >= 0) parts[idx] = next
  else parts.push(next)
  return { ...m, parts: sortParts(parts) }
}

function applyCanonical(message: Message, event: AiStreamEvent): Message {
  const cur = startSegment(message)
  const base = cur.contentBase ?? 0
  const initial = cur.parts.flatMap((p): [number, AiMessageContent][] => {
    if (p.contentIndex < base) return []
    const i = p.contentIndex - base
    if (p.type === 'text') return [[i, { type: 'text', text: p.text }]]
    if (p.type === 'thinking') return [[i, { type: 'thinking', thinking: p.thinking }]]
    return p.toolCallId && p.name
      ? [
          [
            i,
            {
              type: 'toolCall',
              id: p.toolCallId,
              name: p.name,
              arguments: p.arguments
            }
          ]
        ]
      : []
  })
  const parts = [
    ...reduceAiStreamState(createAiStreamState(initial), event).contentByIndex.entries()
  ].map(([i, p]): ChatMessagePart => {
    const contentIndex = base + i
    if (p.type === 'text') return { type: 'text', contentIndex, text: p.text }
    if (p.type === 'thinking') return { type: 'thinking', contentIndex, thinking: p.thinking }
    const prev = cur.parts.find(
      (x): x is ChatToolPart => x.type === 'tool' && x.toolCallId === p.id
    )
    return {
      type: 'tool',
      contentIndex,
      toolCallId: p.id,
      name: p.name,
      arguments: p.arguments,
      status: prev?.status ?? 'running',
      ...(prev && 'output' in prev ? { output: prev.output } : {})
    }
  })
  return {
    ...cur,
    parts: sortParts([...cur.parts.filter((p) => p.contentIndex < base), ...parts]),
    ...(event.type === 'message_end' && { segmentFinalized: true })
  }
}

export function applyChatStreamEvent(
  messages: Message[],
  event: AiStreamEvent,
  reasoningEndedAt: number | null
): StreamEventResult {
  if (
    event.type === 'toolcall_delta' ||
    event.type === 'extension_ui_request' ||
    event.type === 'attachment_uploads_ready' ||
    event.type === 'stream_end' ||
    event.type === 'error'
  ) {
    return { messages, reasoningEndedAt }
  }
  function apply(fn: (last: Message) => Message) {
    return {
      messages: updateLast(messages, fn),
      reasoningEndedAt
    }
  }
  if (event.type === 'toolcall_start' || event.type === 'toolcall_end') {
    return apply((last) => {
      const m = event.type === 'toolcall_start' ? startSegment(last) : last
      const ci = (m.contentBase ?? 0) + event.contentIndex
      const idx = m.parts.findIndex((p) => p.contentIndex === ci)
      return event.type === 'toolcall_start'
        ? patchTool(
            m,
            idx,
            ci,
            { toolCallId: event.toolCallId, name: event.toolName },
            'input-streaming'
          )
        : patchTool(m, idx, ci, {
            toolCallId: event.toolCall.id,
            name: event.toolCall.name,
            arguments: event.toolCall.arguments
          })
    })
  }
  if (
    event.type === 'tool_execution_start' ||
    event.type === 'tool_execution_update' ||
    event.type === 'tool_execution_end'
  ) {
    return apply((last) => {
      const idx = last.parts.findIndex(
        (p) => p.type === 'tool' && p.toolCallId === event.toolCallId
      )
      const existing = idx >= 0 ? last.parts[idx] : undefined
      const ci = existing ? existing.contentIndex : maxIndex(last.parts) + 1
      const patch: Partial<ChatToolPart> =
        event.type === 'tool_execution_end'
          ? {
              toolCallId: event.toolCallId,
              name: event.toolName,
              status: event.isError ? 'error' : 'success',
              output: event.result
            }
          : {
              toolCallId: event.toolCallId,
              name: event.toolName,
              arguments: event.args,
              status: 'running',
              ...(event.type === 'tool_execution_update' && {
                output: event.partialResult
              })
            }
      return patchTool(last, idx, ci, patch)
    })
  }
  let endedAt =
    event.type === 'thinking_start' || event.type === 'thinking_delta' ? null : reasoningEndedAt
  return {
    messages: updateLast(messages, (last) => {
      if (event.type === 'text_delta' && last.parts.some((p) => p.type === 'thinking'))
        endedAt ??= Date.now()
      return applyCanonical(last, event)
    }),
    reasoningEndedAt: endedAt
  }
}

export function sealReasoningDuration(
  messages: Message[],
  reasoningStart: number,
  reasoningEndedAt: number | null,
  alreadySealed: boolean
): Message[] {
  if (alreadySealed) return messages
  const reasoningDuration = Math.round(((reasoningEndedAt ?? Date.now()) - reasoningStart) / 1000)
  return updateLast(messages, (last) => ({
    ...last,
    reasoningDuration,
    segmentFinalized: true
  }))
}
