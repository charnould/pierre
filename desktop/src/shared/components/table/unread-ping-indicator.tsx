import { cn } from '@/shared/lib/utils'

type UnreadPingIndicatorProps = {
  className?: string
}

/** Shared unread signal (board left margin, titlebar bell, …) — calm primary dot. */
export function UnreadPingIndicator({ className }: UnreadPingIndicatorProps) {
  return (
    <span aria-hidden className={cn('bg-primary block size-2 shrink-0 rounded-full', className)} />
  )
}
