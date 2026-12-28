import { dirname, join } from 'path'
import { fileURLToPath } from 'url'

import { app, BrowserWindow, Menu, screen } from 'electron'

import {
  DEFAULT_MASCOT_BADGE_COLOR,
  DEFAULT_MASCOT_COLOR,
  DEFAULT_MASCOT_SHAPE,
  type MascotLook,
  parseMascotColor,
  parseMascotShape
} from '../src/mascot/look'
import {
  clampMascotSize,
  type MascotSettings,
  mascotWindowExtent,
  resolveMascotSettings,
  resolveUiSettingsFromRaw,
  type UiSettings
} from '../src/shared/lib/ui-settings/schema'
import {
  MASCOT_LOOK_EVENT,
  MASCOT_OPEN_NOTIFICATIONS_EVENT,
  MASCOT_UNREAD_COUNT_EVENT
} from './ipc/channels'
import { appWindowAllowedOrigins, attachWindowGuards } from './lib/window-guards'
import { logMainError } from './services/logging'
import type { SettingsStore } from './services/settings-store'

const MASCOT_SCREEN_MARGIN = 24
const MODULE_DIR = dirname(fileURLToPath(import.meta.url))

export type MascotController = {
  setUnreadCount: (count: number, options?: { orbit?: boolean }) => void
  activate: () => void
  setBounds: (params: {
    x?: number
    y?: number
    dx?: number
    dy?: number
    persist?: boolean
  }) => void
  setEnabled: (enabled: boolean) => Promise<UiSettings>
  setSize: (params: { size: number; persist?: boolean }) => void
  setLook: (params: {
    shape?: string
    color?: string
    badgeColor?: string
    persist?: boolean
  }) => void
  showMenu: () => void
  syncVisibility: (loggedIn: boolean) => void
  destroy: () => void
  getWindow: () => BrowserWindow | null
}

type MascotControllerOptions = {
  ensureMainWindow: () => BrowserWindow | null
  getStore: () => SettingsStore | null
  quitApp: () => void
  partition: string
  preloadPath: string
}

function clampMascotPosition(x: number, y: number, size: number) {
  const { workArea } = screen.getDisplayNearestPoint({ x, y })
  return {
    x: Math.min(Math.max(Math.round(x), workArea.x), workArea.x + workArea.width - size),
    y: Math.min(Math.max(Math.round(y), workArea.y), workArea.y + workArea.height - size)
  }
}

