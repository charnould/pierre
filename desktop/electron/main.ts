import { existsSync } from 'fs'
import { dirname, join } from 'path'
import { fileURLToPath, pathToFileURL } from 'url'

import { app, autoUpdater, BrowserWindow, powerMonitor, session, shell } from 'electron'
import log from 'electron-log'
import { updateElectronApp } from 'update-electron-app'

import { LOGIN_WINDOW_BOUNDS, SESSION_WINDOW_MIN_SIZE } from '../src/shared/lib/ui-settings/schema'
import { updaterOptions } from './auto-updater'
import { registerAuthHandlers } from './ipc/auth/register-handlers'
import { APP_UPDATE_STATE_EVENT, FOUND_IN_PAGE_EVENT } from './ipc/channels'
import { registerDictationHandlers } from './ipc/dictation/register-handlers'
import { registerHttpHandlers } from './ipc/http/register-handlers'
import { registerKnowledgeHandlers } from './ipc/knowledge/register-handlers'
import { registerMascotHandlers } from './ipc/mascot/register-handlers'
import { registerSettingsHandlers } from './ipc/settings/register-handlers'
import {
  abortAllStreams,
  abortStreamsForSender,
  registerStreamHandlers
} from './ipc/stream/register-handlers'
import { isAllowedExternalUrl } from './ipc/system/external-url'
import { registerSystemHandlers } from './ipc/system/register-handlers'
import { registerUsersHandlers } from './ipc/users/register-handlers'
import { appWindowAllowedOrigins, attachWindowGuards } from './lib/window-guards'
import { createMascotController, type MascotController } from './mascot-window'
import { type AppUpdater, createAppUpdater } from './services/app-update'
import { fetchInboxUnreadCount } from './services/fetch-inbox-unread-count'
import { logMainError } from './services/logging'
import {
  createNotificationBadgePoller,
  type NotificationBadgePoller,
  readSettingsUrl
} from './services/notification-badge-poller'
import { seedMissingUiSettingsDefaults } from './services/seed-ui-settings-defaults'
import { createSettingsStore } from './services/settings-store'
import {
  attachWindowStatePersistence,
  centerWindowBounds,
  resolveInitialWindowBoundsOnScreen,
  type WindowStateHandle
} from './services/window-state'
import { handleSquirrelStartup } from './squirrel-startup'
import { WINDOW_CHROME } from './window-chrome'

const IS_SQUIRREL_STARTUP = handleSquirrelStartup({ quit: () => app.quit() })

const MODULE_DIR = dirname(fileURLToPath(import.meta.url))
const PARTITION = 'persist:pierre'

let win: BrowserWindow | null = null
let mascot: MascotController | null = null
let badgePoller: NotificationBadgePoller | null = null
let appUpdater: AppUpdater | null = null
let forceQuit = false
let windowStateHandle: WindowStateHandle | null = null
let uiSettingsPath = ''
let store: ReturnType<typeof createSettingsStore> | null = null

