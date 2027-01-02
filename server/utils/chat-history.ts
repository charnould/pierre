import { z } from 'zod'

import { CHAT_HISTORY_MAX_TURNS, CHAT_TURN_MAX_CHARS, type ChatTurn } from '../../shared/chat'

export const TurnTextSchema = z.string().trim().min(1).max(CHAT_TURN_MAX_CHARS)

export const ChatHistorySchema = z
  .array(z.object({ role: z.enum(['user', 'assistant']), text: TurnTextSchema }).strict())
  .max(CHAT_HISTORY_MAX_TURNS)
  .default([])

/** Champ multipart `history` de POST /chat : du JSON, ou rien. `null` s’il est invalide. */
export function parseHistoryField(field: FormDataEntryValue | null): ChatTurn[] | null {
  if (field === null) return []
  if (typeof field !== 'string') return null
  try {
    return ChatHistorySchema.parse(JSON.parse(field))
  } catch {
    return null
  }
}
