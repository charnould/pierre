import { AudioLines, Mic } from 'lucide-react'

import { Spinner } from '@/shared/components/ui/spinner'
import type { DictationPhase } from '@/shared/lib/voice-dictation-context'

export function dictationWave(level: number): '0' | '1' | '2' | '3' | '4' {
  return level >= 0.78 ? '4' : level >= 0.56 ? '3' : level >= 0.34 ? '2' : level >= 0.12 ? '1' : '0'
}

export function DictationMark({ phase, level = 0 }: { phase: DictationPhase; level?: number }) {
  if (phase === 'transcribing') return <Spinner />
  if (phase !== 'recording') return <Mic />
  return (
    <AudioLines
      data-dictation-wave={dictationWave(level)}
      className="text-foreground size-4"
      strokeWidth={1.5}
    />
  )
}
