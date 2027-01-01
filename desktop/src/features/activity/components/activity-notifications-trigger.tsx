import { Inbox } from 'lucide-react'
import { type CSSProperties, useEffect, useRef } from 'react'

import { useResolvedUiSettings } from '@/contexts/ui-settings-context'
import {
  useActivityRailActions,
  useActivityRailPanel
} from '@/features/activity/lib/activity-rail-context'
import { Button } from '@/shared/components/ui/button'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/shared/components/ui/tooltip'
import { prefersReducedMotion } from '@/shared/lib/dom-utils'
import { resolveMascotSettings } from '@/shared/lib/ui-settings/schema'

const RING_KEYFRAMES: Keyframe[] = [
  [0, 1],
  [-20, 1.08],
  [18, 1.03],
  [-12, 1.06],
  [8, 1.02],
  [-4, 1.01],
  [0, 1]
].map(([deg, sc]) => ({ transform: `rotate(${deg}deg) scale(${sc})` }))
const RING_TIMING: KeyframeAnimationOptions = {
  duration: 300,
  easing: 'cubic-bezier(0.77, 0, 0.175, 1)'
}

export function ActivityNotificationsTrigger({ unreadCount }: { unreadCount: number }) {
  const { setOpen, openRail } = useActivityRailActions()
  const { open } = useActivityRailPanel()
  const ringRef = useRef<HTMLSpanElement>(null)
  const animRef = useRef<Animation | null>(null)
  const prevRef = useRef(unreadCount)
  const badgeColor = resolveMascotSettings(useResolvedUiSettings()).badgeColor

  useEffect(() => {
    const prev = prevRef.current
    prevRef.current = unreadCount
    if (unreadCount <= prev || prefersReducedMotion()) return
    animRef.current?.cancel()
    animRef.current = ringRef.current?.animate(RING_KEYFRAMES, RING_TIMING) ?? null
  }, [unreadCount])
  useEffect(() => () => animRef.current?.cancel(), [])

  const label =
    unreadCount > 0
      ? `Notifications, ${unreadCount} non-lue${unreadCount > 1 ? 's' : ''}`
      : 'Notifications'
  const trigger = (
    <Button
      type="button"
      variant="ghost"
      size="icon-sm"
      className="relative"
      aria-label={label}
      aria-pressed={open}
      onClick={() => (open ? setOpen(false) : openRail('notifications'))}
    />
  )
  return (
    <Tooltip>
      <TooltipTrigger render={trigger}>
        <span
          ref={ringRef}
          data-slot="notification-ring"
          aria-hidden
          className="relative flex size-4 shrink-0 items-center justify-center"
        >
          <Inbox />
          {unreadCount > 0 ? (
            <span
              data-unread-dot=""
              className="pointer-events-none absolute start-full top-1/2 size-1.5 -translate-y-1/2 rounded-full bg-(--mascot-badge)"
              style={{ '--mascot-badge': badgeColor } as CSSProperties}
            />
          ) : null}
        </span>
      </TooltipTrigger>
      <TooltipContent side="bottom">Notifications</TooltipContent>
    </Tooltip>
  )
}
