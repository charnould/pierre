import { type RefObject, useEffect, useRef } from 'react'

export function ListSentinel({
  enabled,
  onVisible,
  rootRef
}: {
  enabled: boolean
  onVisible: () => void
  rootRef: RefObject<HTMLDivElement | null>
}) {
  const sentinelRef = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const root = rootRef.current
    const sentinel = sentinelRef.current
    if (!enabled || !root || !sentinel) return
    const observer = new IntersectionObserver(
      (entries) => entries.some((e) => e.isIntersecting) && onVisible(),
      { root, rootMargin: '120px' }
    )
    observer.observe(sentinel)
    return () => observer.disconnect()
  }, [enabled, onVisible, rootRef])
  return <div ref={sentinelRef} data-activity-list-sentinel="" aria-hidden className="h-px" />
}