function createWindow() {
  const iconPath = (() => {
    if (process.platform === 'win32') {
      return app.isPackaged
        ? join(process.resourcesPath, 'icon.ico')
        : join(MODULE_DIR, '../../src/assets/icons/windows/icon.ico')
    }
    if (process.platform === 'linux') {
      return app.isPackaged
        ? join(process.resourcesPath, '512x512.png')
        : join(MODULE_DIR, '../../src/assets/icons/linux/icons/512x512.png')
    }
    return undefined
  })()

  const preloadPath = join(MODULE_DIR, '../preload/index.js')
  if (!existsSync(preloadPath)) {
    logMainError(
      'preload-missing',
      new Error(`Preload not found at ${preloadPath}. Run: bun desktop:dev`)
    )
  }

  const raw = store?.readUiSettingsRaw() ?? {}
  const sessionBounds = resolveInitialWindowBoundsOnScreen(raw)

  if (store) {
    // Always seed the session size — never the compact login shell.
    void seedMissingUiSettingsDefaults(store, sessionBounds)
  }

  const storedSettings = store?.readSettings()
  const canAutoLogin = Boolean(
    typeof storedSettings?.['url'] === 'string' && storedSettings['url'].trim()
  )
  const bounds = canAutoLogin ? sessionBounds : centerWindowBounds(LOGIN_WINDOW_BOUNDS)
  const minimumSize = canAutoLogin ? SESSION_WINDOW_MIN_SIZE : LOGIN_WINDOW_BOUNDS

  win = new BrowserWindow({
    width: bounds.width,
    height: bounds.height,
    ...(bounds.x !== undefined && bounds.y !== undefined ? { x: bounds.x, y: bounds.y } : {}),
    minWidth: minimumSize.width,
    minHeight: minimumSize.height,
    title: '',
    ...(iconPath ? { icon: iconPath } : {}),
    ...WINDOW_CHROME,
    webPreferences: {
      preload: preloadPath,
      contextIsolation: true,
      nodeIntegration: false,
      partition: PARTITION,
      webSecurity: app.isPackaged
    },
    show: false
  })

  const rendererHtmlPath = join(MODULE_DIR, '../renderer/index.html')
  const devUrl = process.env['ELECTRON_RENDERER_URL']
  attachWindowGuards(win.webContents, {
    allowedOrigins: devUrl ? appWindowAllowedOrigins().filter((o) => o !== 'file:') : [],
    allowedUrls: [pathToFileURL(rendererHtmlPath).href],
    onExternal: (url) => {
      // Page-supplied: a denied popup hands us whatever the document asked for.
      if (!isAllowedExternalUrl(url)) return
      void shell.openExternal(url.trim()).catch((error) => logMainError('open-external', error))
    }
  })

  const webContentsId = win.webContents.id
  win.webContents.on('destroyed', () => abortStreamsForSender(webContentsId))
  win.webContents.on('did-start-navigation', (_event, _url, isInPlace, isMainFrame) => {
    if (isMainFrame && !isInPlace) abortStreamsForSender(webContentsId)
  })

  // Sans ça, Chromium retombe sur l'URL ou le chemin du fichier chargé.
  win.on('page-title-updated', (event) => event.preventDefault())

  win.webContents.on('found-in-page', (_event, result) => {
    if (!win || win.isDestroyed()) return
    win.webContents.send(FOUND_IN_PAGE_EVENT, result)
  })

  windowStateHandle?.dispose()
  windowStateHandle = store && win ? attachWindowStatePersistence(win, store) : null
  if (!canAutoLogin) {
    win.setResizable(false)
    windowStateHandle?.setPersistEnabled(false)
  }

  if (devUrl) {
    void win.loadURL(devUrl)
  } else {
    void win.loadFile(rendererHtmlPath)
  }

  win.once('ready-to-show', () => win?.show())

  win.on('closed', () => {
    win = null
    badgePoller?.onMainWindowClosed()
  })
}

