import type { AiStreamEvent } from '@pierre/shared/ai-stream-events'

import type { AgentToolPart, AgentWorkPart } from '@/shared/components/agent-work-trace'

export type AgentWorkStreamState = {
  parts: AgentWorkPart[]
  contentBase: number
  segmentFinalized: boolean
}

export function createAgentWorkStreamState(): AgentWorkStreamState {
  return {
    parts: [],
    contentBase: 0,
    segmentFinalized: false
  }
}

function maxContentIndex(parts: AgentWorkPart[]) {
  return parts.reduce((m, p) => Math.max(m, p.contentIndex), -1)
}

function startSegment(state: AgentWorkStreamState) {
  if (!state.segmentFinalized) return
  state.contentBase = maxContentIndex(state.parts) + 1
  state.segmentFinalized = false
}

function upsertPart(
  state: AgentWorkStreamState,
  index: number,
  build: (prev?: AgentWorkPart) => AgentWorkPart
) {
  const abs = state.contentBase + index
  const i = state.parts.findIndex((p) => p.contentIndex === abs)
  const next = {
    ...build(i >= 0 ? state.parts[i] : undefined),
    contentIndex: abs
  }
  if (i >= 0) state.parts[i] = next
  else state.parts.push(next)
  state.parts.sort((a, b) => a.contentIndex - b.contentIndex)
}

export function applyAgentWorkStreamEvent(
  state: AgentWorkStreamState,
  event: AiStreamEvent,
  captureReasoning: boolean
) {
  switch (event.type) {
    case 'text_start':
    case 'text_delta':
    case 'text_end':
      return startSegment(state)
    case 'thinking_start':
    case 'thinking_delta':
    case 'thinking_end': {
      if (!captureReasoning) return
      startSegment(state)
      const text =
        event.type === 'thinking_start'
          ? ''
          : event.type === 'thinking_delta'
            ? event.delta
            : event.content
      return upsertPart(state, event.contentIndex, (prev) => ({
        type: 'thinking',
        contentIndex: 0,
        thinking:
          event.type === 'thinking_delta' && prev?.type === 'thinking'
            ? prev.thinking + event.delta
            : text
      }))
    }
    case 'toolcall_start':
    case 'toolcall_end': {
      startSegment(state)
      const isEnd = event.type === 'toolcall_end'
      return upsertPart(state, event.contentIndex, (prev) => ({
        type: 'tool',
        contentIndex: 0,
        toolCallId: isEnd ? event.toolCall.id : event.toolCallId,
        name: isEnd ? event.toolCall.name : event.toolName,
        ...(isEnd ? { arguments: event.toolCall.arguments } : {}),
        status: prev?.type === 'tool' ? prev.status : isEnd ? 'running' : 'input-streaming'
      }))
    }
    case 'tool_execution_start':
    case 'tool_execution_update':
    case 'tool_execution_end': {
      const status: AgentToolPart['status'] =
        event.type === 'tool_execution_end' ? (event.isError ? 'error' : 'success') : 'running'
      const patch = {
        name: event.toolName,
        ...('args' in event && { arguments: event.args }),
        status,
        ...('partialResult' in event
          ? { output: event.partialResult }
          : 'result' in event
            ? { output: event.result }
            : {})
      }
      const i = state.parts.findIndex((p) => p.type === 'tool' && p.toolCallId === event.toolCallId)
      if (i < 0) {
        state.parts.push({
          type: 'tool',
          contentIndex: maxContentIndex(state.parts) + 1,
          toolCallId: event.toolCallId,
          ...patch
        })
      } else {
        state.parts[i] = { ...(state.parts[i] as AgentToolPart), ...patch }
      }
      state.parts.sort((a, b) => a.contentIndex - b.contentIndex)
      return
    }
    case 'message_end': {
      const prevTools = new Map(
        state.parts
          .filter((p): p is AgentToolPart => p.type === 'tool' && !!p.toolCallId)
          .map((p) => [p.toolCallId!, p])
      )
      const current = event.message.content.flatMap<AgentWorkPart>((part, idx) => {
        const contentIndex = state.contentBase + idx
        if (part.type === 'thinking')
          return captureReasoning
            ? [{ type: 'thinking', contentIndex, thinking: part.thinking }]
            : []
        if (part.type !== 'toolCall') return []
        const prev = prevTools.get(part.id)
        return [
          {
            type: 'tool',
            contentIndex,
            toolCallId: part.id,
            name: part.name,
            arguments: part.arguments,
            status: prev?.status ?? 'running',
            ...(prev?.output !== undefined && { output: prev.output })
          }
        ]
      })
      state.parts = [
        ...state.parts.filter((p) => p.contentIndex < state.contentBase),
        ...current
      ].toSorted((a, b) => a.contentIndex - b.contentIndex)
      state.segmentFinalized = true
      return
    }
    case 'toolcall_delta':
    case 'extension_ui_request':
    case 'attachment_uploads_ready':
    case 'stream_end':
    case 'error':
      return
  }
}
