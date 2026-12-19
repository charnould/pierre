import { useCallback, useEffect, useLayoutEffect, useRef } from 'react'

import { scrollBehavior } from '@/shared/lib/prefers-reduced-motion'

/** Dernier essai après la transition d’ouverture du Drawer (280 ms). */
const RETRY_DELAYS_MS = [0, 100, 320] as const

export function useInspectorScroll({
  open,
  resetKey,
  highlightActivityId,
  historyLoading,
  entryCount
}: {
  open: boolean
  resetKey: string | null | undefined
  highlightActivityId?: number
  historyLoading: boolean
  entryCount: number
}) {
  const leftElRef = useRef<HTMLDivElement | null>(null)
  const historyScrollElRef = useRef<HTMLDivElement | null>(null)

  const leftRef = useCallback(
    (node: HTMLDivElement | null) => {
      leftElRef.current = node
      if (node && open && resetKey != null) node.scrollTop = 0
    },
    [open, resetKey]
  )

  const rightRef = useCallback((node: HTMLDivElement | null) => {
    historyScrollElRef.current = node
  }, [])

  useLayoutEffect(() => {
    if (!open || resetKey == null) return
    const scrollTop = () => {
      if (leftElRef.current) leftElRef.current.scrollTop = 0
    }
    scrollTop()
    const raf = requestAnimationFrame(scrollTop)
    const timers = RETRY_DELAYS_MS.map((delay) => window.setTimeout(scrollTop, delay))
    return () => {
      cancelAnimationFrame(raf)
      for (const timer of timers) window.clearTimeout(timer)
    }
  }, [open, resetKey])

  useEffect(() => {
    if (!highlightActivityId || historyLoading) return
    const frame = window.requestAnimationFrame(() => {
      historyScrollElRef.current
        ?.querySelector(`[data-activity-id="${CSS.escape(String(highlightActivityId))}"]`)
        ?.scrollIntoView({ block: 'nearest', behavior: scrollBehavior() })
    })
    return () => window.cancelAnimationFrame(frame)
  }, [highlightActivityId, historyLoading, entryCount])

  const scrollComposeIntoView = useCallback(() => {
    requestAnimationFrame(() => {
      const target = leftElRef.current?.querySelector('[data-inspector-compose-shell]')
      if (target && typeof target.scrollIntoView === 'function') {
        target.scrollIntoView({ block: 'nearest', behavior: scrollBehavior() })
      }
    })
  }, [])

  return { leftRef, rightRef, historyScrollElRef, scrollComposeIntoView }
}
