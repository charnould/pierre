export const TRACE_MODES = ['none', 'tools', 'collapsed', 'expanded'] as const

export type TraceMode = (typeof TRACE_MODES)[number]

/** Un tour de conversation renvoyé au serveur, en texte seul. */
export type ChatTurn = { role: 'user' | 'assistant'; text: string }

export const CHAT_HISTORY_MAX_TURNS = 20
export const CHAT_TURN_MAX_CHARS = 10_000

/** Corps de `POST /workflows`. */
export type WorkflowRequest = {
  conversationId: string
  skillId: string
  payload: Record<string, unknown>
  message?: string
  history?: ChatTurn[]
}

export type ChatBoot = {
  convId: string
  configId: string
  greetings: string[]
  disclaimer: string | null
  examples: string[]
  displayableConfigs: { id: string; display: string; isActive: boolean }[]
  trace: TraceMode
  attachments: boolean
  embed?: boolean
}

export function showsThinking(trace: TraceMode): boolean {
  return trace === 'collapsed' || trace === 'expanded'
}

export function showsTools(trace: TraceMode): boolean {
  return trace !== 'none'
}
