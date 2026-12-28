import { Maximize2, Minimize2, X } from 'lucide-react'
import {
  type KeyboardEvent,
  type PointerEvent,
  useEffect,
  useLayoutEffect,
  useRef,
  useState
} from 'react'

import { DesktopChatBody, type DesktopChatBodyProps } from '@/features/chat/desktop-chat-body'
import { Button } from '@/shared/components/ui/button'
import { cn } from '@/shared/lib/utils'

const M = 8
const MIN = 320
const IS_MAC = typeof navigator !== 'undefined' && /Mac|iPhone|iPod|iPad/i.test(navigator.platform)
type Pos = { x: number; y: number }
type Size = { width: number; height: number }
type Geo = { position: Pos; size: Size }
type Bounds = { minY: number; viewportHeight: number; viewportWidth: number }
type RectLike = { left: number; top: number; width: number; height: number }
type Box = { x: number; y: number; w: number; h?: number; moved?: boolean }
export type ResizeDirection = 'n' | 'ne' | 'e' | 'se' | 's' | 'sw' | 'w' | 'nw'
const ZONES: Array<[ResizeDirection, string]> = [
  ['n', 'top-0 right-3 left-3 h-2 cursor-ns-resize'],
  ['ne', 'top-0 right-0 size-3 cursor-nesw-resize'],
  ['e', 'top-3 right-0 bottom-3 w-2 cursor-ew-resize'],
  ['se', 'right-0 bottom-0 size-3 cursor-nwse-resize'],
  ['s', 'right-3 bottom-0 left-3 h-2 cursor-ns-resize'],
  ['sw', 'bottom-0 left-0 size-3 cursor-nesw-resize'],
  ['w', 'top-3 bottom-3 left-0 w-2 cursor-ew-resize'],
  ['nw', 'top-0 left-0 size-3 cursor-nwse-resize']
]
function clamp(v: number, lo: number, hi: number) {
  return Math.min(Math.max(v, lo), hi)
}
function sameBox(a: Box, b: Box) {
  return a.x === b.x && a.y === b.y && a.w === b.w && a.h === b.h && a.moved === b.moved
}
function toGeo(r: RectLike): Geo {
  return {
    position: { x: r.left, y: r.top },
    size: { width: r.width, height: r.height }
  }
}
function maxDims(b: Bounds) {
  return [b.viewportWidth - M * 2, b.viewportHeight - b.minY - M] as const
}

export function clampChatWindowPosition(p: Pos, s: Size, b: Bounds): Pos {
  return {
    x: clamp(p.x, M, Math.max(M, b.viewportWidth - s.width - M)),
    y: clamp(p.y, b.minY, Math.max(b.minY, b.viewportHeight - s.height - M))
  }
}
export function clampChatWindowGeometry({ position, size }: Geo, b: Bounds): Geo {
  const [mw, mh] = maxDims(b)
  const s = {
    width: clamp(size.width, MIN, Math.max(0, mw)),
    height: clamp(size.height, MIN, Math.max(0, mh))
  }
  return { position: clampChatWindowPosition(position, s, b), size: s }
}
export function expandedChatWindowGeometry(b: Bounds): Geo {
  const [mw, mh] = maxDims(b)
  return {
    position: { x: M, y: b.minY },
    size: { width: Math.max(MIN, mw), height: Math.max(MIN, mh) }
  }
}
export function resolveChatWindowAnchor(b: Bounds, home?: RectLike | null) {
  const maxW = Math.max(MIN, b.viewportWidth - M * 2)
  if (home && home.width >= MIN && home.height > 0) {
    const width = Math.min(Math.round(home.width), maxW)
    return {
      position: clampChatWindowPosition(
        { x: Math.round(home.left), y: Math.round(home.top) },
        { width, height: Math.round(home.height) },
        b
      ),
      width
    }
  }
  const width = Math.min(576, maxW)
  return {
    position: {
      x: Math.max(M, Math.round((b.viewportWidth - width) / 2)),
      y: Math.min(b.minY + 16, Math.max(b.minY, b.viewportHeight - 160 - M))
    },
    width
  }
}
export function resizeChatWindowGeometry(geo: Geo, dir: ResizeDirection, d: Pos, b: Bounds): Geo {
  const { position: p, size: s } = clampChatWindowGeometry(geo, b)
  let [l, t, r, bt] = [p.x, p.y, p.x + s.width, p.y + s.height]
  if (dir.includes('e')) r = clamp(r + d.x, l + MIN, b.viewportWidth - M)
  if (dir.includes('w')) l = clamp(l + d.x, M, r - MIN)
  if (dir.includes('s')) bt = clamp(bt + d.y, t + MIN, b.viewportHeight - M)
  if (dir.includes('n')) t = clamp(t + d.y, b.minY, bt - MIN)
  return { position: { x: l, y: t }, size: { width: r - l, height: bt - t } }
}
function getBounds(): Bounds {
  return {
    minY:
      (document.querySelector('[data-pierre-titlebar]')?.getBoundingClientRect().bottom ?? 32) + M,
    viewportHeight: window.innerHeight,
    viewportWidth: window.innerWidth
  }
}
function getAnchorBox(b = getBounds(), frameHeight?: number): Box {
  const slot = document.querySelector('[data-slot="home-composer"]')
  const home = slot && !slot.closest('[data-hidden]') ? slot.getBoundingClientRect() : null
  const a = resolveChatWindowAnchor(b, home && home.width >= MIN && home.height > 0 ? home : null)
  const p =
    frameHeight !== undefined
      ? clampChatWindowPosition(a.position, { width: a.width, height: frameHeight }, b)
      : a.position
  return { x: p.x, y: p.y, w: a.width }
}

