import type { AskUserQuestion } from '@pierre/shared/ai-stream-events'

export type ChatTextPart = { type: 'text'; contentIndex: number; text: string }
export type ChatThinkingPart = {
  type: 'thinking'
  contentIndex: number
  thinking: string
}
export type ChatToolPart = {
  type: 'tool'
  contentIndex: number
  toolCallId?: string
  name?: string
  arguments?: unknown
  status: 'input-streaming' | 'running' | 'success' | 'error'
  output?: unknown
}
export type ChatMessagePart = ChatTextPart | ChatThinkingPart | ChatToolPart
export type ChatAttachment = { name: string; type: string; size: number }
export type ChatStatus = 'ready' | 'submitted' | 'streaming' | 'error' | 'stopped'
export type ChatConfig = {
  convId: string
  configId: string
}

export type Message = {
  id: string
  role: 'user' | 'assistant'
  parts: ChatMessagePart[]
  attachments?: ChatAttachment[]
  attachmentFiles?: File[]
  attachmentsPersisted?: boolean
  reasoningDuration?: number
  contentBase?: number
  segmentFinalized?: boolean
}

export type PendingQuestionnaire = {
  requestId: string
  toolCallId: string
  responseSecret: string
  questions: AskUserQuestion[]
}

export function isChatGenerating(status: ChatStatus) {
  return status === 'submitted' || status === 'streaming'
}
