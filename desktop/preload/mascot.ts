import { contextBridge, ipcRenderer } from 'electron'

import { IPC_CHANNEL, MASCOT_LOOK_EVENT, MASCOT_UNREAD_COUNT_EVENT } from '../electron/ipc/channels'
import type { MascotDesktopApi } from '../src/shared/types/window-api'

const mascotApi: MascotDesktopApi = {
  activateFromMascot: () => ipcRenderer.invoke(IPC_CHANNEL.mascot.activate) as Promise<boolean>,
  setMascotBounds: (params) =>
    ipcRenderer.invoke(IPC_CHANNEL.mascot.setBounds, params) as Promise<boolean>,
  showMascotMenu: () => ipcRenderer.invoke(IPC_CHANNEL.mascot.showMenu) as Promise<boolean>,
  onMascotUnreadCount: (cb) => {
    function listener(_: unknown, payload: unknown) {
      if (
        payload &&
        typeof payload === 'object' &&
        typeof (payload as { count?: unknown }).count === 'number'
      ) {
        const p = payload as { count: number; orbit?: unknown }
        cb({ count: p.count, orbit: Boolean(p.orbit) })
      }
    }
    ipcRenderer.on(MASCOT_UNREAD_COUNT_EVENT, listener)
    return () => {
      ipcRenderer.removeListener(MASCOT_UNREAD_COUNT_EVENT, listener)
    }
  },
  onMascotLook: (cb) => {
    function listener(_: unknown, next: { shape: string; color: string; badgeColor: string }) {
      return cb(next)
    }
    ipcRenderer.on(MASCOT_LOOK_EVENT, listener)
    return () => {
      ipcRenderer.removeListener(MASCOT_LOOK_EVENT, listener)
    }
  }
}

contextBridge.exposeInMainWorld('api', mascotApi)
