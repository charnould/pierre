import type { AppUpdateState } from '../../src/shared/types/window-api'
import { shouldEnableAutoUpdater } from '../auto-updater'

const SEMVER_PATTERN = /\b(\d+\.\d+\.\d+)\b/

export function parseDownloadedUpdateVersion(
  releaseName?: string | null,
  releaseNotes?: string | null
): string | null {
  for (const candidate of [releaseName, releaseNotes]) {
    if (typeof candidate !== 'string') continue
    const match = SEMVER_PATTERN.exec(candidate)
    if (match?.[1]) return match[1]
  }
  return null
}

type AutoUpdaterLike = {
  on(event: 'before-quit-for-update', listener: () => void): unknown
  on(event: 'update-available', listener: () => void): unknown
  on(event: 'update-not-available', listener: () => void): unknown
  on(event: 'error', listener: (error: Error) => void): unknown
  on(
    event: 'update-downloaded',
    listener: (event: unknown, releaseNotes: string, releaseName: string) => void
  ): unknown
  checkForUpdates: () => void
  quitAndInstall: () => void
}

export type AppUpdater = {
  start: () => void
  stop: () => void
  checkForUpdates: () => boolean
  getState: () => AppUpdateState
  dismissError: () => boolean
  install: () => boolean
}

type AppUpdaterOptions = {
  platform: NodeJS.Platform
  isPackaged: boolean
  autoUpdater: AutoUpdaterLike
  startPolling: () => { stopUpdates: () => void }
  onForceQuit: () => void
  onStateChange: (state: AppUpdateState) => void
}

export function createAppUpdater(opts: AppUpdaterOptions): AppUpdater {
  const enabled = shouldEnableAutoUpdater(opts.platform, opts.isPackaged)
  let handle: { stopUpdates: () => void } | null = null
  let state: AppUpdateState = { status: 'idle' }
  let started = false

  function stopPolling() {
    handle?.stopUpdates()
    handle = null
  }

  function transition(next: AppUpdateState) {
    state = next
    opts.onStateChange(next)
  }

  return {
    start() {
      if (!enabled || started) return
      started = true

      opts.autoUpdater.on('before-quit-for-update', () => {
        opts.onForceQuit()
      })

      opts.autoUpdater.on('update-available', () => {
        if (state.status === 'downloading' || state.status === 'downloaded') return
        transition({ status: 'downloading' })
      })

      opts.autoUpdater.on('update-not-available', () => {
        if (state.status === 'downloading') transition({ status: 'idle' })
      })

      opts.autoUpdater.on('error', () => {
        if (state.status === 'downloading') transition({ status: 'error' })
      })

      opts.autoUpdater.on('update-downloaded', (_event, releaseNotes, releaseName) => {
        stopPolling()
        transition({
          status: 'downloaded',
          version: parseDownloadedUpdateVersion(releaseName, releaseNotes)
        })
      })

      const nextHandle = opts.startPolling()
      if (state.status === 'downloaded') {
        nextHandle.stopUpdates()
      } else {
        handle = nextHandle
      }
    },

    stop() {
      stopPolling()
    },

    checkForUpdates() {
      if (!enabled) return false
      if (state.status === 'downloading' || state.status === 'downloaded') return true
      const retrying = state.status === 'error'
      if (retrying) transition({ status: 'downloading' })
      try {
        opts.autoUpdater.checkForUpdates()
        return true
      } catch {
        if (retrying) transition({ status: 'error' })
        return false
      }
    },

    getState() {
      return state
    },

    dismissError() {
      if (state.status !== 'error') return false
      transition({ status: 'idle' })
      return true
    },

    install() {
      if (!enabled || state.status !== 'downloaded') return false
      stopPolling()
      opts.onForceQuit()
      opts.autoUpdater.quitAndInstall()
      return true
    }
  }
}
