import { CHAT_HISTORY_MAX_TURNS, CHAT_TURN_MAX_CHARS, type ChatTurn } from '@pierre/shared/chat'

import type { ChatAttachment, Message } from '@/features/chat/lib/chat-session-types'
export type RegeneratePayload = {
  text: string
  attachments: ChatAttachment[]
  files: File[]
}
export function messageText(message: Message, separator: string): string {
  return message.parts
    .filter((p) => p.type === 'text')
    .map((p) => p.text)
    .join(separator)
}
/** Les derniers tours, en texte seul : ni raisonnement, ni outils, ni fichiers. */
export function chatHistory(messages: Message[]): ChatTurn[] {
  return messages.slice(-CHAT_HISTORY_MAX_TURNS).flatMap((message) => {
    const text = messageText(message, '\n\n').trim().slice(0, CHAT_TURN_MAX_CHARS)
    return text ? [{ role: message.role, text }] : []
  })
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
    text: messageText(u, ''),
    attachments: u.attachments ?? [],
    files: u.attachmentsPersisted ? [] : (u.attachmentFiles ?? [])
  }
}
