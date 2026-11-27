import type { ChatBoot } from '@pierre/shared/chat'
import { contextBridge, ipcRenderer, webUtils } from 'electron'

import {
  aiChunkEventChannel,
  AppUpdateStateEvent,
  AuthWindowLayoutSwapEvent,
  FoundInPageEvent,
  IpcChannel,
  MascotLookEvent,
  MascotOpenNotificationsEvent,
  MascotUnreadCountEvent
} from '../electron/ipc/channels'
import { readMascotUnreadCount } from '../src/mascot/unread-count'
import type { LoginResult } from '../src/shared/lib/login-errors'
import type {
  TicketsTableSettings,
  UiSettings,
  WorkflowSettings
} from '../src/shared/lib/ui-settings/schema'
import type {
  AppUpdateState,
  BinaryDownloadResult,
  DownloadBinaryParams,
  HttpRequestParams,
  HttpResponse
} from '../src/shared/types/ipc'
import type {
  KnowledgeUploadResponse,
  PickedKnowledgeFile,
  WorkbookInspectResponse,
  WorkbookSheetConfig
} from '../src/shared/types/knowledge'
import type { Settings } from '../src/shared/types/settings'
import type {
  ImportAdminUsersResponse,
  PickedAvatarImage,
  UploadMyAvatarPayload,
  UploadMyAvatarResponse
} from '../src/shared/types/users'
import type { DesktopApi } from '../src/shared/types/window-api'

const aiChunkSubscriptions = new Map<
  string,
  { channel: string; listener: (_event: unknown, chunk: string) => void }
>()

