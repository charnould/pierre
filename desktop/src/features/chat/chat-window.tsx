import { Maximize2, Minimize2, X } from 'lucide-react'
import {
  type CSSProperties,
  type KeyboardEvent,
  type MouseEvent,
  type PointerEvent,
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState
} from 'react'

import { DesktopChatBody, type PendingChatPrompt } from '@/features/chat/desktop-chat-body'
import { Button } from '@/shared/components/ui/button'
import { cn } from '@/shared/lib/utils'

const WINDOW_MARGIN = 8
const FALLBACK_TITLEBAR_HEIGHT = 32
const MIN_SIZE = { width: 320, height: 320 }
const SPOTLIGHT_WIDTH = 576
const SPOTLIGHT_TOP_OFFSET = 16
const RESIZE_STEP = 16
const isMac = typeof navigator !== 'undefined' && /Mac|iPhone|iPod|iPad/i.test(navigator.platform)

type Position = {
  x: number
  y: number
}

type Size = {
  width: number
  height: number
}

type WindowGeometry = {
  position: Position
  size: Size
}

type ChatWindowAnchor = {
  position: Position
  width: number
}

type GeometryBounds = {
  minY: number
  viewportHeight: number
  viewportWidth: number
}

type RectLike = {
  left: number
  top: number
  width: number
  height: number
}

export type ResizeDirection = 'n' | 'ne' | 'e' | 'se' | 's' | 'sw' | 'w' | 'nw'

const RESIZE_ZONES: Array<{ direction: ResizeDirection; className: string }> = [
  { direction: 'n', className: 'top-0 right-3 left-3 h-2 cursor-ns-resize' },
  { direction: 'ne', className: 'top-0 right-0 size-3 cursor-nesw-resize' },
  { direction: 'e', className: 'top-3 right-0 bottom-3 w-2 cursor-ew-resize' },
  { direction: 'se', className: 'right-0 bottom-0 size-3 cursor-nwse-resize' },
  { direction: 's', className: 'right-3 bottom-0 left-3 h-2 cursor-ns-resize' },
  { direction: 'sw', className: 'bottom-0 left-0 size-3 cursor-nesw-resize' },
  { direction: 'w', className: 'top-3 bottom-3 left-0 w-2 cursor-ew-resize' },
  { direction: 'nw', className: 'top-0 left-0 size-3 cursor-nwse-resize' }
]

export function clampChatWindowPosition(
  position: Position,
  size: Size,
  bounds: GeometryBounds
): Position {
  const maxX = Math.max(WINDOW_MARGIN, bounds.viewportWidth - size.width - WINDOW_MARGIN)
  const maxY = Math.max(bounds.minY, bounds.viewportHeight - size.height - WINDOW_MARGIN)
  return {
    x: Math.min(Math.max(WINDOW_MARGIN, position.x), maxX),
    y: Math.min(Math.max(bounds.minY, position.y), maxY)
  }
}

export function clampChatWindowGeometry(
  geometry: WindowGeometry,
  bounds: GeometryBounds
): WindowGeometry {
  const maxWidth = Math.max(0, bounds.viewportWidth - WINDOW_MARGIN * 2)
  const maxHeight = Math.max(0, bounds.viewportHeight - bounds.minY - WINDOW_MARGIN)
  const size = {
    width: Math.min(Math.max(MIN_SIZE.width, geometry.size.width), maxWidth),
    height: Math.min(Math.max(MIN_SIZE.height, geometry.size.height), maxHeight)
  }
  return {
    position: clampChatWindowPosition(geometry.position, size, bounds),
    size
  }
}

export function expandedChatWindowGeometry(bounds: GeometryBounds): WindowGeometry {
  return {
    position: { x: WINDOW_MARGIN, y: bounds.minY },
    size: {
      width: Math.max(MIN_SIZE.width, bounds.viewportWidth - WINDOW_MARGIN * 2),
      height: Math.max(MIN_SIZE.height, bounds.viewportHeight - bounds.minY - WINDOW_MARGIN)
    }
  }
}