export function createMascotController(opts: MascotControllerOptions): MascotController {
  let mascotWin: BrowserWindow | null = null
  let unreadCount = 0
  let unreadOrbit = true
  let loggedIn = false

  function liveWindow() {
    return mascotWin && !mascotWin.isDestroyed() ? mascotWin : null
  }
  function readMascot() {
    const store = opts.getStore()
    return resolveMascotSettings(store ? resolveUiSettingsFromRaw(store.readUiSettingsRaw()) : null)
  }
  function persistMascot(tag: string, patch: Partial<MascotSettings>) {
    const store = opts.getStore()
    if (store) void store.patchMascotSerialized(patch).catch((e) => logMainError(tag, e))
  }

  const initial = readMascot()
  let look: MascotLook = {
    shape: initial.shape ?? DEFAULT_MASCOT_SHAPE,
    color: initial.color ?? DEFAULT_MASCOT_COLOR,
    badgeColor: initial.badgeColor ?? DEFAULT_MASCOT_BADGE_COLOR
  }
  function shouldShow() {
    return loggedIn && readMascot().enabled
  }
  function pushUnread(win: BrowserWindow) {
    return win.webContents.send(MASCOT_UNREAD_COUNT_EVENT, {
      count: unreadCount,
      orbit: unreadOrbit
    })
  }
  function pushLook(win: BrowserWindow) {
    return win.webContents.send(MASCOT_LOOK_EVENT, look)
  }

  function ensureWindow(): BrowserWindow | null {
    const existing = liveWindow()
    if (existing) return existing
    const mascot = readMascot()
    const extent = mascotWindowExtent(mascot.size)
    const { workArea } = screen.getPrimaryDisplay()
    const fallbackX = workArea.x + workArea.width - extent - MASCOT_SCREEN_MARGIN
    const fallbackY = workArea.y + workArea.height - extent - MASCOT_SCREEN_MARGIN
    const position = clampMascotPosition(mascot.x ?? fallbackX, mascot.y ?? fallbackY, extent)

    try {
      mascotWin = new BrowserWindow({
        width: extent,
        height: extent,
        x: position.x,
        y: position.y,
        frame: false,
        transparent: true,
        backgroundColor: '#00000000',
        alwaysOnTop: true,
        resizable: false,
        maximizable: false,
        minimizable: false,
        fullscreenable: false,
        skipTaskbar: true,
        hasShadow: false,
        show: false,
        focusable: true,
        webPreferences: {
          preload: opts.preloadPath,
          contextIsolation: true,
          nodeIntegration: false,
          partition: opts.partition,
          webSecurity: app.isPackaged
        }
      })
    } catch (error) {
      logMainError('mascot-window-create', error)
      mascotWin = null
      return null
    }

    attachWindowGuards(mascotWin.webContents, {
      allowedOrigins: appWindowAllowedOrigins()
    })
    mascotWin.setAlwaysOnTop(true, 'floating')
    mascotWin.setVisibleOnAllWorkspaces(true, {
      visibleOnFullScreen: true,
      skipTransformProcessType: true
    })
    mascotWin.on('closed', () => {
      mascotWin = null
    })
    if (process.env['ELECTRON_RENDERER_URL']) {
      void mascotWin.loadURL(`${process.env['ELECTRON_RENDERER_URL']}/mascot.html`)
    } else {
      void mascotWin.loadFile(join(MODULE_DIR, '../renderer/mascot.html'))
    }
    mascotWin.webContents.on('did-finish-load', () => {
      const win = liveWindow()
      if (win) {
        pushUnread(win)
        pushLook(win)
      }
    })
    return mascotWin
  }

  function refreshVisibility() {
    if (!shouldShow()) {
      liveWindow()?.hide()
      return
    }
    const win = ensureWindow()
    if (!win) return
    if (!win.isVisible()) win.showInactive()
    pushUnread(win)
    pushLook(win)
  }

  const controller: MascotController = {
    setUnreadCount(count, options) {
      unreadCount = Math.max(0, Math.floor(count))
      if (options?.orbit !== undefined) unreadOrbit = options.orbit
      const win = liveWindow()
      if (win?.isVisible()) pushUnread(win)
    },
    activate() {
      const main = opts.ensureMainWindow()
      if (!main || main.isDestroyed()) return
      if (main.isMinimized()) main.restore()
      main.show()
      main.focus()
      const targetMain = main
      function openNotifications() {
        if (!targetMain.isDestroyed()) targetMain.webContents.send(MASCOT_OPEN_NOTIFICATIONS_EVENT)
      }
      if (main.webContents.isLoadingMainFrame())
        main.webContents.once('did-finish-load', openNotifications)
      else openNotifications()
    },
    setBounds({ x, y, dx = 0, dy = 0, persist = false }) {
      const win = liveWindow() ?? (shouldShow() ? ensureWindow() : null)
      if (!win) return
      const [cx = 0, cy = 0] = win.getPosition()
      const [width = 0] = win.getSize()
      const next = clampMascotPosition(x ?? cx + dx, y ?? cy + dy, width)
      win.setPosition(next.x, next.y)
      if (persist) persistMascot('mascot-persist-position', next)
    },
    async setEnabled(enabled) {
      const store = opts.getStore()
      const next = store
        ? await store.patchMascotSerialized({ enabled })
        : resolveUiSettingsFromRaw({})
      refreshVisibility()
      return next
    },
    setSize({ size, persist = false }) {
      const next = clampMascotSize(size)
      const win = liveWindow()
      if (win) {
        const extent = mascotWindowExtent(next)
        win.setSize(extent, extent)
        const [cx = 0, cy = 0] = win.getPosition()
        const pos = clampMascotPosition(cx, cy, extent)
        win.setPosition(pos.x, pos.y)
      }
      if (persist) persistMascot('mascot-persist-size', { size: next })
    },
    setLook({ shape, color, badgeColor, persist = false }) {
      look = {
        shape: parseMascotShape(shape) ?? look.shape,
        color: parseMascotColor(color) ?? look.color,
        badgeColor: parseMascotColor(badgeColor) ?? look.badgeColor
      }
      const win = liveWindow()
      if (win) pushLook(win)
      if (persist) persistMascot('mascot-persist-look', look)
    },
    showMenu() {
      const win = liveWindow()
      if (!win) return
      Menu.buildFromTemplate([
        { label: 'Ouvrir Pierre', click: () => controller.activate() },
        {
          label: 'Masquer le compagnon',
          click: () => void controller.setEnabled(false)
        },
        { type: 'separator' },
        { label: 'Quitter Pierre', click: () => opts.quitApp() }
      ]).popup({ window: win })
    },
    syncVisibility(nextLoggedIn) {
      loggedIn = nextLoggedIn
      refreshVisibility()
    },
    destroy() {
      liveWindow()?.destroy()
      mascotWin = null
    },
    getWindow: liveWindow
  }

  return controller
}
