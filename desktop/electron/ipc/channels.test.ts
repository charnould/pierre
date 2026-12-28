import { describe, expect, it } from 'bun:test'

import {
  APP_UPDATE_STATE_EVENT,
  AUTH_WINDOW_LAYOUT_SWAP_EVENT,
  FOUND_IN_PAGE_EVENT,
  IPC_CHANNEL,
  MASCOT_LOOK_EVENT,
  MASCOT_OPEN_NOTIFICATIONS_EVENT,
  MASCOT_UNREAD_COUNT_EVENT
} from './channels'

describe('IPC_CHANNEL registry', () => {
  it('keeps all registered IPC channel wire names globally unique', () => {
    const all = Object.values(IPC_CHANNEL).flatMap((group) => Object.values(group))
    expect(new Set(all).size).toBe(all.length)
  })

  it('registers stable wire names for core native and HTTP bridge channels', () => {
    expect(IPC_CHANNEL.http.request).toBe('http-request')
    expect(IPC_CHANNEL.http.downloadBinary).toBe('http-download-binary')
    expect(IPC_CHANNEL.system.getAppVersion).toBe('get-app-version')
    expect(IPC_CHANNEL.system.checkForAppUpdates).toBe('check-for-app-updates')
    expect(IPC_CHANNEL.system.getAppUpdateState).toBe('get-app-update-state')
    expect(IPC_CHANNEL.system.dismissAppUpdateError).toBe('dismiss-app-update-error')
    expect(IPC_CHANNEL.system.installAppUpdate).toBe('install-app-update')
    expect(IPC_CHANNEL.system.findInPage).toBe('find-in-page')
    expect(IPC_CHANNEL.system.stopFindInPage).toBe('stop-find-in-page')
    expect(FOUND_IN_PAGE_EVENT).toBe('found-in-page')
    expect(AUTH_WINDOW_LAYOUT_SWAP_EVENT).toBe('auth-window-layout-swap')
    expect(APP_UPDATE_STATE_EVENT).toBe('app-update:state')
    expect(MASCOT_UNREAD_COUNT_EVENT).toBe('mascot:unread-count')
    expect(MASCOT_LOOK_EVENT).toBe('mascot:look')
    expect(MASCOT_OPEN_NOTIFICATIONS_EVENT).toBe('mascot:open-notifications')
  })
})
