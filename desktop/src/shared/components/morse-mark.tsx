import { AudioLines, Mic, SquareIcon } from 'lucide-react'
import { useSyncExternalStore } from 'react'

import { Button } from '@/shared/components/ui/button'
import { Spinner } from '@/shared/components/ui/spinner'
import { type MorsePhase, useMorseOptional } from '@/shared/hooks/use-morse'

function noop() {
  return () => {}
}
function zero() {
  return 0
}

export function morseWave(level: number): '0' | '1' | '2' | '3' | '4' {
  return level >= 0.78 ? '4' : level >= 0.56 ? '3' : level >= 0.34 ? '2' : level >= 0.12 ? '1' : '0'
}

export function MorseMark({ phase, level = 0 }: { phase: MorsePhase; level?: number }) {
  if (phase === 'transcribing') return <Spinner />
  if (phase !== 'recording') return <Mic />
  return (
    <AudioLines
      data-morse-wave={morseWave(level)}
      className="text-foreground size-4"
      strokeWidth={1.5}
    />
  )
}

export function MorseLive({ onStop }: { onStop: () => void }) {
  const morse = useMorseOptional()
  const level = useSyncExternalStore(morse?.subscribeLevel ?? noop, morse?.getLevel ?? zero, zero)
  return (
    <span className="flex items-center gap-1">
      <MorseMark phase="recording" level={level} />
      <Button
        type="button"
        variant="outline"
        size="icon-sm"
        aria-label="Arrêter MORSE"
        onMouseDown={(e) => e.preventDefault()}
        onClick={onStop}
      >
        <SquareIcon />
      </Button>
    </span>
  )
}
