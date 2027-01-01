import type { KeyboardEvent, PointerEvent } from 'react'

const DRAG_THRESHOLD = 4
const SNAP_DISTANCE = 32
const KEY_STEP = 16
const ARROWS: Partial<Record<string, [number, number]>> = {
  ArrowLeft: [-KEY_STEP, 0],
  ArrowRight: [KEY_STEP, 0],
  ArrowUp: [0, -KEY_STEP],
  ArrowDown: [0, KEY_STEP]
}

/*
 * Position du composer flottant. Tout s’écrit sur l’élément, sans rendu React ; `globals.css` borne
 * les valeurs. On repart donc toujours de la position affichée, pas de la dernière valeur écrite.
 */
function findComposer(from: Element) {
  return from.closest<HTMLElement>('[data-floating-composer]')
}
function readOffset(composer: HTMLElement) {
  const rect = composer.getBoundingClientRect()
  const rest = Number.parseFloat(getComputedStyle(composer).bottom) || 0
  return {
    x: rect.left + rect.width / 2 - window.innerWidth / 2,
    y: rect.bottom + rest - window.innerHeight
  }
}
function writeOffset(composer: HTMLElement, x: number, y: number) {
  composer.style.setProperty('--composer-x', `${x}px`)
  composer.style.setProperty('--composer-y', `${y}px`)
}

export function resetOffset(from: Element) {
  const composer = findComposer(from)
  if (!composer) return
  composer.dataset['returning'] = ''
  writeOffset(composer, 0, 0)
}

export function moveWithArrows(e: KeyboardEvent<HTMLElement>) {
  const step = ARROWS[e.key]
  const composer = step && findComposer(e.currentTarget)
  if (!composer) return
  e.preventDefault()
  delete composer.dataset['returning']
  const { x, y } = readOffset(composer)
  writeOffset(composer, x + step[0], y + step[1])
}

/** À brancher sur `onPointerDown` d’une zone qui se saisit. Sans déplacement, c’est un clic. */
export function startDrag(e: PointerEvent<HTMLElement>, onClick?: () => void) {
  const { clientX, clientY, pointerId, target, currentTarget } = e
  const composer = findComposer(currentTarget)
  if (
    !composer ||
    e.button !== 0 ||
    // Un menu ouvert par la barre remonte aussi jusqu’ici, par React.
    !(target instanceof Element && currentTarget.contains(target)) ||
    target.closest('button') ||
    (target instanceof HTMLTextAreaElement && target.value)
  )
    return
  const bar = composer
  const canMove = bar.dataset['enlarged'] === undefined
  const start = readOffset(bar)
  const gesture = new AbortController()
  let isDragging = false

  function move(event: globalThis.PointerEvent) {
    if (event.pointerId !== pointerId || !canMove) return
    const [dx, dy] = [event.clientX - clientX, event.clientY - clientY]
    if (!isDragging) {
      if (Math.hypot(dx, dy) < DRAG_THRESHOLD) return
      isDragging = true
      bar.setPointerCapture(pointerId)
      bar.dataset['dragging'] = ''
      delete bar.dataset['returning']
    }
    writeOffset(bar, start.x + dx, start.y + dy)
  }
  function end(event: globalThis.PointerEvent) {
    if (event.pointerId !== pointerId) return
    gesture.abort()
    if (!isDragging) {
      if (event.type === 'pointerup') onClick?.()
      return
    }
    delete bar.dataset['dragging']
    const { x, y } = readOffset(bar)
    if (Math.hypot(x, y) < SNAP_DISTANCE) resetOffset(bar)
  }

  const { signal } = gesture
  window.addEventListener('pointermove', move, { signal })
  window.addEventListener('pointerup', end, { signal })
  window.addEventListener('pointercancel', end, { signal })
}
