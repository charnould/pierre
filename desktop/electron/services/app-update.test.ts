import { describe, expect, it } from 'bun:test'
import { EventEmitter } from 'node:events'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'

import type { AppUpdateState } from '../../src/shared/types/window-api'
import { createAppUpdater, parseDownloadedUpdateVersion } from './app-update'

describe('parseDownloadedUpdateVersion', () => {
  it('extracts semver from a desktop-prefixed release name', () => {
    expect(parseDownloadedUpdateVersion('desktop-0.40.17', '')).toBe('0.40.17')
  })

  it('extracts semver from a bare release name', () => {
    expect(parseDownloadedUpdateVersion('1.2.3')).toBe('1.2.3')
  })

  it('falls back to releaseNotes when releaseName is empty', () => {
    expect(parseDownloadedUpdateVersion('', 'desktop-0.41.0')).toBe('0.41.0')
  })

  it('returns null when neither field contains a semver', () => {
    expect(parseDownloadedUpdateVersion('', 'Correctifs divers')).toBeNull()
    expect(parseDownloadedUpdateVersion(undefined, undefined)).toBeNull()
  })
})

describe('createAppUpdater', () => {
  function setup(
    platform: NodeJS.Platform,
    isPackaged: boolean,
    opts?: { throwOnCheck?: boolean }
  ) {
    const emitter = new EventEmitter()
    const events: string[] = []
    const states: AppUpdateState[] = []
    let startCount = 0
    let stopCount = 0

    const updater = createAppUpdater({
      platform,
      isPackaged,
      autoUpdater: {
        on: (event, listener) => emitter.on(event, listener),
        checkForUpdates: () => {
          events.push('check')
          if (opts?.throwOnCheck) throw new Error('updater unavailable')
        },
        quitAndInstall: () => {
          events.push('quitAndInstall')
        }
      },
      startPolling: () => {
        startCount += 1
        events.push('startPolling')
        return {
          stopUpdates: () => {
            stopCount += 1
          }
        }
      },
      onForceQuit: () => {
        events.push('forceQuit')
      },
      onStateChange: (state) => {
        states.push(state)
      }
    })

    return {
      updater,
      emitter,
      events,
      states,
      getStartCount: () => startCount,
      getStopCount: () => stopCount
    }
  }

  it('stays disabled outside packaged Windows', () => {
    for (const [platform, isPackaged] of [
      ['win32', false],
      ['darwin', true],
      ['linux', true]
    ] as Array<[NodeJS.Platform, boolean]>) {
      const ctx = setup(platform, isPackaged)
      ctx.updater.start()
      expect(ctx.getStartCount()).toBe(0)
      expect(ctx.updater.getState()).toEqual({ status: 'idle' })
      expect(ctx.updater.checkForUpdates()).toBe(false)
      expect(ctx.updater.dismissError()).toBe(false)
      expect(ctx.updater.install()).toBe(false)
    }
  })

  it('transitions idle -> downloading -> downloaded, stops polling, and blocks re-checks', () => {
    const ctx = setup('win32', true)
    ctx.updater.start()
    ctx.updater.start()

    expect(ctx.getStartCount()).toBe(1)

    ctx.emitter.emit('update-available')
    expect(ctx.updater.getState()).toEqual({ status: 'downloading' })
    expect(ctx.updater.checkForUpdates()).toBe(true)
    expect(ctx.events).toEqual(['startPolling'])

    ctx.emitter.emit('update-downloaded', {}, '', 'desktop-0.40.17')
    expect(ctx.updater.getState()).toEqual({
      status: 'downloaded',
      version: '0.40.17'
    })
    expect(ctx.getStopCount()).toBe(1)
    expect(ctx.states).toEqual([
      { status: 'downloading' },
      { status: 'downloaded', version: '0.40.17' }
    ])

    // Already downloaded: ignores stray update-available and manual checkForUpdates.
    ctx.emitter.emit('update-available')
    expect(ctx.updater.checkForUpdates()).toBe(true)
    expect(ctx.updater.getState()).toEqual({
      status: 'downloaded',
      version: '0.40.17'
    })
    expect(ctx.events).toEqual(['startPolling'])
  })

  it('ignores background check errors while idle, but surfaces errors during download', () => {
    const ctx = setup('win32', true)
    ctx.updater.start()

    ctx.emitter.emit('error', new Error('offline'))
    expect(ctx.updater.getState()).toEqual({ status: 'idle' })
    expect(ctx.states).toEqual([])

    ctx.emitter.emit('update-available')
    ctx.emitter.emit('error', new Error('network reset'))
    expect(ctx.updater.getState()).toEqual({ status: 'error' })
    expect(ctx.states).toEqual([{ status: 'downloading' }, { status: 'error' }])
  })

  it('supports retry and dismiss from error state, and handles update-not-available after retry', () => {
    const ctx = setup('win32', true)
    ctx.updater.start()

    ctx.emitter.emit('update-available')
    ctx.emitter.emit('error', new Error('timeout'))
    expect(ctx.updater.getState()).toEqual({ status: 'error' })

    // Retry enters downloading and triggers checkForUpdates without duplicating state on update-available.
    expect(ctx.updater.checkForUpdates()).toBe(true)
    expect(ctx.updater.getState()).toEqual({ status: 'downloading' })
    expect(ctx.events).toEqual(['startPolling', 'check'])
    const countBeforeAvailable = ctx.states.length
    ctx.emitter.emit('update-available')
    expect(ctx.states.length).toBe(countBeforeAvailable)

    // If no update is available anymore, returns cleanly to idle.
    ctx.emitter.emit('update-not-available')
    expect(ctx.updater.getState()).toEqual({ status: 'idle' })

    // Dismissing an error unlocks back to idle; dismissing when idle is a no-op.
    ctx.emitter.emit('update-available')
    ctx.emitter.emit('error', new Error('timeout'))
    expect(ctx.updater.dismissError()).toBe(true)
    expect(ctx.updater.getState()).toEqual({ status: 'idle' })
    expect(ctx.updater.dismissError()).toBe(false)
  })

  it('reverts to error if checkForUpdates throws synchronously on retry', () => {
    const ctx = setup('win32', true, { throwOnCheck: true })
    ctx.updater.start()

    ctx.emitter.emit('update-available')
    ctx.emitter.emit('error', new Error('network'))
    expect(ctx.updater.checkForUpdates()).toBe(false)
    expect(ctx.updater.getState()).toEqual({ status: 'error' })
  })

  it('forces quit before calling quitAndInstall so the mascot does not block restart', () => {
    const ctx = setup('win32', true)
    ctx.updater.start()

    expect(ctx.updater.install()).toBe(false)

    ctx.emitter.emit('update-available')
    expect(ctx.updater.install()).toBe(false)

    ctx.emitter.emit('update-downloaded', {}, '', 'desktop-0.40.17')
    expect(ctx.updater.install()).toBe(true)
    expect(ctx.events).toEqual(['startPolling', 'forceQuit', 'quitAndInstall'])
  })

  it('sets forceQuit on Electron before-quit-for-update as defense-in-depth', () => {
    const ctx = setup('win32', true)
    ctx.updater.start()

    ctx.emitter.emit('before-quit-for-update')
    expect(ctx.events).toEqual(['startPolling', 'forceQuit'])
  })

  it('stops polling cleanly on shutdown', () => {
    const ctx = setup('win32', true)
    ctx.updater.start()
    ctx.updater.stop()
    ctx.updater.stop()

    expect(ctx.getStopCount()).toBe(1)
  })
})

describe('desktop package version', () => {
  it('uses a semver-like version in package.json', () => {
    const pkg = JSON.parse(
      readFileSync(join(import.meta.dirname, '..', '..', 'package.json'), 'utf8')
    ) as { version?: string }

    expect(pkg.version).toMatch(/^\d+\.\d+\.\d+/)
  })
})
