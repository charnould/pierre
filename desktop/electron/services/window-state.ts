import { type BrowserWindow, screen } from 'electron'

import { SURFACE_BASE_HEX } from '../../src/shared/lib/surface-colors'
import {
  clampSessionWindowSize,
  DEFAULT_WINDOW_BOUNDS,
  LOGIN_WINDOW_BOUNDS,
  SESSION_WINDOW_MIN_SIZE
} from '../../src/shared/lib/ui-settings/schema'
import type { SettingsStore } from './settings-store'
import {
  computeCenteredPosition,
  parseWindowBoundsFromSettings,
  type WindowBounds
} from './window-bounds'

const PERSIST_DEBOUNCE_MS = 400
const MIN_VISIBLE_PX = 100
const AUTH_LAYOUT_TWEEN_MS = 280
const AUTH_LAYOUT_NATIVE_FALLBACK_MS = 420

type Rect = { x: number; y: number; width: number; height: number }
let authLayoutAnimToken = 0

export function centerWindowBounds(size: { width: number; height: number }): WindowBounds {
  const { x, y } = computeCenteredPosition(
    screen.getPrimaryDisplay().workArea,
    size.width,
    size.height
  )
  return { width: size.width, height: size.height, x, y }
}

function ensureBoundsOnScreen(bounds: WindowBounds): WindowBounds {
  const { width, height } = clampSessionWindowSize(bounds.width, bounds.height)
  if (bounds.x === undefined || bounds.y === undefined) return { width, height }
  const area = screen.getDisplayMatching({
    x: bounds.x,
    y: bounds.y,
    width,
    height
  }).workArea
  let { x, y } = bounds
  const overlapW = Math.min(x + width, area.x + area.width) - Math.max(x, area.x)
  const overlapH = Math.min(y + height, area.y + area.height) - Math.max(y, area.y)
  if (overlapW < MIN_VISIBLE_PX || overlapH < MIN_VISIBLE_PX) {
    x = area.x + Math.round((area.width - width) / 2)
    y = area.y + Math.round((area.height - height) / 2)
  }
  return {
    x: Math.max(area.x, Math.min(x, area.x + area.width - width)),
    y: Math.max(area.y, Math.min(y, area.y + area.height - height)),
    width,
    height
  }
}

export function resolveInitialWindowBoundsOnScreen(raw: Record<string, unknown>): WindowBounds {
  return ensureBoundsOnScreen(
    parseWindowBoundsFromSettings(raw) ?? centerWindowBounds(DEFAULT_WINDOW_BOUNDS)
  )
}

function toRect(win: BrowserWindow, bounds: WindowBounds, clampSession = true): Rect {
  const adjusted = clampSession ? ensureBoundsOnScreen(bounds) : bounds
  const current = win.getBounds()
  return {
    x: adjusted.x ?? current.x,
    y: adjusted.y ?? current.y,
    width: adjusted.width,
    height: adjusted.height
  }
}

function rectsNearlyEqual(a: Rect, b: Rect): boolean {
  return (
    Math.abs(a.x - b.x) <= 1 &&
    Math.abs(a.y - b.y) <= 1 &&
    Math.abs(a.width - b.width) <= 1 &&
    Math.abs(a.height - b.height) <= 1
  )
}

async function setWindowFrozen(win: BrowserWindow, frozen: boolean): Promise<void> {
  if (win.isDestroyed() || win.webContents.isDestroyed()) return
  const display = frozen ? 'none' : ''
  const bg = frozen ? SURFACE_BASE_HEX : ''
  try {
    await win.webContents.executeJavaScript(
      `(() => { const r = document.getElementById('root'); if (r) r.style.display = '${display}'; document.documentElement.style.background = '${bg}'; document.body.style.background = '${bg}'; })()`,
      true
    )
  } catch {
    // Best-effort.
  }
}

