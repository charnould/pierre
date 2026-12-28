import { type PointerEvent as ReactPointerEvent, useEffect, useRef, useState } from 'react'

import { usePrefersReducedMotion } from '@/shared/lib/dom-utils'

import { useMascotLife } from './hooks/use-mascot-life'
import { DEFAULT_MASCOT_LOOK, parseMascotColor, parseMascotShape } from './look'
import { MascotSvg } from './mascot-svg'

/** Compagnon SVG : forme + couleurs poussées par le main, vie idle / orbit / pop locale. */
export function MascotApp() {
  const reduceMotion = usePrefersReducedMotion()
  const [unread, setUnread] = useState({ count: 0, orbit: true })
  const [look, setLook] = useState(DEFAULT_MASCOT_LOOK)
  const dragRef = useRef<{
    id: number
    x: number
    y: number
    moved: boolean
  } | null>(null)

  useEffect(() => {
    const offUnread = window.api?.onMascotUnreadCount?.((p) =>
      setUnread({ count: Math.max(0, p.count), orbit: p.orbit })
    )
    const offLook = window.api?.onMascotLook?.((next) =>
      setLook((prev) => ({
        shape: parseMascotShape(next?.shape) ?? prev.shape,
        color: parseMascotColor(next?.color) ?? prev.color,
        badgeColor: parseMascotColor(next?.badgeColor) ?? prev.badgeColor
      }))
    )
    return () => {
      offUnread?.()
      offLook?.()
    }
  }, [])

  const life = useMascotLife(unread.count, reduceMotion, Math.random, unread.orbit)

  function handlePointerDown(e: ReactPointerEvent<HTMLButtonElement>) {
    if (e.button !== 0) return
    e.currentTarget.setPointerCapture(e.pointerId)
    dragRef.current = {
      id: e.pointerId,
      x: e.screenX,
      y: e.screenY,
      moved: false
    }
  }

  function handlePointerMove(e: ReactPointerEvent<HTMLButtonElement>) {
    const d = dragRef.current
    if (!d || d.id !== e.pointerId) return
    const dx = e.screenX - d.x
    const dy = e.screenY - d.y
    if (!d.moved && Math.hypot(dx, dy) < 4) return
    d.moved = true
    d.x = e.screenX
    d.y = e.screenY
    if (dx !== 0 || dy !== 0) void window.api?.setMascotBounds?.({ dx, dy, persist: false })
  }

  function handlePointerEnd(e: ReactPointerEvent<HTMLButtonElement>) {
    const d = dragRef.current
    if (!d || d.id !== e.pointerId) return
    dragRef.current = null
    if (e.currentTarget.hasPointerCapture(e.pointerId))
      e.currentTarget.releasePointerCapture(e.pointerId)
    if (d.moved) void window.api?.setMascotBounds?.({ persist: true })
    else void window.api?.activateFromMascot?.()
  }

  const label = unread.count
    ? `Compagnon Pierre — ${unread.count} notification${unread.count > 1 ? 's' : ''}`
    : 'Compagnon Pierre'

  return (
    <div className="flex size-full items-center justify-center bg-transparent">
      <button
        type="button"
        aria-label={label}
        className="relative size-full cursor-grab overflow-visible border-0 bg-transparent p-0 outline-none focus-visible:ring-2 focus-visible:ring-white focus-visible:ring-offset-2 active:cursor-grabbing"
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerEnd}
        onPointerCancel={handlePointerEnd}
        onContextMenu={() => void window.api?.showMascotMenu?.()}
      >
        <MascotSvg {...look} {...life} className="size-full" />
      </button>
    </div>
  )
}
