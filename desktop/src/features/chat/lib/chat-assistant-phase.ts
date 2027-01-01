import type { ChatStatus } from '@/features/chat/lib/chat-session-types'

export type AssistantPhase = 'error' | 'stopped' | 'pending' | 'complete'

export function resolveAssistantPhase(
  isLast: boolean,
  status: ChatStatus,
  hasContent: boolean
): AssistantPhase {
  return !isLast
    ? 'complete'
    : status === 'stopped' || status === 'error'
      ? status
      : !hasContent && (status === 'submitted' || status === 'streaming')
        ? 'pending'
        : 'complete'
}
