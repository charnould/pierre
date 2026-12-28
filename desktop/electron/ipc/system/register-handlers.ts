import { existsSync } from 'fs'
import { dirname, join } from 'path'
import { fileURLToPath, pathToFileURL } from 'url'

import { classifyLaunchTarget } from '@pierre/shared/external-application'
import {
  app,
  type BrowserWindow as BW,
  BrowserWindow,
  clipboard,
  ipcMain,
  shell,
  systemPreferences,
  type WebContents
} from 'electron'

import { SURFACE_BASE_HEX } from '../../../src/shared/lib/surface-colors'
import {
  DEFAULT_WINDOW_BOUNDS,
  LOGIN_WINDOW_BOUNDS
} from '../../../src/shared/lib/ui-settings/schema'
import { assertWindowMainFrameSender } from '../../lib/ipc-sender'
import { attachWindowGuards } from '../../lib/window-guards'
import type { AppUpdater } from '../../services/app-update'
import { logMainError } from '../../services/logging'
import type { SettingsStore } from '../../services/settings-store'
import {
  applyAuthWindowLayout,
  centerWindowBounds,
  type WindowStateHandle
} from '../../services/window-state'
import { AUTH_WINDOW_LAYOUT_SWAP_EVENT, IPC_CHANNEL } from '../channels'
import { buildReportInjectScript } from './automation-report'
import {
  buildExternalApplicationErrorHtml,
  buildExternalApplicationInjectScript,
  EXTERNAL_APPLICATION_PARTITION
} from './external-application-inject'
import { isAllowedExternalLaunchTarget, isAllowedExternalUrl } from './external-url'

const MODULE_DIR = dirname(fileURLToPath(import.meta.url))
const AUTH_UI_SWAP_ACK_MS = 250
const MICROPHONE_PRIVACY: Partial<Record<NodeJS.Platform, string>> = {
  darwin: 'x-apple.systempreferences:com.apple.preference.security?Privacy_Microphone',
  win32: 'ms-settings:privacy-microphone'
}

type SystemHandlersContext = {
  getWindow: () => BW | null
  getStore: () => SettingsStore | null
  getWindowStateHandle: () => WindowStateHandle | null
  getAppUpdater: () => AppUpdater | null
}

function reportShellPath(): string {
  return app.isPackaged
    ? join(process.resourcesPath, 'report', 'shell.html')
    : join(MODULE_DIR, '../report/shell.html')
}

function waitForAuthWindowUiSwap(wc: WebContents, loggedIn: boolean): Promise<void> {
  return new Promise((resolve) => {
    if (wc.isDestroyed()) return resolve()
    function finish() {
      clearTimeout(timer)
      ipcMain.removeListener(IPC_CHANNEL.system.authWindowLayoutSwapAck, finish)
      resolve()
    }
    const timer = setTimeout(finish, AUTH_UI_SWAP_ACK_MS)
    ipcMain.once(IPC_CHANNEL.system.authWindowLayoutSwapAck, finish)
    wc.send(AUTH_WINDOW_LAYOUT_SWAP_EVENT, { loggedIn })
  })
}

function createModalChild(
  parent: BW,
  options: {
    backgroundColor: string
    partition?: string
    framelessOnNonMac?: boolean
  }
): BrowserWindow {
  const [width, height] = parent.getSize()
  const nonMacOverlay = options.framelessOnNonMac && process.platform !== 'darwin'
  const child = new BrowserWindow({
    parent,
    modal: true,
    width,
    height,
    backgroundColor: options.backgroundColor,
    ...(nonMacOverlay
      ? {
          titleBarStyle: 'hidden' as const,
          titleBarOverlay: {
            color: '#ffffff',
            symbolColor: '#141414',
            height: 32
          },
          minimizable: false,
          autoHideMenuBar: true
        }
      : {}),
    webPreferences: {
      contextIsolation: true,
      nodeIntegration: false,
      ...(options.partition ? { partition: options.partition } : {})
    },
    show: false
  })
  if (nonMacOverlay) child.removeMenu()
  return child
}

