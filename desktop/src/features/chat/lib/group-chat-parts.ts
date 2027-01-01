import { dropTextBeforeLastTool } from '@pierre/shared/ai-stream-events'

import type {
  ChatMessagePart,
  ChatTextPart,
  ChatThinkingPart,
  ChatToolPart
} from '@/features/chat/lib/chat-session-types'

export type ChatRenderGroup =
  | { type: 'text'; part: ChatTextPart }
  | { type: 'work'; parts: Array<ChatThinkingPart | ChatToolPart> }

export function groupChatParts(parts: ChatMessagePart[]): ChatRenderGroup[] {
  const groups: ChatRenderGroup[] = []
  for (const part of dropTextBeforeLastTool(parts)) {
    const prev = groups.at(-1)
    if (part.type === 'text') groups.push({ type: 'text', part })
    else if (prev?.type === 'work') prev.parts.push(part)
    else groups.push({ type: 'work', parts: [part] })
  }
  return groups
}
