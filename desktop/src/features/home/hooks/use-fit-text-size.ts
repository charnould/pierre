import { type RefObject, useLayoutEffect, useState } from 'react'

type FitTextOptions = {
  minPx: number
  maxPx: number
}

/**
 * Fits a single-line heading (`whitespace-nowrap`) to the full available width
 * of its container without clipping, bounded within `[minPx, maxPx]`.
 */
export function useFitTextSize(
  ref: RefObject<HTMLElement | null>,
  text: string,
  { minPx, maxPx }: FitTextOptions
): number | null {
  const [fontSize, setFontSize] = useState<number | null>(null)

  useLayoutEffect(() => {
    const el = ref.current
    if (!el) return

    let disposed = false
    const measure = () => {
      if (disposed) return
      const available = el.clientWidth
      if (available <= 0) return

      const previous = el.style.fontSize
      el.style.fontSize = `${maxPx}px`
      const measured = el.scrollWidth
      let next = maxPx
      if (measured > available) {
        next = Math.max(minPx, Math.floor((maxPx * available) / measured))
        el.style.fontSize = `${next}px`
        while (next > minPx && el.scrollWidth > el.clientWidth) {
          next -= 1
          el.style.fontSize = `${next}px`
        }
      }
      el.style.fontSize = previous
      setFontSize((current) => (current === next ? current : next))
    }

    measure()
    const observer =
      typeof ResizeObserver !== 'undefined' ? new ResizeObserver(() => measure()) : null
    observer?.observe(el)
    void document.fonts?.ready?.then(measure)

    return () => {
      disposed = true
      observer?.disconnect()
    }
  }, [maxPx, minPx, ref, text])

  return fontSize
}
