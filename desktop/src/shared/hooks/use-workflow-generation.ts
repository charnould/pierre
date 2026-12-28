import { createAiStreamState, reduceAiStreamState } from '@pierre/shared/ai-stream-events'
import { useEffect, useEffectEvent, useRef, useState } from 'react'

import type { AgentWorkPart } from '@/shared/components/agent-work-trace'
import {
  applyAgentWorkStreamEvent,
  createAgentWorkStreamState
} from '@/shared/lib/agent-work-stream'
import { cancelNdjsonStream, runNdjsonStream } from '@/shared/lib/ndjson-stream'
import { createRafThrottle } from '@/shared/lib/raf-throttle'
import { releaseConversationVm } from '@/shared/lib/release-conversation-vm'

export type WorkflowGenerateParams = {
  url: string
  conv_id: string
  payload: string
  id_skill: string
  files: File[]
  captureReasoning?: boolean
}

export type WorkflowGenerationState = {
  output: string
  workParts: AgentWorkPart[]
  reasoningDuration?: number
  isStreaming: boolean
  isReasoningPhase: boolean
  errMsg: string
}

const EMPTY: WorkflowGenerationState = {
  output: '',
  workParts: [],
  isStreaming: false,
  isReasoningPhase: false,
  errMsg: ''
}

export function useWorkflowGeneration(options: { url?: string; captureReasoning?: boolean } = {}) {
  const { url, captureReasoning = true } = options
  const isGeneratingRef = useRef(false)
  const activeRequestIdRef = useRef<string | null>(null)
  const convId = useRef(crypto.randomUUID())
  const [state, setState] = useState<WorkflowGenerationState>(EMPTY)

  const releaseOnUnmount = useEffectEvent(() => {
    if (activeRequestIdRef.current) {
      cancelNdjsonStream(activeRequestIdRef.current)
      activeRequestIdRef.current = null
    }
    isGeneratingRef.current = false
    releaseConversationVm(url, convId.current)
  })

  useEffect(() => () => releaseOnUnmount(), [])

  function releaseCurrentVm() {
    return releaseConversationVm(url, convId.current)
  }

  function resetConvId() {
    releaseCurrentVm()
    convId.current = crypto.randomUUID()
  }

  function cancel() {
    if (activeRequestIdRef.current) {
      cancelNdjsonStream(activeRequestIdRef.current)
      activeRequestIdRef.current = null
    }
    isGeneratingRef.current = false
    setState((s) => ({ ...s, isStreaming: false, isReasoningPhase: false }))
  }

  function clearOutput() {
    return setState(EMPTY)
  }

  async function generate(params: WorkflowGenerateParams) {
    if (isGeneratingRef.current || !params.url) return { ok: false as const }
    releaseCurrentVm()
    convId.current = crypto.randomUUID()
    const shouldCaptureReasoning = params.captureReasoning ?? captureReasoning
    const requestId = crypto.randomUUID()
    activeRequestIdRef.current = requestId
    isGeneratingRef.current = true
    setState({ ...EMPTY, isStreaming: true, isReasoningPhase: true })

    const session = createAiStreamState()
    const workSession = createAgentWorkStreamState()
    const startedAt = performance.now()
    let reasoningEndedAt: number | null = null
    let attachmentError = ''

    const streamThrottle = createRafThrottle(() => {
      const output = session.text.trim()
      const isReasoningPhase = !output
        ? true
        : shouldCaptureReasoning && session.toolCallsSeen === 0 && session.thinking.length > 0
      setState((s) => ({
        ...s,
        output,
        workParts: [...workSession.parts],
        isReasoningPhase
      }))
    })

    const { ok, cancelled } = await runNdjsonStream({
      requestId,
      start: async (activeRequestId) => {
        try {
          return await window.api.generateAnswer({
            ...params,
            conv_id: convId.current,
            requestId: activeRequestId
          })
        } catch (error) {
          attachmentError =
            error instanceof Error &&
            error.message === "Impossible de lire l'une des pièces jointes."
              ? error.message
              : ''
          throw error
        }
      },
      isCancelled: () => !isGeneratingRef.current,
      onEvent: (event) => {
        if (event.type === 'error') {
          setState((s) => ({ ...s, errMsg: 'Erreur de génération.' }))
          return
        }
        const isThinking =
          event.type === 'thinking_start' ||
          event.type === 'thinking_delta' ||
          event.type === 'thinking_end'
        if (shouldCaptureReasoning || !isThinking) {
          reduceAiStreamState(
            session,
            !shouldCaptureReasoning && event.type === 'message_end'
              ? {
                  ...event,
                  message: {
                    ...event.message,
                    content: event.message.content.filter((part) => part.type !== 'thinking')
                  }
                }
              : event
          )
        }
        applyAgentWorkStreamEvent(workSession, event, shouldCaptureReasoning)
        if (event.type === 'thinking_start' || event.type === 'thinking_delta') {
          reasoningEndedAt = null
        } else if (
          reasoningEndedAt === null &&
          event.type === 'text_delta' &&
          workSession.parts.some((part) => part.type === 'thinking')
        ) {
          reasoningEndedAt = performance.now()
        }
        if (
          event.type !== 'thinking_start' &&
          event.type !== 'text_start' &&
          event.type !== 'extension_ui_request'
        ) {
          streamThrottle.schedule()
        }
      }
    })

    streamThrottle.flushNow()
    const isCurrent = activeRequestIdRef.current === requestId
    if (isCurrent) {
      activeRequestIdRef.current = null
      isGeneratingRef.current = false
    }

    if (cancelled || !isCurrent) return { ok: false as const, cancelled: true }
    if (!ok) {
      setState((s) => ({
        ...s,
        errMsg: attachmentError || 'Erreur de génération.',
        isStreaming: false,
        isReasoningPhase: false
      }))
      return { ok: false as const }
    }

    const output = session.text.trim()
    const reasoningDuration = Math.round(
      ((reasoningEndedAt ?? performance.now()) - startedAt) / 1000
    )
    setState({
      output,
      workParts: [...workSession.parts],
      reasoningDuration: workSession.parts.some((part) => part.type === 'thinking')
        ? reasoningDuration
        : undefined,
      isStreaming: false,
      isReasoningPhase: false,
      errMsg: ''
    })
    return {
      ok: true as const,
      output,
      reasoning: session.thinking,
      generated_duration_ms: Math.round(performance.now() - startedAt)
    }
  }

  return { state, convId, generate, cancel, clearOutput, resetConvId }
}
