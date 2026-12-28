import { type DictationRecording, startDictationRecording } from '@pierre/shared/audio-recorder'
import { type RefObject, useEffect, useMemo, useState } from 'react'

import { insertIntoTextarea } from '@/shared/lib/insert-into-textarea'
import type { DictationPhase, VoiceDictation } from '@/shared/lib/voice-dictation-context'

export type VoiceDictationControllerOptions = {
  enabled: boolean
  deviceId?: string
  beforeStart?: () => Promise<boolean> | boolean
  transcribe: (pcm: Uint8Array) => Promise<string | null>
  onError: (message: string | null) => void
  tooShortMessage?: string
  micErrorMessage?: string
  transcribeErrorMessage?: string
}

export type VoiceDictationController = {
  value: VoiceDictation
  phaseRef: RefObject<DictationPhase>
  start: (field: HTMLTextAreaElement) => Promise<void>
  finish: () => Promise<void>
  cancel: () => void
}

function createDictationSession(
  initialOptions: VoiceDictationControllerOptions,
  setPhase: (next: DictationPhase) => void,
  setTarget: (next: HTMLTextAreaElement | null) => void
) {
  let opts = initialOptions
  const phaseRef: RefObject<DictationPhase> = { current: 'idle' }
  let recording: DictationRecording | null = null
  let target: HTMLTextAreaElement | null = null
  let level = 0
  let starting = false
  let token = 0
  const listeners = new Set<() => void>()

  function setLevel(next: number) {
    if (level === next) return
    level = next
    listeners.forEach((fn) => fn())
  }
  function setPhaseNow(next: DictationPhase) {
    phaseRef.current = next
    setPhase(next)
  }
  function reset() {
    recording = null
    target = null
    setTarget(null)
    setLevel(0)
    setPhaseNow('idle')
  }
  function cancel() {
    token += 1
    starting = false
    recording?.cancel()
    reset()
  }
  async function finish() {
    const rec = recording
    const field = target
    if (!rec || !field) return reset()
    const current = token
    recording = null
    setPhaseNow('transcribing')
    setLevel(0)
    try {
      const pcm = await rec.stop()
      if (current !== token) return
      if (!pcm) return opts.tooShortMessage ? opts.onError(opts.tooShortMessage) : undefined
      const text = await opts.transcribe(pcm)
      if (current !== token) return
      opts.onError(null)
      if (text?.trim()) insertIntoTextarea(field, text)
    } catch (error) {
      if (current !== token) return
      opts.onError(
        error instanceof Error && error.message
          ? error.message
          : (opts.transcribeErrorMessage ?? 'La transcription a échoué.')
      )
    } finally {
      if (current === token) reset()
    }
  }
  async function start(field: HTMLTextAreaElement) {
    if (!opts.enabled || starting || phaseRef.current !== 'idle') return
    const current = ++token
    starting = true
    opts.onError(null)
    try {
      if (opts.beforeStart && (!(await opts.beforeStart()) || current !== token)) return
      const rec = await startDictationRecording(opts.deviceId ?? 'default')
      if (current !== token) return rec.cancel()
      recording = rec
      target = field
      setTarget(field)
      setPhaseNow('recording')
    } catch {
      if (current === token) {
        reset()
        opts.onError(opts.micErrorMessage ?? 'Impossible d’accéder au microphone.')
      }
    } finally {
      if (current === token) starting = false
    }
  }
  function toggle(field: HTMLTextAreaElement | null) {
    if (!opts.enabled || !field || phaseRef.current === 'transcribing') return
    if (phaseRef.current === 'recording') {
      if (target === field) return void finish()
      cancel()
    }
    void start(field)
  }

  return {
    phaseRef,
    setOptions: (next: VoiceDictationControllerOptions) => {
      opts = next
    },
    pollLevel: () => setLevel(recording?.level() ?? 0),
    dispose: () => {
      token += 1
      recording?.cancel()
    },
    subscribeLevel: (fn: () => void) => {
      listeners.add(fn)
      return () => listeners.delete(fn)
    },
    getLevel: () => level,
    start,
    finish,
    cancel,
    toggle
  }
}

export function useVoiceDictationController(
  options: VoiceDictationControllerOptions
): VoiceDictationController {
  const [phase, setPhase] = useState<DictationPhase>('idle')
  const [target, setTarget] = useState<HTMLTextAreaElement | null>(null)
  const [session] = useState(() => createDictationSession(options, setPhase, setTarget))

  useEffect(() => {
    session.setOptions(options)
  })
  useEffect(() => () => session.dispose(), [session])
  useEffect(() => {
    if (phase !== 'recording') return
    const timer = window.setInterval(session.pollLevel, 65)
    return () => window.clearInterval(timer)
  }, [phase, session])

  const value = useMemo<VoiceDictation>(
    () => ({
      enabled: options.enabled,
      phase,
      target,
      subscribeLevel: session.subscribeLevel,
      getLevel: session.getLevel,
      toggle: session.toggle,
      cancel: session.cancel
    }),
    [options.enabled, phase, session, target]
  )
  return {
    value,
    phaseRef: session.phaseRef,
    start: session.start,
    finish: session.finish,
    cancel: session.cancel
  }
}
