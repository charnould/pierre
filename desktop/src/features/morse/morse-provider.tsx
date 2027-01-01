import { type ReactNode, useEffect } from 'react'

import { serverApi } from '@/shared/api'
import { toast } from '@/shared/components/ui/toast'
import { MorseContext, useMorseController } from '@/shared/hooks/use-morse'
import type { Settings } from '@/shared/types/settings'

import { matchShortcut, parseShortcut, resolveMorseSettings } from './shortcut'

export function MorseProvider(p: { settings: Settings; children: ReactNode }) {
  const m = resolveMorseSettings(p.settings.morse)
  const { value, phaseRef, start, finish, cancel } = useMorseController({
    enabled: m.enabled,
    deviceId: m.deviceId,
    beforeStart: async () => {
      if (!p.settings.url)
        return (toast.add({ title: 'Connectez-vous pour utiliser MORSE.', type: 'error' }), false)
      await window.api?.requestMicrophoneAccess?.()
      return true
    },
    transcribe: async (pcm) => {
      if (!p.settings.url) return null
      const res = await serverApi.transcribeMorse({ url: p.settings.url, pcm })
      if (!res) throw new Error('La transcription MORSE a échoué.')
      if ('error' in res) throw new Error(res.error.message)
      return res.data.text
    },
    onError: (title) => title && toast.add({ title, type: 'error' }),
    micErrorMessage: 'Le microphone est inaccessible.',
    transcribeErrorMessage: 'La transcription MORSE a échoué.'
  })

  useEffect(() => {
    const chord = m.enabled ? parseShortcut(m.shortcut) : null
    if (!chord) return
    const activeChord = chord
    function onKey(e: KeyboardEvent) {
      const rec = phaseRef.current === 'recording'
      if (e.type === 'keyup') {
        if (m.pushToTalk && rec && e.code === activeChord.code) {
          e.preventDefault()
          void finish()
        }
        return
      }
      if (e.repeat) return
      if (e.key === 'Escape' && rec) return (e.preventDefault(), cancel())
      const el = document.activeElement
      if (!matchShortcut(e, activeChord) || (!(el instanceof HTMLTextAreaElement) && !rec)) return
      e.preventDefault()
      if (rec) {
        if (!m.pushToTalk) void finish()
      } else if (el instanceof HTMLTextAreaElement) void start(el)
    }
    window.addEventListener('keydown', onKey, true)
    window.addEventListener('keyup', onKey, true)
    return () => {
      window.removeEventListener('keydown', onKey, true)
      window.removeEventListener('keyup', onKey, true)
    }
  }, [cancel, finish, m.enabled, m.pushToTalk, m.shortcut, phaseRef, start])

  return <MorseContext value={value}>{p.children}</MorseContext>
}
