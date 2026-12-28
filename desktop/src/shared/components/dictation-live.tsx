import { SquareIcon } from 'lucide-react'
import { useSyncExternalStore } from 'react'

import { DictationMark } from '@/shared/components/dictation-mark'
import { Button } from '@/shared/components/ui/button'
import { useVoiceDictationOptional } from '@/shared/lib/voice-dictation-context'

function noop() {
  return () => {}
}
function zero() {
  return 0
}

export function DictationLive({ onStop }: { onStop: () => void }) {
  const voice = useVoiceDictationOptional()
  const level = useSyncExternalStore(voice?.subscribeLevel ?? noop, voice?.getLevel ?? zero, zero)
  return (
    <span className="flex items-center gap-1">
      <DictationMark phase="recording" level={level} />
      <Button
        type="button"
        variant="outline"
        size="icon-sm"
        aria-label="Arrêter la dictée"
        onMouseDown={(e) => e.preventDefault()}
        onClick={onStop}
      >
        <SquareIcon />
      </Button>
    </span>
  )
}
