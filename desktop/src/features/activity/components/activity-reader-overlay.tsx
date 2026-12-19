import { ActivityReaderView } from '@/features/activity/components/activity-reader-view'
import type { ReaderTarget } from '@/features/activity/lib/reader-target'

type ActivityReaderOverlayProps = {
  target: ReaderTarget
  url?: string
}

/** Lecteur plein panneau contenu — titlebar reste visible. */
export function ActivityReaderOverlay({ target, url }: ActivityReaderOverlayProps) {
  return (
    <div className="bg-background absolute inset-0 z-20 flex min-h-0 flex-col overflow-hidden">
      <ActivityReaderView target={target} url={url} />
    </div>
  )
}
