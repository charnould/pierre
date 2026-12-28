import { useCallback, useEffect, useRef, useState } from 'react'

import {
  buildRegeneratePayload,
  truncateAfterLastUserMessage
} from '@/features/chat/lib/chat-session-messages'
import type {
  ChatAttachment,
  ChatConfig,
  ChatStatus,
  Message,
  PendingQuestionnaire
} from '@/features/chat/lib/chat-session-types'
import { applyChatStreamEvent, sealReasoningDuration } from '@/features/chat/lib/chat-stream-events'
import type { ChatTransport } from '@/features/chat/lib/chat-transport'
import { createRafThrottle } from '@/shared/lib/raf-throttle'

const STATUS_TEXT: Record<ChatStatus, string> = {
  ready: '',
  submitted: 'Envoi du message',
  streaming: 'Réponse en cours',
  error: 'La réponse a échoué',
  stopped: 'Réponse interrompue'
}
function markPersisted(messages: Message[], id: string) {
  return messages.map((m) =>
    m.id === id ? { ...m, attachmentFiles: undefined, attachmentsPersisted: true } : m
  )
}

export function useChatSession(config: ChatConfig, transport: ChatTransport) {
  const [messages, setMessages] = useState<Message[]>([])
  const [status, setStatus] = useState<ChatStatus>('ready')
  const [quiz, setQuiz] = useState<{
    pending: PendingQuestionnaire | null
    error: string | null
  }>({
    pending: null,
    error: null
  })
  const [attachmentUsage, setAttachmentUsage] = useState({
    files: 0,
    bytes: 0
  })
  const messagesRef = useRef<Message[]>([])
  const runRef = useRef({
    active: false,
    stopped: false,
    abort: null as AbortController | null,
    throttle: null as ReturnType<typeof createRafThrottle> | null
  })

  const syncMessages = useCallback((next: Message[]) => {
    messagesRef.current = next
    setMessages(next)
  }, [])

  const finalizeStream = useCallback((flush: boolean, abort: boolean, nextStatus?: ChatStatus) => {
    const r = runRef.current
    if (flush) r.throttle?.flushNow()
    else r.throttle?.cancel()
    r.throttle = null
    if (abort) r.abort?.abort()
    r.abort = null
    r.active = false
    if (nextStatus) setStatus(nextStatus)
  }, [])
  useEffect(() => () => finalizeStream(false, true), [finalizeStream])

  const clearMessages = useCallback(() => {
    finalizeStream(false, true, 'ready')
    syncMessages([])
    setQuiz({ pending: null, error: null })
    setAttachmentUsage({ files: 0, bytes: 0 })
    runRef.current.stopped = false
  }, [finalizeStream, syncMessages])

  const sendMessage = useCallback(
    async (
      text: string,
      options: { files?: File[]; reusedAttachments?: ChatAttachment[] } = {}
    ) => {
      const files = [...(options.files ?? [])]
      const reused = options.reusedAttachments ?? []
      const trimmed = text.trim()
      if ((!trimmed && !files.length && !reused.length) || runRef.current.active) return

      const attachments = files.length
        ? files.map(({ name, type, size }) => ({ name, type, size }))
        : reused
      const userMsg: Message = {
        id: crypto.randomUUID(),
        role: 'user',
        parts: [{ type: 'text', contentIndex: 0, text: trimmed }],
        ...(attachments.length > 0 && {
          attachments,
          ...(files.length ? { attachmentFiles: files } : { attachmentsPersisted: true })
        })
      }
      const initial: Message[] = [
        ...messagesRef.current,
        userMsg,
        { id: crypto.randomUUID(), role: 'assistant', parts: [] }
      ]
      syncMessages(initial)
      setStatus('submitted')

      const reasoningStart = Date.now()
      let state = {
        messages: initial,
        reasoningEndedAt: null as number | null
      }
      const abort = new AbortController()
      const throttle = createRafThrottle(() => {
        if (runRef.current.abort === abort) syncMessages(state.messages)
      }, 24)
      runRef.current = { active: true, stopped: false, abort, throttle }
      let usageAck = false
      let failed = false

      try {
        await transport.stream(
          { ...config, message: trimmed, files },
          (event) => {
            if (runRef.current.abort !== abort) return
            if (event.type === 'attachment_uploads_ready' && files.length) {
              usageAck = true
              if (event.files !== undefined && event.bytes !== undefined)
                setAttachmentUsage({ files: event.files, bytes: event.bytes })
              state.messages = markPersisted(state.messages, userMsg.id)
            }
            if (event.type !== 'error') setStatus('streaming')
            if (event.type === 'extension_ui_request') {
              const { requestId, toolCallId, responseSecret, questions } = event
              setQuiz({
                pending: { requestId, toolCallId, responseSecret, questions },
                error: null
              })
            }
            state = applyChatStreamEvent(state.messages, event, state.reasoningEndedAt)
            if (event.type === 'text_delta' || event.type === 'thinking_delta') throttle.schedule()
            else if (event.type !== 'extension_ui_request') throttle.flushNow()
            if (event.type === 'error') setStatus('error')
          },
          abort.signal
        )
      } catch (error) {
        if (runRef.current.abort !== abort) return
        if (
          !runRef.current.stopped &&
          !(error instanceof DOMException && error.name === 'AbortError')
        ) {
          console.error('[useChatSession] Stream failed', error)
          failed = true
        }
      }

      if (runRef.current.abort !== abort) return
      if (failed || runRef.current.stopped || abort.signal.aborted) {
        runRef.current.stopped = false
        finalizeStream(true, false, failed ? 'error' : 'stopped')
        return
      }
      setQuiz((q) => (q.pending ? { ...q, pending: null } : q))
      if (files.length) {
        if (!usageAck) {
          const bytes = files.reduce((s, f) => s + f.size, 0)
          setAttachmentUsage((u) => ({
            files: u.files + files.length,
            bytes: u.bytes + bytes
          }))
        }
        state.messages = markPersisted(state.messages, userMsg.id)
      }
      state.messages = sealReasoningDuration(
        state.messages,
        reasoningStart,
        state.reasoningEndedAt,
        false
      )
      throttle.flushNow()
      if (runRef.current.abort !== abort) return
      finalizeStream(false, false)
      setStatus((prev) => (prev === 'error' ? 'error' : 'ready'))
    },
    [config, finalizeStream, syncMessages, transport]
  )

  const stop = useCallback(() => {
    runRef.current.stopped = true
    setQuiz({ pending: null, error: null })
    finalizeStream(true, true, 'stopped')
  }, [finalizeStream])

  const resetAfterAbortedStop = useCallback(() => {
    const last = messagesRef.current.at(-1)
    if (last?.role === 'assistant' && !last.parts.length)
      syncMessages(messagesRef.current.slice(0, -1))
    setStatus('ready')
    runRef.current.stopped = false
  }, [syncMessages])

  const regenerate = useCallback(() => {
    const payload = buildRegeneratePayload(messagesRef.current)
    if (!payload) return
    syncMessages(truncateAfterLastUserMessage(messagesRef.current))
    void sendMessage(payload.text, {
      files: payload.files,
      reusedAttachments: payload.attachments
    })
  }, [sendMessage, syncMessages])

  const submitQuestionnaire = useCallback(
    async (answers: Array<{ question: string; answer: string }>) => {
      if (!quiz.pending) return false
      setQuiz((q) => ({ ...q, error: null }))
      try {
        const { requestId, responseSecret } = quiz.pending
        const ok = await transport.submitQuestionnaire({
          convId: config.convId,
          requestId,
          responseSecret,
          answers
        })
        if (ok) {
          setQuiz({ pending: null, error: null })
          return true
        }
      } catch (error) {
        console.error('[useChatSession] UI response failed', error)
      }
      setQuiz((q) => ({ ...q, error: "La réponse n'a pas pu être envoyée." }))
      return false
    },
    [config.convId, quiz.pending, transport]
  )

  return {
    messages,
    attachmentUsage,
    status,
    statusLiveRegion: (
      <div role="status" aria-live="polite" aria-atomic="true" className="sr-only">
        {STATUS_TEXT[status]}
      </div>
    ),
    sendMessage,
    stop,
    regenerate,
    pendingQuestionnaire: quiz.pending,
    questionnaireError: quiz.error,
    submitQuestionnaire,
    clearMessages,
    resetAfterAbortedStop
  }
}
