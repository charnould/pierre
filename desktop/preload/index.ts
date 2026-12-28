import { contextBridge, ipcRenderer, webUtils } from 'electron'

import {
  aiChunkEventChannel,
  APP_UPDATE_STATE_EVENT,
  AUTH_WINDOW_LAYOUT_SWAP_EVENT,
  FOUND_IN_PAGE_EVENT,
  IPC_CHANNEL,
  MASCOT_OPEN_NOTIFICATIONS_EVENT
} from '../electron/ipc/channels'
import type { AppUpdateState, MainDesktopApi } from '../src/shared/types/window-api'

const aiChunkSubscriptions = new Map<
  string,
  { channel: string; listener: (_event: unknown, chunk: string) => void }
>()

function nativeFiles(files: readonly File[] | undefined) {
  return (files ?? []).map((file) => {
    let path: string
    try {
      path = webUtils.getPathForFile(file)
    } catch {
      path = ''
    }
    if (!path) throw new Error("Impossible de lire l'une des pièces jointes.")
    return { name: file.name, type: file.type, path }
  })
}

function subscribe<T>(channel: string, cb: (payload: T) => void) {
  function listener(_: unknown, payload: T) {
    return cb(payload)
  }
  ipcRenderer.on(channel, listener)
  return () => {
    ipcRenderer.removeListener(channel, listener)
  }
}

const INVOKE_MAP = {
  httpRequest: IPC_CHANNEL.http.request,
  downloadBinary: IPC_CHANNEL.http.downloadBinary,
  getSettings: IPC_CHANNEL.settings.get,
  saveSettings: IPC_CHANNEL.settings.save,
  getUiSettings: IPC_CHANNEL.uiSettings.get,
  getUiSettingsFile: IPC_CHANNEL.uiSettings.getFile,
  saveUiSettings: IPC_CHANNEL.uiSettings.save,
  resetUiSettings: IPC_CHANNEL.uiSettings.reset,
  getUiSettingsPath: IPC_CHANNEL.uiSettings.getPath,
  patchUiSettingsTicketsTable: IPC_CHANNEL.uiSettings.patchTicketsTable,
  patchUiSettingsWorkflow: IPC_CHANNEL.uiSettings.patchWorkflow,
  login: IPC_CHANNEL.auth.login,
  restoreSession: IPC_CHANNEL.auth.restoreSession,
  logout: IPC_CHANNEL.auth.logout,
  getChatBoot: IPC_CHANNEL.auth.getChatBoot,
  cancelStream: IPC_CHANNEL.stream.cancel,
  postAiUiResponse: IPC_CHANNEL.stream.postUiResponse,
  releaseConversationVm: IPC_CHANNEL.stream.releaseConversationVm,
  importAdminUsersCsv: IPC_CHANNEL.users.adminImportCsv,
  pickAvatarImage: IPC_CHANNEL.users.pickAvatar,
  uploadMyAvatar: IPC_CHANNEL.users.uploadAvatar,
  pickKnowledgeFiles: IPC_CHANNEL.knowledge.pick,
  uploadKnowledgeFiles: IPC_CHANNEL.knowledge.upload,
  transcribeDictation: IPC_CHANNEL.dictation.transcribe,
  requestMicrophoneAccess: IPC_CHANNEL.dictation.requestMicrophone,
  openMicrophoneSettings: IPC_CHANNEL.dictation.openMicrophoneSettings,
  writeClipboard: IPC_CHANNEL.system.writeClipboard,
  openExternal: IPC_CHANNEL.system.openExternal,
  openAutomationReport: IPC_CHANNEL.system.openAutomationReport,
  openExternalApplication: IPC_CHANNEL.system.openExternalApplication,
  setAuthWindowLayout: IPC_CHANNEL.system.setAuthWindowLayout,
  resetWindowToFactory: IPC_CHANNEL.system.resetWindowToFactory,
  fetchUrl: IPC_CHANNEL.system.fetchUrl,
  getAppVersion: IPC_CHANNEL.system.getAppVersion,
  checkForAppUpdates: IPC_CHANNEL.system.checkForAppUpdates,
  getAppUpdateState: IPC_CHANNEL.system.getAppUpdateState,
  dismissAppUpdateError: IPC_CHANNEL.system.dismissAppUpdateError,
  installAppUpdate: IPC_CHANNEL.system.installAppUpdate,
  findInPage: IPC_CHANNEL.system.findInPage,
  stopFindInPage: IPC_CHANNEL.system.stopFindInPage,
  setMascotUnreadCount: IPC_CHANNEL.mascot.setUnreadCount,
  setMascotEnabled: IPC_CHANNEL.mascot.setEnabled,
  setMascotSize: IPC_CHANNEL.mascot.setSize,
  setMascotLook: IPC_CHANNEL.mascot.setLook,
  syncMascotVisibility: IPC_CHANNEL.mascot.syncVisibility
} as const

const invokeBridges = Object.fromEntries(
  Object.entries(INVOKE_MAP).map(([name, channel]) => [
    name,
    (...args: unknown[]) => ipcRenderer.invoke(channel, ...args)
  ])
) as Pick<MainDesktopApi, keyof typeof INVOKE_MAP>

const desktopApi: MainDesktopApi = {
  ...invokeBridges,
  startStream: (params) =>
    ipcRenderer.invoke(IPC_CHANNEL.stream.start, {
      ...params,
      files: nativeFiles(params.files)
    }) as Promise<boolean>,
  generateAnswer: (params) =>
    ipcRenderer.invoke(IPC_CHANNEL.stream.generateAnswer, {
      ...params,
      files: nativeFiles(params.files)
    }) as Promise<boolean>,
  onAiChunk: (requestId: string, cb: (chunk: string) => void) => {
    const existing = aiChunkSubscriptions.get(requestId)
    if (existing) {
      ipcRenderer.removeListener(existing.channel, existing.listener)
      aiChunkSubscriptions.delete(requestId)
    }
    const channel = aiChunkEventChannel(requestId)
    function listener(_: unknown, chunk: string) {
      return cb(chunk)
    }
    ipcRenderer.on(channel, listener)
    aiChunkSubscriptions.set(requestId, { channel, listener })
    return () => {
      const active = aiChunkSubscriptions.get(requestId)
      if (!active || active.listener !== listener) return
      ipcRenderer.removeListener(active.channel, active.listener)
      aiChunkSubscriptions.delete(requestId)
    }
  },
  onAuthWindowLayoutSwap: (cb) => subscribe(AUTH_WINDOW_LAYOUT_SWAP_EVENT, cb),
  ackAuthWindowLayoutSwap: () => {
    ipcRenderer.send(IPC_CHANNEL.system.authWindowLayoutSwapAck)
  },
  onAppUpdateState: (cb) => subscribe<AppUpdateState>(APP_UPDATE_STATE_EVENT, cb),
  onFoundInPage: (cb) => subscribe(FOUND_IN_PAGE_EVENT, cb),
  onOpenNotificationsFromMascot: (cb) =>
    subscribe<void>(MASCOT_OPEN_NOTIFICATIONS_EVENT, () => cb())
}

contextBridge.exposeInMainWorld('api', desktopApi)
