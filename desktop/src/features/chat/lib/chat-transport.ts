import type { AiStreamEvent } from '@pierre/shared/ai-stream-events'

type ChatStreamRequest = {
  configId: string
  convId: string
  message: string
  files: File[]
}
type ChatQuestionnaireRequest = {
  convId: string
  requestId: string
  responseSecret: string
  answers: Array<{ question: string; answer: string }>
}
export type ChatTransport = {
  stream: (
    req: ChatStreamRequest,
    onEvent: (e: AiStreamEvent) => void,
    signal: AbortSignal
  ) => Promise<void>
  submitQuestionnaire: (req: ChatQuestionnaireRequest) => Promise<boolean>
}