void app.whenReady().then(() => {
  if (IS_SQUIRREL_STARTUP) return

  if (process.platform === 'darwin' && !app.isPackaged) {
    const dockIconPath = join(MODULE_DIR, '../../src/assets/icons/macos/512x512.png')
    if (existsSync(dockIconPath)) app.dock?.setIcon(dockIconPath)
  }

  const userData = app.getPath('userData')
  const settingsPath = join(userData, 'settings.json')
  uiSettingsPath = join(userData, 'ui-settings.json')
  store = createSettingsStore(settingsPath, uiSettingsPath)

  const mascotPreloadPath = join(MODULE_DIR, '../preload/mascot.js')

  const ses = session.fromPartition(PARTITION)
  ses.setPermissionRequestHandler((webContents, permission, respond, details) => {
    if (!win || win.isDestroyed() || webContents !== win.webContents) {
      respond(false)
      return
    }
    const types = 'mediaTypes' in details ? details.mediaTypes : undefined
    const audio = !types || types.every((type) => type === 'audio')
    respond(permission === 'media' && audio)
  })
  session.defaultSession.setPermissionRequestHandler((_wc, _permission, respond) => respond(false))
  session
    .fromPartition('persist:external-application')
    .setPermissionRequestHandler((_wc, _permission, respond) => respond(false))

  appUpdater = createAppUpdater({
    platform: process.platform,
    isPackaged: app.isPackaged,
    autoUpdater,
    startPolling: () =>
      updateElectronApp({
        ...updaterOptions(),
        logger: log,
        notifyUser: false
      }),
    onForceQuit: () => {
      forceQuit = true
    },
    onStateChange: (state) => {
      if (state.status === 'downloaded') {
        log.log('update-downloaded', state.version ?? 'unknown')
      }
      if (!win || win.isDestroyed()) return
      win.webContents.send(APP_UPDATE_STATE_EVENT, state)
    }
  })
  appUpdater.start()

  const ipcDeps = { getStore: () => store, getWindow: () => win }
  registerDictationHandlers(PARTITION, ipcDeps)
  registerSettingsHandlers(store, uiSettingsPath, {
    getWindow: () => win,
    getWindowStateHandle: () => windowStateHandle
  })
  registerAuthHandlers(PARTITION, store, () => win)
  registerHttpHandlers(PARTITION, ipcDeps)
  registerStreamHandlers(PARTITION, ipcDeps)
  registerKnowledgeHandlers(PARTITION, ipcDeps)
  registerUsersHandlers(PARTITION, ipcDeps)
  registerSystemHandlers({
    getWindow: () => win,
    getStore: () => store,
    getWindowStateHandle: () => windowStateHandle,
    getAppUpdater: () => appUpdater
  })
  registerMascotHandlers({
    getMascot: () => mascot,
    onLoggedInChange: (loggedIn) => badgePoller?.setLoggedIn(loggedIn)
  })

  createWindow()

  mascot = createMascotController({
    ensureMainWindow: () => {
      if (win && !win.isDestroyed()) return win
      createWindow()
      return win
    },
    getStore: () => store,
    quitApp: () => {
      forceQuit = true
      app.quit()
    },
    partition: PARTITION,
    preloadPath: mascotPreloadPath
  })

  badgePoller = createNotificationBadgePoller({
    getUrl: () => readSettingsUrl(store),
    hasMainWindow: () => Boolean(win && !win.isDestroyed()),
    setUnreadCount: (count) => mascot?.setUnreadCount(count),
    fetchUnreadCount: (url) => fetchInboxUnreadCount(PARTITION, url)
  })

  powerMonitor.on('suspend', () => badgePoller?.stop())
  powerMonitor.on('lock-screen', () => badgePoller?.stop())

  app.on('activate', () => {
    if (!win || win.isDestroyed()) createWindow()
  })
})

app.on('window-all-closed', () => {
  // Keep running while the mascot is still open (it outlives the main window).
  const mascotWin = mascot?.getWindow()
  if (mascotWin && !mascotWin.isDestroyed()) return
  if (process.platform !== 'darwin') app.quit()
})

app.on('before-quit', (event) => {
  // In packaged builds, Cmd+Q only closes windows: the mascot stays available,
  // and its context menu remains the explicit exit (`quitApp`). Development
  // restarts must quit fully or the dev watcher leaves stale windows behind.
  const mascotWin = mascot?.getWindow()
  if (
    app.isPackaged &&
    !forceQuit &&
    mascotWin &&
    !mascotWin.isDestroyed() &&
    mascotWin.isVisible()
  ) {
    event.preventDefault()
    for (const other of BrowserWindow.getAllWindows()) {
      if (other !== mascotWin) other.close()
    }
    return
  }

  abortAllStreams()
  appUpdater?.stop()
  appUpdater = null
  badgePoller?.stop()
  badgePoller = null
  mascot?.destroy()
  mascot = null
})
