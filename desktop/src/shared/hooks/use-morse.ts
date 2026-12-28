import { type Recording, startRecording } from '@pierre/shared/audio-recorder'
import { createContext, type RefObject, use, useEffect, useMemo, useState } from 'react'

import { insertIntoTextarea } from '@/shared/lib/insert-into-textarea'

export type MorsePhase = 'idle' | 'recording' | 'transcribing'

export type MorseState = {
  enabled: boolean
  phase: MorsePhase
  target: HTMLTextAreaElement | null
  subscribeLevel: (listener: () => void) => () => void
  getLevel: () => number
  toggle: (field: HTMLTextAreaElement | null) => void
  cancel: () => void
}

export const MorseContext = createContext<MorseState | null>(null)

export function useMorseOptional(): MorseState | null {
  return use(MorseContext)
}

export type MorseControllerOptions = {
  enabled: boolean
  deviceId?: string
  beforeStart?: () => Promise<boolean> | boolean
  transcribe: (pcm: Uint8Array) => Promise<string | null>
  onError: (message: string | null) => void
  tooShortMessage?: string
  micErrorMessage?: string
  transcribeErrorMessage?: string
}

export type MorseController = {
  value: MorseState
  phaseRef: RefObject<MorsePhase>
  start: (field: HTMLTextAreaElement) => Promise<void>
  finish: () => Promise<void>
  cancel: () => void
}

function createMorseSession(
  initialOptions: MorseControllerOptions,
  setPhase: (next: MorsePhase) => void,
  setTarget: (next: HTMLTextAreaElement | null) => void
) {
  let opts = initialOptions
  const phaseRef: RefObject<MorsePhase> = { current: 'idle' }
  let recording: Recording | null = null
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
  function setPhaseNow(next: MorsePhase) {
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
          : (opts.transcribeErrorMessage ?? 'La transcription MORSE a échoué.')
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
      const rec = await startRecording(opts.deviceId ?? 'default')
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
    setOptions: (next: MorseControllerOptions) => {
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

export function useMorseController(options: MorseControllerOptions): MorseController {
  const [phase, setPhase] = useState<MorsePhase>('idle')
  const [target, setTarget] = useState<HTMLTextAreaElement | null>(null)
  const [session] = useState(() => createMorseSession(options, setPhase, setTarget))

  useEffect(() => {
    session.setOptions(options)
  })
  useEffect(() => () => session.dispose(), [session])
  useEffect(() => {
    if (phase !== 'recording') return
    const timer = window.setInterval(session.pollLevel, 65)
    return () => window.clearInterval(timer)
  }, [phase, session])

  const value = useMemo<MorseState>(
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