export function resolveChatWindowAnchor(
  bounds: GeometryBounds,
  homeComposerRect?: RectLike | null
): ChatWindowAnchor {
  const maxWidth = Math.max(MIN_SIZE.width, bounds.viewportWidth - WINDOW_MARGIN * 2)
  if (homeComposerRect && homeComposerRect.width >= MIN_SIZE.width && homeComposerRect.height > 0) {
    const width = Math.min(Math.round(homeComposerRect.width), maxWidth)
    const height = Math.round(homeComposerRect.height)
    return {
      position: clampChatWindowPosition(
        { x: Math.round(homeComposerRect.left), y: Math.round(homeComposerRect.top) },
        { width, height },
        bounds
      ),
      width
    }
  }

  const width = Math.min(SPOTLIGHT_WIDTH, maxWidth)
  const x = Math.max(WINDOW_MARGIN, Math.round((bounds.viewportWidth - width) / 2))
  const y = Math.min(
    bounds.minY + SPOTLIGHT_TOP_OFFSET,
    Math.max(bounds.minY, bounds.viewportHeight - 160 - WINDOW_MARGIN)
  )
  return { position: { x, y }, width }
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(Math.max(value, min), max)
}

export function resizeChatWindowGeometry(
  geometry: WindowGeometry,
  direction: ResizeDirection,
  delta: Position,
  bounds: GeometryBounds
): WindowGeometry {
  const base = clampChatWindowGeometry(geometry, bounds)
  let left = base.position.x
  let top = base.position.y
  let right = left + base.size.width
  let bottom = top + base.size.height
  const maxRight = bounds.viewportWidth - WINDOW_MARGIN
  const maxBottom = bounds.viewportHeight - WINDOW_MARGIN

  if (direction.includes('e')) {
    right = clamp(right + delta.x, left + MIN_SIZE.width, maxRight)
  }
  if (direction.includes('w')) {
    left = clamp(left + delta.x, WINDOW_MARGIN, right - MIN_SIZE.width)
  }
  if (direction.includes('s')) {
    bottom = clamp(bottom + delta.y, top + MIN_SIZE.height, maxBottom)
  }
  if (direction.includes('n')) {
    top = clamp(top + delta.y, bounds.minY, bottom - MIN_SIZE.height)
  }

  return {
    position: { x: left, y: top },
    size: { width: right - left, height: bottom - top }
  }
}

function chatWindowBounds(): GeometryBounds {
  const titlebar = document.querySelector<HTMLElement>('[data-pierre-titlebar]')
  return {
    minY: (titlebar?.getBoundingClientRect().bottom ?? FALLBACK_TITLEBAR_HEIGHT) + WINDOW_MARGIN,
    viewportHeight: window.innerHeight,
    viewportWidth: window.innerWidth
  }
}

function measureHomeComposerRect(): RectLike | null {
  const slot = document.querySelector<HTMLElement>('[data-slot="home-composer"]')
  if (!slot || slot.closest('[data-hidden]')) return null
  const rect = slot.getBoundingClientRect()
  if (rect.width < MIN_SIZE.width || rect.height <= 0) return null
  return { left: rect.left, top: rect.top, width: rect.width, height: rect.height }
}

type ChatWindowProps = {
  open: boolean
  agentName: string
  url?: string
  chatbotIds?: readonly string[]
  configId?: string | null
  onConfigId?: (configId: string) => void
  pendingPrompt?: PendingChatPrompt | null
  onConsumePrompt?: (id: number) => void
  onClose: () => void
}