export function ChatWindow({
  open,
  onClose,
  ...bodyProps
}: Omit<DesktopChatBodyProps, 'active' | 'compactEmpty' | 'onHasMessagesChange'> & {
  open: boolean
  onClose: () => void
}) {
  const frameRef = useRef<HTMLElement>(null)
  const wasOpenRef = useRef(open)
  const gestureRef = useRef<{
    mode: 'drag' | ResizeDirection
    x: number
    y: number
    frame: Geo
  } | null>(null)
  const [dragging, setDragging] = useState(false)
  const [box, setBox] = useState<Box>(() => getAnchorBox())
  const [expanded, setExpanded] = useState(false)
  const [hasMessages, setHasMessages] = useState(false)
  const [, setTick] = useState(0)
  const moved = Boolean(box.moved)
  const isCompact = !hasMessages && !bodyProps.pendingPrompt && !expanded && box.h === undefined
  function toggleExpand() {
    return setExpanded((v) => !v)
  }

  useLayoutEffect(() => {
    const justOpened = open && !wasOpenRef.current
    wasOpenRef.current = open
    if (justOpened && !moved) setBox(getAnchorBox())
  }, [open, moved])

  useEffect(() => {
    if (!open) return
    function clampFloating() {
      const b = getBounds()
      const frame = frameRef.current?.getBoundingClientRect()
      setBox((c) => {
        let next: Box = c
        if (!c.moved) next = getAnchorBox(b, frame?.height)
        else if (c.h !== undefined) {
          const { position: p, size: s } = clampChatWindowGeometry(
            { position: c, size: { width: c.w, height: c.h } },
            b
          )
          next = { x: p.x, y: p.y, w: s.width, h: s.height, moved: true }
        } else if (frame) next = { ...c, ...clampChatWindowPosition(c, frame, b) }
        return sameBox(c, next) ? c : next
      })
    }
    function onResize() {
      return expanded ? setTick((t) => t + 1) : clampFloating()
    }
    window.addEventListener('resize', onResize)
    const raf = expanded ? 0 : requestAnimationFrame(clampFloating)
    return () => {
      window.removeEventListener('resize', onResize)
      cancelAnimationFrame(raf)
    }
  }, [expanded, isCompact, open])

  function applyDelta(mode: 'drag' | ResizeDirection, base: Geo, d: Pos) {
    const b = getBounds()
    if (mode === 'drag') {
      const p = clampChatWindowPosition(
        { x: base.position.x + d.x, y: base.position.y + d.y },
        base.size,
        b
      )
      setBox((c) => ({ ...c, ...p, moved: true }))
      return
    }
    const { position: p, size: s } = resizeChatWindowGeometry(base, mode, d, b)
    setBox({ x: p.x, y: p.y, w: s.width, h: s.height, moved: true })
  }
  function onPointerDown(e: PointerEvent<HTMLDivElement>) {
    if (expanded || e.button !== 0) return
    const dir = e.currentTarget.dataset['chatResizeDirection'] as ResizeDirection | undefined
    if (!dir && e.target instanceof Element && e.target.closest('button')) return
    const frame = frameRef.current?.getBoundingClientRect()
    if (!frame) return
    gestureRef.current = {
      mode: dir ?? 'drag',
      x: e.clientX,
      y: e.clientY,
      frame: toGeo(frame)
    }
    e.currentTarget.setPointerCapture(e.pointerId)
    if (!dir) setDragging(true)
  }
  function onPointerMove(e: PointerEvent<HTMLDivElement>) {
    const g = gestureRef.current
    if (g) applyDelta(g.mode, g.frame, { x: e.clientX - g.x, y: e.clientY - g.y })
  }
  function onPointerEnd(e: PointerEvent<HTMLDivElement>) {
    const g = gestureRef.current
    if (!g) return
    gestureRef.current = null
    if (e.currentTarget.hasPointerCapture(e.pointerId))
      e.currentTarget.releasePointerCapture(e.pointerId)
    if (g.mode === 'drag') setDragging(false)
  }
  function onMoveKey(e: KeyboardEvent<HTMLDivElement>) {
    if (expanded || e.target !== e.currentTarget) return
    const dx = e.key === 'ArrowRight' ? 16 : e.key === 'ArrowLeft' ? -16 : 0
    const dy = e.key === 'ArrowDown' ? 16 : e.key === 'ArrowUp' ? -16 : 0
    const frame = (dx || dy) && frameRef.current?.getBoundingClientRect()
    if (!frame) return
    e.preventDefault()
    if (e.shiftKey)
      applyDelta(dy ? 's' : IS_MAC ? 'w' : 'e', toGeo(frame), {
        x: IS_MAC ? -dx : dx,
        y: dy
      })
    else applyDelta('drag', toGeo(frame), { x: dx, y: dy })
  }

  const exp = expanded ? expandedChatWindowGeometry(getBounds()) : null
  const style = exp
    ? {
        left: exp.position.x,
        top: exp.position.y,
        width: exp.size.width,
        height: exp.size.height
      }
    : box.h !== undefined
      ? { left: box.x, top: box.y, width: box.w, height: box.h }
      : { left: box.x, top: box.y, width: box.w }

  return (
    <section
      ref={frameRef}
      role="dialog"
      aria-label="Discuter"
      data-chat-window=""
      data-chat-compact={isCompact ? 'true' : undefined}
      data-chat-expanded={expanded ? 'true' : undefined}
      hidden={!open}
      inert={!open}
      style={style}
      className={cn(
        'border-input text-foreground has-[[data-slot=input-group-control]:focus-visible]:border-ring has-[[data-slot=input-group-control]:focus-visible]:ring-ring/20 fixed z-60 flex min-h-0 flex-col overflow-hidden rounded-xl border shadow-md has-[[data-slot=input-group-control]:focus-visible]:ring-2',
        isCompact ? 'bg-control h-auto' : 'bg-background h-chat-window'
      )}
    >
      <div
        role="group"
        aria-label="Déplacer la conversation ; Maj + flèches pour redimensionner"
        tabIndex={0}
        className={cn(
          'focus-visible:ring-ring/20 flex shrink-0 touch-none items-center px-1.5 outline-none select-none focus-visible:ring-2',
          isCompact ? 'h-6' : 'border-border/60 h-7 border-b',
          expanded ? 'cursor-default' : dragging ? 'cursor-grabbing' : 'cursor-grab'
        )}
        onDoubleClick={(e) => {
          if (!(e.target instanceof Element && e.target.closest('button'))) toggleExpand()
        }}
        onKeyDown={onMoveKey}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerEnd}
        onPointerCancel={onPointerEnd}
      >
        <div className="ms-auto flex items-center gap-0.5">
          <Button
            type="button"
            variant="ghost"
            size="icon-xs"
            aria-label={
              expanded ? 'Restaurer la taille de la conversation' : 'Agrandir la conversation'
            }
            aria-pressed={expanded}
            onClick={toggleExpand}
          >
            {expanded ? <Minimize2 /> : <Maximize2 />}
          </Button>
          <Button
            type="button"
            variant="ghost"
            size="icon-xs"
            aria-label="Fermer la conversation"
            onClick={onClose}
          >
            <X />
          </Button>
        </div>
      </div>
      <DesktopChatBody
        {...bodyProps}
        active={open}
        compactEmpty={isCompact}
        onHasMessagesChange={setHasMessages}
      />
      {!expanded &&
        ZONES.map(([dir, zoneClass]) => (
          <div
            key={dir}
            aria-hidden
            data-chat-resize-direction={dir}
            className={cn('absolute z-20 touch-none', zoneClass)}
            onPointerDown={onPointerDown}
            onPointerMove={onPointerMove}
            onPointerUp={onPointerEnd}
            onPointerCancel={onPointerEnd}
          />
        ))}
    </section>
  )
}
