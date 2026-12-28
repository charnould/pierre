import type { ChatAttachment, Message } from '@/features/chat/lib/chat-session-types'
export type RegeneratePayload = {
  text: string
  attachments: ChatAttachment[]
  files: File[]
}
export function findLastUserMessage(messages: Message[]) {
  return messages.findLast((m) => m.role === 'user')
}
export function truncateAfterLastUserMessage(messages: Message[]) {
  const idx = messages.findLastIndex((m) => m.role === 'user')
  return idx >= 0 ? messages.slice(0, idx) : messages
}
export function buildRegeneratePayload(messages: Message[]): RegeneratePayload | null {
  const u = findLastUserMessage(messages)
  if (!u) return null
  return {
    text: u.parts
      .filter((p) => p.type === 'text')
      .map((p) => p.text)
      .join(''),
    attachments: u.attachments ?? [],
    files: u.attachmentsPersisted ? [] : (u.attachmentFiles ?? [])
  }
}
