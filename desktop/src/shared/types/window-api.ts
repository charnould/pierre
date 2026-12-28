import type { ChatBoot } from '@pierre/shared/chat'
import type { KnowledgeUploadResponse } from '@pierre/shared/knowledge'
import type { ImportAdminUsersResponse, UploadMyAvatarResponse } from '@pierre/shared/users'

import type { LoginResult } from '@/shared/lib/login-errors'
import type {
  TicketsTableSettings,
  UiSettings,
  WorkflowSettings
} from '@/shared/lib/ui-settings/schema'

import type { Settings } from './settings'

export type UploadMyAvatarPayload = {
  url: string
  name: string
  type: string
  buffer: ArrayBuffer
}

export type PickedAvatarImage = {
  name: string
  type: string
  buffer: ArrayBuffer
  width: number
  height: number
}

export type IpcApiError = {
  error: {
    code?: string
    message: string
  }
}

export type IpcDataResult<T> = { data: T } | IpcApiError | null

export type BinaryDownloadResult = { saved: true } | { canceled: true } | IpcApiError

export type HttpRequestParams = {
  baseUrl: string
  path: string
  method?: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE'
  query?: string
  headers?: Record<string, string>
  body?: unknown
  rawBody?: string
  binaryBody?: Uint8Array
  responseType?: 'json' | 'arrayBuffer' | 'none'
  label?: string
}

export type HttpResponse = {
  ok: boolean
  status: number
  etag?: string
  contentType?: string
  data?: unknown
  text?: string
} | null

export type DownloadBinaryParams = {
  baseUrl: string
  path: string
  method?: 'GET' | 'POST'
  body?: unknown
  fallbackFilename: string
  fallbackError: string
  label: string
  filters?: Array<{ name: string; extensions: string[] }>
}

export type AppUpdateState =
  | { status: 'idle' }
  | { status: 'downloading' }
  | { status: 'downloaded'; version: string | null }
  | { status: 'error' }

export type PickedKnowledgeFile = {
  path: string
  name: string
}

export type DesktopApi = {
  httpRequest: (params: HttpRequestParams) => Promise<HttpResponse>
  downloadBinary: (params: DownloadBinaryParams) => Promise<BinaryDownloadResult | null>
  getSettings: () => Promise<Settings>
  saveSettings: (data: Settings) => Promise<boolean>
  getUiSettings: () => Promise<UiSettings>
  getUiSettingsFile: () => Promise<string>
  saveUiSettings: (data: unknown) => Promise<UiSettings>
  resetUiSettings: () => Promise<UiSettings>
  getUiSettingsPath: () => Promise<string>
  patchUiSettingsTicketsTable: (partial: Partial<TicketsTableSettings>) => Promise<UiSettings>
  patchUiSettingsWorkflow: (partial: Partial<WorkflowSettings>) => Promise<UiSettings>
  login: (params: { url: string; email: string; password: string }) => Promise<LoginResult>
  restoreSession: () => Promise<LoginResult>
  logout: () => Promise<boolean>
  getChatBoot: (params: { url: string; config?: string }) => Promise<ChatBoot | null>
  startStream: (params: {
    requestId: string
    url: string
    config: string
    message: string
    conv_id: string
    files?: File[]
  }) => Promise<boolean>
  cancelStream: (requestId: string) => Promise<void>
  onAiChunk: (requestId: string, cb: (chunk: string) => void) => () => void
  generateAnswer: (params: {
    requestId: string
    url: string
    conv_id: string
    payload: string
    id_skill: string
    files: File[]
  }) => Promise<boolean>
  postAiUiResponse: (params: {
    url: string
    conv_id: string
    request_id: string
    response_secret: string
    answers: Array<{ question: string; answer: string }>
  }) => Promise<boolean>
  releaseConversationVm: (params: { url: string; conv_id: string }) => Promise<boolean>
  importAdminUsersCsv: (params: { url: string }) => Promise<ImportAdminUsersResponse | null>
  pickAvatarImage: () => Promise<PickedAvatarImage | null>
  uploadMyAvatar: (params: UploadMyAvatarPayload) => Promise<UploadMyAvatarResponse | null>
  pickKnowledgeFiles: () => Promise<PickedKnowledgeFile[]>
  uploadKnowledgeFiles: (params: {
    url: string
    filePaths: string[]
  }) => Promise<KnowledgeUploadResponse | null>
  transcribeDictation: (params: { url: string; pcm: Uint8Array }) => Promise<{ text: string }>
  requestMicrophoneAccess: () => Promise<boolean>
  openMicrophoneSettings: () => Promise<boolean>
  writeClipboard: (text: string) => Promise<boolean>
  openExternal: (url: string) => Promise<boolean>
  openAutomationReport: (params: { html: string }) => Promise<boolean>
  openExternalApplication: (params: {
    transport: 'browser' | 'external'
    url: string
    clipboard?: string
    selector?: string
  }) => Promise<boolean>
  setAuthWindowLayout: (params: { loggedIn: boolean }) => Promise<void>
  onAuthWindowLayoutSwap: (cb: (params: { loggedIn: boolean }) => void) => () => void
  ackAuthWindowLayoutSwap: () => void
  resetWindowToFactory: () => Promise<boolean>
  fetchUrl: (url: string) => Promise<string | null>
  getAppVersion: () => Promise<string>
  checkForAppUpdates: () => Promise<boolean>
  getAppUpdateState: () => Promise<AppUpdateState>
  dismissAppUpdateError: () => Promise<boolean>
  installAppUpdate: () => Promise<boolean>
  onAppUpdateState: (cb: (state: AppUpdateState) => void) => () => void
  findInPage: (
    text: string,
    options?: { forward?: boolean; findNext?: boolean; matchCase?: boolean }
  ) => Promise<number>
  stopFindInPage: (
    action: 'clearSelection' | 'keepSelection' | 'activateSelection'
  ) => Promise<boolean>
  onFoundInPage: (
    cb: (result: {
      requestId: number
      activeMatchOrdinal: number
      matches: number
      finalUpdate: boolean
    }) => void
  ) => () => void
  setMascotUnreadCount: (count: number, options?: { orbit?: boolean }) => Promise<boolean>
  activateFromMascot: () => Promise<boolean>
  setMascotBounds: (params: {
    x?: number
    y?: number
    dx?: number
    dy?: number
    persist?: boolean
  }) => Promise<boolean>
  setMascotEnabled: (enabled: boolean) => Promise<UiSettings>
  setMascotSize: (params: { size: number; persist?: boolean }) => Promise<boolean>
  setMascotLook: (params: {
    shape: string
    color: string
    badgeColor: string
    persist?: boolean
  }) => Promise<boolean>
  showMascotMenu: () => Promise<boolean>
  syncMascotVisibility: (loggedIn: boolean) => Promise<boolean>
  onMascotUnreadCount: (cb: (payload: { count: number; orbit: boolean }) => void) => () => void
  onMascotLook: (
    cb: (look: { shape: string; color: string; badgeColor: string }) => void
  ) => () => void
  onOpenNotificationsFromMascot: (cb: () => void) => () => void
}

export type MascotDesktopApi = Pick<
  DesktopApi,
  | 'activateFromMascot'
  | 'setMascotBounds'
  | 'showMascotMenu'
  | 'onMascotUnreadCount'
  | 'onMascotLook'
>

export type MainDesktopApi = Omit<DesktopApi, keyof MascotDesktopApi>

declare global {
  interface Window {
    api: DesktopApi
  }
}