function nativeFiles(files: readonly File[] | undefined) {
  return (files ?? []).map((file) => {
    let path = ''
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
  const listener = (_: unknown, payload: T) => cb(payload)
  ipcRenderer.on(channel, listener)
  return () => {
    ipcRenderer.removeListener(channel, listener)
  }
}

const desktopApi = {
  httpRequest: (params: HttpRequestParams) =>
    ipcRenderer.invoke(IpcChannel.http.request, params) as Promise<HttpResponse>,
  downloadBinary: (params: DownloadBinaryParams) =>
    ipcRenderer.invoke(
      IpcChannel.http.downloadBinary,
      params
    ) as Promise<BinaryDownloadResult | null>,
  getSettings: () => ipcRenderer.invoke(IpcChannel.settings.get) as Promise<Settings>,
  saveSettings: (data: Settings) =>
    ipcRenderer.invoke(IpcChannel.settings.save, data) as Promise<boolean>,
  getUiSettings: () => ipcRenderer.invoke(IpcChannel.uiSettings.get) as Promise<UiSettings>,
  getUiSettingsFile: () => ipcRenderer.invoke(IpcChannel.uiSettings.getFile) as Promise<string>,
  saveUiSettings: (data: unknown) =>
    ipcRenderer.invoke(IpcChannel.uiSettings.save, data) as Promise<UiSettings>,
  resetUiSettings: () => ipcRenderer.invoke(IpcChannel.uiSettings.reset) as Promise<UiSettings>,
  getUiSettingsPath: () => ipcRenderer.invoke(IpcChannel.uiSettings.getPath) as Promise<string>,
  patchUiSettingsTicketsTable: (partial: Partial<TicketsTableSettings>) =>
    ipcRenderer.invoke(IpcChannel.uiSettings.patchTicketsTable, partial) as Promise<UiSettings>,
  patchUiSettingsWorkflow: (partial: Partial<WorkflowSettings>) =>
    ipcRenderer.invoke(IpcChannel.uiSettings.patchWorkflow, partial) as Promise<UiSettings>,
  login: (params: { url: string; email: string; password: string }) =>
    ipcRenderer.invoke(IpcChannel.auth.login, params) as Promise<LoginResult>,
  restoreSession: () => ipcRenderer.invoke(IpcChannel.auth.restoreSession) as Promise<LoginResult>,
  logout: () => ipcRenderer.invoke(IpcChannel.auth.logout) as Promise<boolean>,
  getChatBoot: (params: { url: string; config?: string }) =>
    ipcRenderer.invoke(IpcChannel.auth.getChatBoot, params) as Promise<ChatBoot | null>,
  startStream: (params) =>
    ipcRenderer.invoke(IpcChannel.stream.start, {
      ...params,
      files: nativeFiles(params.files)
    }) as Promise<boolean>,
  cancelStream: (requestId: string) =>
    ipcRenderer.invoke(IpcChannel.stream.cancel, requestId) as Promise<void>,
  onAiChunk: (requestId: string, cb: (chunk: string) => void) => {
    const existing = aiChunkSubscriptions.get(requestId)
    if (existing) {
      ipcRenderer.removeListener(existing.channel, existing.listener)
      aiChunkSubscriptions.delete(requestId)
    }
    const channel = aiChunkEventChannel(requestId)
    const listener = (_: unknown, chunk: string) => cb(chunk)
    ipcRenderer.on(channel, listener)
    aiChunkSubscriptions.set(requestId, { channel, listener })
    return () => {
      const active = aiChunkSubscriptions.get(requestId)
      if (!active) return
      ipcRenderer.removeListener(active.channel, active.listener)
      aiChunkSubscriptions.delete(requestId)
    }
  },
  generateAnswer: (params) =>
    ipcRenderer.invoke(IpcChannel.stream.generateAnswer, {
      ...params,
      files: nativeFiles(params.files)
    }) as Promise<boolean>,
  postAiUiResponse: (params) =>
    ipcRenderer.invoke(IpcChannel.stream.postUiResponse, params) as Promise<boolean>,
  releaseConversationVm: (params: { url: string; conv_id: string }) =>
    ipcRenderer.invoke(IpcChannel.stream.releaseConversationVm, params) as Promise<boolean>,
  importAdminUsersCsv: (params: { url: string }) =>
    ipcRenderer.invoke(
      IpcChannel.users.adminImportCsv,
      params
    ) as Promise<ImportAdminUsersResponse | null>,
  pickAvatarImage: () =>
    ipcRenderer.invoke(IpcChannel.users.pickAvatar) as Promise<PickedAvatarImage | null>,
  uploadMyAvatar: (params: UploadMyAvatarPayload) =>
    ipcRenderer.invoke(
      IpcChannel.users.uploadAvatar,
      params
    ) as Promise<UploadMyAvatarResponse | null>,
  pickKnowledgeFiles: () =>
    ipcRenderer.invoke(IpcChannel.knowledge.pick) as Promise<PickedKnowledgeFile[]>,
  inspectKnowledgeWorkbook: (params: { url: string; filePath: string; maxRows?: number }) =>
    ipcRenderer.invoke(
      IpcChannel.knowledge.inspect,
      params
    ) as Promise<WorkbookInspectResponse | null>,
  uploadKnowledgeFiles: (params: {
    url: string
    filePaths: string[]
    sheet?: WorkbookSheetConfig
  }) =>
    ipcRenderer.invoke(
      IpcChannel.knowledge.upload,
      params
    ) as Promise<KnowledgeUploadResponse | null>,
  transcribeDictation: (params: { url: string; pcm: Uint8Array }) =>
    ipcRenderer.invoke(IpcChannel.dictation.transcribe, params) as Promise<{ text: string }>,
  getMicrophoneAccessStatus: () =>
    ipcRenderer.invoke(IpcChannel.dictation.microphoneStatus) as Promise<
      'granted' | 'denied' | 'restricted' | 'not-determined' | 'unknown'
    >,
  requestMicrophoneAccess: () =>
    ipcRenderer.invoke(IpcChannel.dictation.requestMicrophone) as Promise<boolean>,
  openMicrophoneSettings: () =>
    ipcRenderer.invoke(IpcChannel.dictation.openMicrophoneSettings) as Promise<boolean>,
  writeClipboard: (text: string) =>
    ipcRenderer.invoke(IpcChannel.system.writeClipboard, text) as Promise<boolean>,
  openExternal: (url: string) =>
    ipcRenderer.invoke(IpcChannel.system.openExternal, url) as Promise<boolean>,
  openAutomationReport: (params: { html: string }) =>
    ipcRenderer.invoke(IpcChannel.system.openAutomationReport, params) as Promise<boolean>,
  openExternalApplication: (params) =>
    ipcRenderer.invoke(IpcChannel.system.openExternalApplication, params) as Promise<boolean>,
  setAuthWindowLayout: (params: { loggedIn: boolean }) =>
    ipcRenderer.invoke(IpcChannel.system.setAuthWindowLayout, params) as Promise<void>,
  onAuthWindowLayoutSwap: (cb) => subscribe(AuthWindowLayoutSwapEvent, cb),
  ackAuthWindowLayoutSwap: () => {
    ipcRenderer.send(IpcChannel.system.authWindowLayoutSwapAck)
  },
  resetWindowToFactory: () =>
    ipcRenderer.invoke(IpcChannel.system.resetWindowToFactory) as Promise<boolean>,
  fetchUrl: (url: string) =>
    ipcRenderer.invoke(IpcChannel.system.fetchUrl, url) as Promise<string | null>,
  getAppVersion: () => ipcRenderer.invoke(IpcChannel.system.getAppVersion) as Promise<string>,
  checkForAppUpdates: () =>
    ipcRenderer.invoke(IpcChannel.system.checkForAppUpdates) as Promise<boolean>,
  getAppUpdateState: () =>
    ipcRenderer.invoke(IpcChannel.system.getAppUpdateState) as Promise<AppUpdateState>,
  dismissAppUpdateError: () =>
    ipcRenderer.invoke(IpcChannel.system.dismissAppUpdateError) as Promise<boolean>,
  installAppUpdate: () =>
    ipcRenderer.invoke(IpcChannel.system.installAppUpdate) as Promise<boolean>,
  onAppUpdateState: (cb) => subscribe<AppUpdateState>(AppUpdateStateEvent, cb),
  findInPage: (text: string, options) =>
    ipcRenderer.invoke(IpcChannel.system.findInPage, text, options) as Promise<number>,
  stopFindInPage: (action) =>
    ipcRenderer.invoke(IpcChannel.system.stopFindInPage, action) as Promise<boolean>,
  onFoundInPage: (cb) => subscribe(FoundInPageEvent, cb),
  setMascotUnreadCount: (count: number, options?: { orbit?: boolean }) =>
    ipcRenderer.invoke(IpcChannel.mascot.setUnreadCount, count, options) as Promise<boolean>,
  activateFromMascot: () => ipcRenderer.invoke(IpcChannel.mascot.activate) as Promise<boolean>,
  setMascotBounds: (params) =>
    ipcRenderer.invoke(IpcChannel.mascot.setBounds, params) as Promise<boolean>,
  setMascotEnabled: (enabled: boolean) =>
    ipcRenderer.invoke(IpcChannel.mascot.setEnabled, enabled) as Promise<UiSettings>,
  setMascotSize: (params: { size: number; persist?: boolean }) =>
    ipcRenderer.invoke(IpcChannel.mascot.setSize, params) as Promise<boolean>,
  setMascotLook: (params) =>
    ipcRenderer.invoke(IpcChannel.mascot.setLook, params) as Promise<boolean>,
  showMascotMenu: () => ipcRenderer.invoke(IpcChannel.mascot.showMenu) as Promise<boolean>,
  syncMascotVisibility: (loggedIn: boolean) =>
    ipcRenderer.invoke(IpcChannel.mascot.syncVisibility, loggedIn) as Promise<boolean>,
  onMascotUnreadCount: (cb) =>
    subscribe<unknown>(MascotUnreadCountEvent, (payload) => {
      const next = readMascotUnreadCount(payload)
      if (next) cb(next)
    }),
  onMascotLook: (cb) => subscribe(MascotLookEvent, cb),
  onOpenNotificationsFromMascot: (cb) => subscribe<void>(MascotOpenNotificationsEvent, () => cb())
} satisfies DesktopApi

contextBridge.exposeInMainWorld('api', desktopApi)