export function ChatWindow({
  open,
  agentName,
  url,
  chatbotIds,
  configId,
  onConfigId,
  pendingPrompt,
  onConsumePrompt,
  onClose
}: ChatWindowProps) {
  const frameRef = useRef<HTMLElement>(null)
  const wasOpenRef = useRef(open)
  const dragRef = useRef<{ offsetX: number; offsetY: number; size: Size } | null>(null)
  const resizeRef = useRef<{
    pointerX: number
    pointerY: number
    geometry: WindowGeometry
    direction: ResizeDirection
  } | null>(null)
  const [dragging, setDragging] = useState(false)
  const [anchor, setAnchor] = useState<ChatWindowAnchor>(() =>
    resolveChatWindowAnchor(chatWindowBounds(), measureHomeComposerRect())
  )
  const [userPosition, setUserPosition] = useState<Position | null>(null)
  const [customSize, setCustomSize] = useState<Size | null>(null)
  const [expanded, setExpanded] = useState(false)
  const [hasMessages, setHasMessages] = useState(false)
  const [, setViewportTick] = useState(0)

  const isCompact = !hasMessages && !pendingPrompt && !expanded && !customSize
  const userMoved = userPosition !== null || customSize !== null

  useLayoutEffect(() => {
    const justOpened = open && !wasOpenRef.current
    wasOpenRef.current = open
    if (!justOpened || userMoved) return
    setAnchor(resolveChatWindowAnchor(chatWindowBounds(), measureHomeComposerRect()))
  }, [open, userMoved])

  const clampFloatingInViewport = useCallback(() => {
    const bounds = chatWindowBounds()
    const frame = frameRef.current?.getBoundingClientRect()
    if (!userMoved) {
      const next = resolveChatWindowAnchor(bounds, measureHomeComposerRect())
      const clampedPos = frame
        ? clampChatWindowPosition(
            next.position,
            { width: next.width, height: frame.height },
            bounds
          )
        : next.position
      setAnchor((current) =>
        current.width === next.width &&
        current.position.x === clampedPos.x &&
        current.position.y === clampedPos.y
          ? current
          : { position: clampedPos, width: next.width }
      )
      return
    }
    if (customSize) {
      setUserPosition((currentPos) => {
        const basePos = currentPos ?? anchor.position
        const next = clampChatWindowGeometry({ position: basePos, size: customSize }, bounds)
        setCustomSize((prev) =>
          prev && prev.width === next.size.width && prev.height === next.size.height
            ? prev
            : next.size
        )
        return currentPos && currentPos.x === next.position.x && currentPos.y === next.position.y
          ? currentPos
          : next.position
      })
      return
    }
    if (!frame) return
    setUserPosition((currentPos) => {
      if (!currentPos) return null
      const next = clampChatWindowPosition(
        currentPos,
        { width: frame.width, height: frame.height },
        bounds
      )
      return next.x === currentPos.x && next.y === currentPos.y ? currentPos : next
    })
  }, [anchor.position, customSize, userMoved])

  useEffect(() => {
    if (!open) return
    const handleResize = () => {
      if (expanded) {
        setViewportTick((tick) => tick + 1)
        return
      }
      clampFloatingInViewport()
    }
    window.addEventListener('resize', handleResize)
    return () => window.removeEventListener('resize', handleResize)
  }, [clampFloatingInViewport, expanded, open])

  useEffect(() => {
    if (!open || expanded) return
    const raf = requestAnimationFrame(clampFloatingInViewport)
    return () => cancelAnimationFrame(raf)
  }, [clampFloatingInViewport, expanded, isCompact, open])

  const handleToggleExpand = useCallback(() => {
    setExpanded((current) => !current)
  }, [])

  const handleBarDoubleClick = (event: MouseEvent<HTMLDivElement>) => {
    if (event.target instanceof Element && event.target.closest('button')) return
    handleToggleExpand()
  }

  const handleDragStart = (event: PointerEvent<HTMLDivElement>) => {
    if (expanded || event.button !== 0) return
    if (event.target instanceof Element && event.target.closest('button')) return
    const frame = frameRef.current?.getBoundingClientRect()
    if (!frame) return
    dragRef.current = {
      offsetX: event.clientX - frame.left,
      offsetY: event.clientY - frame.top,
      size: { width: frame.width, height: frame.height }
    }
    event.currentTarget.setPointerCapture(event.pointerId)
    setDragging(true)
  }

  const handleDragMove = (event: PointerEvent<HTMLDivElement>) => {
    const drag = dragRef.current
    if (!drag) return
    setUserPosition(
      clampChatWindowPosition(
        {
          x: event.clientX - drag.offsetX,
          y: event.clientY - drag.offsetY
        },
        drag.size,
        chatWindowBounds()
      )
    )
  }

  const handleDragEnd = (event: PointerEvent<HTMLDivElement>) => {
    dragRef.current = null
    if (event.currentTarget.hasPointerCapture(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId)
    }
    setDragging(false)
  }

  const handleMoveKey = (event: KeyboardEvent<HTMLDivElement>) => {
    if (expanded || event.target !== event.currentTarget) return
    if (event.shiftKey) {
      const frame = frameRef.current?.getBoundingClientRect()
      if (!frame) return
      const resize = {
        ArrowDown: { direction: 's' as const, delta: { x: 0, y: RESIZE_STEP } },
        ArrowLeft: {
          direction: (isMac ? 'w' : 'e') as ResizeDirection,
          delta: { x: isMac ? RESIZE_STEP : -RESIZE_STEP, y: 0 }
        },
        ArrowRight: {
          direction: (isMac ? 'w' : 'e') as ResizeDirection,
          delta: { x: isMac ? -RESIZE_STEP : RESIZE_STEP, y: 0 }
        },
        ArrowUp: { direction: 's' as const, delta: { x: 0, y: -RESIZE_STEP } }
      }[event.key]
      if (!resize) return
      event.preventDefault()
      const next = resizeChatWindowGeometry(
        {
          position: { x: frame.left, y: frame.top },
          size: { width: frame.width, height: frame.height }
        },
        resize.direction,
        resize.delta,
        chatWindowBounds()
      )
      setUserPosition(next.position)
      setCustomSize(next.size)
      return
    }
    const delta = {
      ArrowDown: { x: 0, y: 16 },
      ArrowLeft: { x: -16, y: 0 },
      ArrowRight: { x: 16, y: 0 },
      ArrowUp: { x: 0, y: -16 }
    }[event.key]
    if (!delta) return
    event.preventDefault()
    const frame = frameRef.current?.getBoundingClientRect()
    if (!frame) return
    setUserPosition(
      clampChatWindowPosition(
        { x: frame.left + delta.x, y: frame.top + delta.y },
        { width: frame.width, height: frame.height },
        chatWindowBounds()
      )
    )
  }

  const handleResizeStart = (event: PointerEvent<HTMLDivElement>) => {
    if (expanded || event.button !== 0) return
    const frame = frameRef.current?.getBoundingClientRect()
    const direction = event.currentTarget.dataset.chatResizeDirection as ResizeDirection | undefined
    if (!frame || !direction) return
    resizeRef.current = {
      pointerX: event.clientX,
      pointerY: event.clientY,
      direction,
      geometry: {
        position: { x: frame.left, y: frame.top },
        size: { width: frame.width, height: frame.height }
      }
    }
    event.currentTarget.setPointerCapture(event.pointerId)
  }

  const handleResizeMove = (event: PointerEvent<HTMLDivElement>) => {
    const resize = resizeRef.current
    if (!resize) return
    const next = resizeChatWindowGeometry(
      resize.geometry,
      resize.direction,
      {
        x: event.clientX - resize.pointerX,
        y: event.clientY - resize.pointerY
      },
      chatWindowBounds()
    )
    setUserPosition(next.position)
    setCustomSize(next.size)
  }

  const handleResizeEnd = (event: PointerEvent<HTMLDivElement>) => {
    resizeRef.current = null
    if (event.currentTarget.hasPointerCapture(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId)
    }
  }

  const expandedGeometry = expanded ? expandedChatWindowGeometry(chatWindowBounds()) : null
  const activePosition = userPosition ?? anchor.position
  const windowStyle: CSSProperties = expandedGeometry
    ? {
        left: expandedGeometry.position.x,
        top: expandedGeometry.position.y,
        width: expandedGeometry.size.width,
        height: expandedGeometry.size.height
      }
    : customSize
      ? {
          left: activePosition.x,
          top: activePosition.y,
          width: customSize.width,
          height: customSize.height
        }
      : {
          left: activePosition.x,
          top: activePosition.y,
          width: anchor.width
        }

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
      style={windowStyle}
      className={cn(
        'border-input text-foreground fixed z-[60] flex min-h-0 flex-col overflow-hidden rounded-xl border shadow-md',
        'has-[[data-slot=input-group-control]:focus-visible]:border-ring has-[[data-slot=input-group-control]:focus-visible]:ring-ring/20 has-[[data-slot=input-group-control]:focus-visible]:ring-2',
        isCompact
          ? 'bg-control h-auto'
          : 'bg-background h-[min(36rem,calc(100dvh-var(--titlebar-height)-1rem))]'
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
        onDoubleClick={handleBarDoubleClick}
        onKeyDown={handleMoveKey}
        onPointerDown={handleDragStart}
        onPointerMove={handleDragMove}
        onPointerUp={handleDragEnd}
        onPointerCancel={handleDragEnd}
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
            onClick={handleToggleExpand}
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
        active={open}
        agentName={agentName}
        url={url}
        chatbotIds={chatbotIds}
        configId={configId}
        onConfigId={onConfigId}
        pendingPrompt={pendingPrompt}
        onConsumePrompt={onConsumePrompt}
        compactEmpty={isCompact}
        onHasMessagesChange={setHasMessages}
      />

      {!expanded
        ? RESIZE_ZONES.map((zone) => (
            <div
              key={zone.direction}
              aria-hidden
              data-chat-resize-direction={zone.direction}
              className={cn('absolute z-20 touch-none', zone.className)}
              onPointerDown={handleResizeStart}
              onPointerMove={handleResizeMove}
              onPointerUp={handleResizeEnd}
              onPointerCancel={handleResizeEnd}
            />
          ))
        : null}
    </section>
  )
}