export function registerSystemHandlers(ctx: SystemHandlersContext): void {
  function liveWindow() {
    const win = ctx.getWindow()
    return win && !win.isDestroyed() ? win : null
  }

  ipcMain.handle(IPC_CHANNEL.system.writeClipboard, async (_, text: string) => {
    await clipboard.writeText(text)
    return true
  })

  ipcMain.handle(IPC_CHANNEL.system.openExternal, async (_, url: string) => {
    if (!isAllowedExternalUrl(url)) return false
    try {
      await shell.openExternal(url.trim())
      return true
    } catch (error) {
      logMainError('open-external', error)
      return false
    }
  })

  ipcMain.handle(IPC_CHANNEL.system.requestMicrophone, async (event) => {
    assertWindowMainFrameSender(event, ctx.getWindow)
    return process.platform !== 'darwin' ? true : systemPreferences.askForMediaAccess('microphone')
  })

  ipcMain.handle(IPC_CHANNEL.system.openMicrophoneSettings, async (event) => {
    assertWindowMainFrameSender(event, ctx.getWindow)
    const url = MICROPHONE_PRIVACY[process.platform]
    if (!url) return false
    await shell.openExternal(url)
    return true
  })

  ipcMain.handle(IPC_CHANNEL.system.setAuthWindowLayout, async (_, { loggedIn }) => {
    const nextLoggedIn = Boolean(loggedIn)
    await applyAuthWindowLayout(ctx.getWindow(), {
      loggedIn: nextLoggedIn,
      uiSettingsRaw: ctx.getStore()?.readUiSettingsRaw() ?? {},
      handle: ctx.getWindowStateHandle(),
      beforeAnimate: async () => {
        const win = liveWindow()
        if (win) await waitForAuthWindowUiSwap(win.webContents, nextLoggedIn)
      }
    })
  })

  ipcMain.handle(IPC_CHANNEL.system.resetWindowToFactory, async () => {
    const win = liveWindow()
    if (!win) return false
    const sessionBounds = centerWindowBounds(DEFAULT_WINDOW_BOUNDS)
    await ctx.getStore()?.patchWindowSerialized({
      width: sessionBounds.width,
      height: sessionBounds.height,
      x: sessionBounds.x,
      y: sessionBounds.y
    })
    const handle = ctx.getWindowStateHandle()
    handle?.setPersistEnabled(false)
    const loginBounds = centerWindowBounds(LOGIN_WINDOW_BOUNDS)
    const targetWin = win
    function applyLogin() {
      targetWin.setMinimumSize(LOGIN_WINDOW_BOUNDS.width, LOGIN_WINDOW_BOUNDS.height)
      targetWin.setResizable(false)
      targetWin.setBounds({
        x: loginBounds.x ?? 0,
        y: loginBounds.y ?? 0,
        width: loginBounds.width,
        height: loginBounds.height
      })
    }
    if (handle) handle.runWithoutPersist(applyLogin)
    else applyLogin()
    return true
  })

  ipcMain.handle(IPC_CHANNEL.system.getAppVersion, () => app.getVersion())
  ipcMain.handle(
    IPC_CHANNEL.system.checkForAppUpdates,
    () => ctx.getAppUpdater()?.checkForUpdates() ?? false
  )
  ipcMain.handle(
    IPC_CHANNEL.system.getAppUpdateState,
    () => ctx.getAppUpdater()?.getState() ?? { status: 'idle' }
  )
  ipcMain.handle(
    IPC_CHANNEL.system.dismissAppUpdateError,
    () => ctx.getAppUpdater()?.dismissError() ?? false
  )
  ipcMain.handle(IPC_CHANNEL.system.installAppUpdate, () => ctx.getAppUpdater()?.install() ?? false)

  ipcMain.handle(
    IPC_CHANNEL.system.findInPage,
    (_, text: string, options?: { forward?: boolean; findNext?: boolean; matchCase?: boolean }) => {
      const win = liveWindow()
      return win && typeof text === 'string' && text ? win.webContents.findInPage(text, options) : 0
    }
  )

  ipcMain.handle(
    IPC_CHANNEL.system.stopFindInPage,
    (_, action: 'clearSelection' | 'keepSelection' | 'activateSelection') => {
      const win = liveWindow()
      if (!win) return false
      win.webContents.stopFindInPage(action)
      return true
    }
  )

  ipcMain.handle(IPC_CHANNEL.system.fetchUrl, async (_, url: string) => {
    const trimmed = typeof url === 'string' ? url.trim() : ''
    const isContents = trimmed.startsWith('https://api.github.com/repos/charnould/pierre/contents/')
    const allowed =
      isContents ||
      trimmed.startsWith('https://charnould.github.io/pierre/') ||
      trimmed.startsWith('https://raw.githubusercontent.com/charnould/pierre/')
    if (!allowed) return null
    try {
      const response = await fetch(trimmed, {
        headers: isContents
          ? {
              Accept: 'application/vnd.github.raw',
              'User-Agent': 'pierre-desktop'
            }
          : undefined
      })
      return response.ok ? response.text() : null
    } catch (error) {
      logMainError('fetch-url', error)
      return null
    }
  })

  ipcMain.handle(IPC_CHANNEL.system.openAutomationReport, (_, { html }: { html: string }) => {
    const parent = liveWindow()
    if (!parent || typeof html !== 'string' || !html.trim()) return Promise.resolve(false)
    const shellPath = reportShellPath()
    if (!existsSync(shellPath)) {
      logMainError('automation-report-shell-missing', new Error(shellPath))
      return Promise.resolve(false)
    }

    const isDarwin = process.platform === 'darwin'
    const child = createModalChild(parent, {
      backgroundColor: isDarwin ? SURFACE_BASE_HEX : '#ffffff',
      framelessOnNonMac: true
    })
    attachWindowGuards(child.webContents, {
      allowedUrls: [pathToFileURL(shellPath).href]
    })
    child.webContents.on('before-input-event', (event, input) => {
      if (input.type === 'keyDown' && input.key === 'Escape') {
        event.preventDefault()
        child.close()
      }
    })
    child.webContents.once('did-finish-load', () => {
      void child.webContents
        .executeJavaScript(buildReportInjectScript(html, { nativeWindowControls: !isDarwin }))
        .catch((err) => logMainError('automation-report-inject', err))
        .finally(() => child.show())
    })

    return new Promise<boolean>((resolve) => {
      child.on('closed', () => resolve(true))
      void child.loadFile(shellPath).catch((err) => {
        logMainError('automation-report-load', err)
        if (!child.isDestroyed()) child.close()
        resolve(false)
      })
    })
  })

  ipcMain.handle(
    IPC_CHANNEL.system.openExternalApplication,
    async (
      _,
      params: {
        transport?: unknown
        url?: unknown
        clipboard?: unknown
        selector?: unknown
      }
    ) => {
      const transport = params?.transport
      const rawUrl = typeof params?.url === 'string' ? params.url.trim() : ''
      const clipboardText = typeof params?.clipboard === 'string' ? params.clipboard : undefined
      const selector = typeof params?.selector === 'string' ? params.selector.trim() : ''
      if (transport !== 'browser' && transport !== 'external') return false
      if (clipboardText !== undefined && !clipboardText.trim()) return false
      const target = classifyLaunchTarget(rawUrl)
      if (!target) return false

      if (transport === 'external') {
        if (selector || !isAllowedExternalLaunchTarget(target)) return false
        if (clipboardText) await clipboard.writeText(clipboardText)
        try {
          if (target.kind === 'path') return (await shell.openPath(target.path)) === ''
          await shell.openExternal(target.href)
          return true
        } catch (error) {
          logMainError('external-application-open', error)
          return false
        }
      }

      if (target.kind !== 'url') return false
      const targetUrl = new URL(target.href)
      if (targetUrl.protocol !== 'http:' && targetUrl.protocol !== 'https:') return false
      if (Boolean(clipboardText) !== Boolean(selector)) return false
      const parent = liveWindow()
      if (!parent) return false
      if (clipboardText) await clipboard.writeText(clipboardText)

      const child = createModalChild(parent, {
        backgroundColor: SURFACE_BASE_HEX,
        partition: EXTERNAL_APPLICATION_PARTITION
      })
      attachWindowGuards(child.webContents, {
        allowedOrigins: [targetUrl.origin]
      })

      let loadFailed = false
      let ready = !selector
      child.webContents.on('did-finish-load', () => {
        if (loadFailed) return
        if (!selector || !clipboardText) {
          ready = true
          child.show()
          return
        }
        void child.webContents
          .executeJavaScript(buildExternalApplicationInjectScript(clipboardText, selector))
          .then((result) => {
            ready = result === true
          })
          .catch((error) => logMainError('external-application-inject', error))
          .finally(() => child.show())
      })
      child.webContents.on(
        'did-fail-load',
        (_event, _code, _description, validatedUrl, isMainFrame) => {
          if (!isMainFrame) return
          loadFailed = true
          void child
            .loadURL(
              `data:text/html;charset=utf-8,${encodeURIComponent(
                buildExternalApplicationErrorHtml(validatedUrl || rawUrl)
              )}`
            )
            .then(() => child.show())
            .catch((error) => {
              logMainError('external-application-error-page', error)
              if (!child.isDestroyed()) child.close()
            })
        }
      )

      return new Promise<boolean>((resolve) => {
        child.on('closed', () => resolve(ready && !loadFailed))
        void child.loadURL(target.href).catch((error) => {
          logMainError('external-application-load', error)
          if (!child.isDestroyed()) child.close()
        })
      })
    }
  )
}
