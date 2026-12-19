import { SquareIcon } from 'lucide-react'
import { useSyncExternalStore } from 'react'

import { DictationMark } from '@/shared/components/dictation-mark'
import { Button } from '@/shared/components/ui/button'
import { useVoiceDictationOptional } from '@/shared/lib/voice-dictation-context'

const NOOP_SUBSCRIBE = () => () => {}
const ZERO_LEVEL = () => 0

export function DictationLive({ onStop }: { onStop: () => void }) {
  const voice = useVoiceDictationOptional()
  const level = useSyncExternalStore(
    voice?.subscribeLevel ?? NOOP_SUBSCRIBE,
    voice?.getLevel ?? ZERO_LEVEL,
    ZERO_LEVEL
  )
  return (
    <span className="flex items-center gap-1">
      <DictationMark phase="recording" level={level} />
      <Button
        type="button"
        variant="outline"
        size="icon-sm"
        aria-label="Arrêter la dictée"
        onMouseDown={(event) => event.preventDefault()}
        onClick={onStop}
      >
        <SquareIcon />
      </Button>
    </span>
  )
}
