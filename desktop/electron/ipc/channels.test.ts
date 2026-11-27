import { describe, expect, it } from 'bun:test'

import {
  AppUpdateStateEvent,
  AuthWindowLayoutSwapEvent,
  FoundInPageEvent,
  IpcChannel,
  MascotLookEvent,
  MascotOpenNotificationsEvent,
  MascotUnreadCountEvent
} from './channels'

describe('IpcChannel registry', () => {
  it('keeps all registered IPC channel wire names globally unique', () => {
    const all = Object.values(IpcChannel).flatMap((group) => Object.values(group))
    expect(new Set(all).size).toBe(all.length)
  })

  it('registers stable wire names for core native and HTTP bridge channels', () => {
    expect(IpcChannel.http.request).toBe('http-request')
    expect(IpcChannel.http.downloadBinary).toBe('http-download-binary')
    expect(IpcChannel.system.getAppVersion).toBe('get-app-version')
    expect(IpcChannel.system.checkForAppUpdates).toBe('check-for-app-updates')
    expect(IpcChannel.system.getAppUpdateState).toBe('get-app-update-state')
    expect(IpcChannel.system.dismissAppUpdateError).toBe('dismiss-app-update-error')
    expect(IpcChannel.system.installAppUpdate).toBe('install-app-update')
    expect(IpcChannel.system.findInPage).toBe('find-in-page')
    expect(IpcChannel.system.stopFindInPage).toBe('stop-find-in-page')
    expect(FoundInPageEvent).toBe('found-in-page')
    expect(AuthWindowLayoutSwapEvent).toBe('auth-window-layout-swap')
    expect(AppUpdateStateEvent).toBe('app-update:state')
    expect(MascotUnreadCountEvent).toBe('mascot:unread-count')
    expect(MascotLookEvent).toBe('mascot:look')
    expect(MascotOpenNotificationsEvent).toBe('mascot:open-notifications')
  })
})
