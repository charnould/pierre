import { type ReactNode, useEffect } from 'react'

import { toast } from '@/shared/components/ui/toast'
import { useVoiceDictationController } from '@/shared/hooks/use-voice-dictation-controller'
import { VoiceDictationContext } from '@/shared/lib/voice-dictation-context'
import type { Settings } from '@/shared/types/settings'

import { matchShortcut, parseShortcut, resolveDictationSettings } from './lib/shortcut'

export function VoiceDictationProvider(p: { settings: Settings; children: ReactNode }) {
  const d = resolveDictationSettings(p.settings.dictation)
  const { value, phaseRef, start, finish, cancel } = useVoiceDictationController({
    enabled: d.enabled,
    deviceId: d.deviceId,
    beforeStart: async () => {
      if (!p.settings.url)
        return (toast.add({ title: 'Connectez-vous pour dicter.', type: 'error' }), false)
      await window.api?.requestMicrophoneAccess?.()
      return true
    },
    transcribe: async (pcm) =>
      p.settings.url && window.api?.transcribeDictation
        ? (await window.api.transcribeDictation({ url: p.settings.url, pcm })).text
        : null,
    onError: (title) => title && toast.add({ title, type: 'error' }),
    micErrorMessage: 'Le microphone est inaccessible.',
    transcribeErrorMessage: 'La transcription a échoué.'
  })

  useEffect(() => {
    const chord = d.enabled ? parseShortcut(d.shortcut) : null
    if (!chord) return
    const activeChord = chord
    function onKey(e: KeyboardEvent) {
      const rec = phaseRef.current === 'recording'
      if (e.type === 'keyup') {
        if (d.pushToTalk && rec && e.code === activeChord.code) {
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
        if (!d.pushToTalk) void finish()
      } else if (el instanceof HTMLTextAreaElement) void start(el)
    }
    window.addEventListener('keydown', onKey, true)
    window.addEventListener('keyup', onKey, true)
    return () => {
      window.removeEventListener('keydown', onKey, true)
      window.removeEventListener('keyup', onKey, true)
    }
  }, [cancel, d.enabled, d.pushToTalk, d.shortcut, finish, phaseRef, start])

  return <VoiceDictationContext value={value}>{p.children}</VoiceDictationContext>
}