function animateBoundsTo(win: BrowserWindow, target: Rect): Promise<void> {
  const token = ++authLayoutAnimToken
  if (rectsNearlyEqual(win.getBounds(), target)) return Promise.resolve()

  if (process.platform === 'darwin') {
    return new Promise((resolve) => {
      let settled = false
      function finish() {
        if (settled || token !== authLayoutAnimToken) return
        settled = true
        win.removeListener('resized', finish)
        resolve()
      }
      win.once('resized', finish)
      win.setBounds(target, true)
      setTimeout(finish, AUTH_LAYOUT_NATIVE_FALLBACK_MS)
    })
  }

  return new Promise((resolve) => {
    const start = win.getBounds()
    const t0 = performance.now()
    function tick() {
      if (token !== authLayoutAnimToken || win.isDestroyed()) return resolve()
      const t = Math.min(1, Math.max(0, (performance.now() - t0) / AUTH_LAYOUT_TWEEN_MS))
      const p = 1 - (1 - t) ** 3
      win.setBounds({
        x: Math.round(start.x + (target.x - start.x) * p),
        y: Math.round(start.y + (target.y - start.y) * p),
        width: Math.round(start.width + (target.width - start.width) * p),
        height: Math.round(start.height + (target.height - start.height) * p)
      })
      if (p < 1) setImmediate(tick)
      else resolve()
    }
    tick()
  })
}

export type WindowStateHandle = {
  runWithoutPersist: (fn: () => void) => void
  setPersistEnabled: (enabled: boolean) => void
  dispose: () => void
}

export async function applyAuthWindowLayout(
  win: BrowserWindow | null,
  options: {
    loggedIn: boolean
    uiSettingsRaw: Record<string, unknown>
    handle?: WindowStateHandle | null
    beforeAnimate?: () => Promise<void>
  }
): Promise<void> {
  if (!win || win.isDestroyed()) return
  const { loggedIn, uiSettingsRaw, handle, beforeAnimate } = options
  const target = toRect(
    win,
    loggedIn
      ? resolveInitialWindowBoundsOnScreen(uiSettingsRaw)
      : centerWindowBounds(LOGIN_WINDOW_BOUNDS),
    loggedIn
  )
  handle?.setPersistEnabled(false)
  if (!loggedIn) win.setMinimumSize(LOGIN_WINDOW_BOUNDS.width, LOGIN_WINDOW_BOUNDS.height)

  const targetWin = win
  function finalize() {
    if (targetWin.isDestroyed()) return
    if (loggedIn)
      targetWin.setMinimumSize(SESSION_WINDOW_MIN_SIZE.width, SESSION_WINDOW_MIN_SIZE.height)
    targetWin.setResizable(loggedIn)
    if (loggedIn) handle?.setPersistEnabled(true)
  }

  if (rectsNearlyEqual(win.getBounds(), target)) {
    finalize()
    return
  }

  win.setResizable(false)
  await setWindowFrozen(win, true)
  try {
    await beforeAnimate?.()
    await animateBoundsTo(win, target)
  } finally {
    await setWindowFrozen(win, false)
    finalize()
  }
}

export function applyWindowBoundsFromSettings(
  win: BrowserWindow | null,
  raw: Record<string, unknown>,
  handle?: WindowStateHandle | null
): void {
  if (!win || win.isDestroyed()) return
  const bounds = parseWindowBoundsFromSettings(raw)
  if (!bounds) return
  const targetWin = win
  const targetBounds = bounds
  function apply() {
    return targetWin.setBounds(toRect(targetWin, targetBounds))
  }
  if (handle) handle.runWithoutPersist(apply)
  else apply()
}

export function attachWindowStatePersistence(
  win: BrowserWindow,
  store: SettingsStore
): WindowStateHandle {
  let suppressPersist = false
  let persistEnabled = true
  let debounceTimer: ReturnType<typeof setTimeout> | null = null

  function clearDebounce() {
    if (!debounceTimer) return
    clearTimeout(debounceTimer)
    debounceTimer = null
  }

  function schedulePersist() {
    if (!persistEnabled || suppressPersist) return
    clearDebounce()
    debounceTimer = setTimeout(() => {
      debounceTimer = null
      if (!persistEnabled || suppressPersist || win.isDestroyed()) return
      const [width, height] = win.getSize()
      const [x, y] = win.getPosition()
      void store.patchWindowSerialized({ width, height, x, y })
    }, PERSIST_DEBOUNCE_MS)
  }

  win.on('resize', schedulePersist)
  win.on('move', schedulePersist)

  return {
    runWithoutPersist(fn) {
      suppressPersist = true
      try {
        fn()
      } finally {
        suppressPersist = false
      }
    },
    setPersistEnabled(enabled) {
      persistEnabled = enabled
      if (!enabled) clearDebounce()
    },
    dispose() {
      clearDebounce()
      if (!win.isDestroyed()) {
        win.removeListener('resize', schedulePersist)
        win.removeListener('move', schedulePersist)
      }
    }
  }
}
