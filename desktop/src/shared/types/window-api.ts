import type { ChatBoot } from '@pierre/shared/chat'

import type { LoginResult } from '@/shared/lib/login-errors'
import type {
  TicketsTableSettings,
  UiSettings,
  WorkflowSettings
} from '@/shared/lib/ui-settings/schema'

import type {
  AppUpdateState,
  BinaryDownloadResult,
  DownloadBinaryParams,
  HttpRequestParams,
  HttpResponse
} from './ipc'
import type {
  KnowledgeUploadResponse,
  PickedKnowledgeFile,
  WorkbookInspectResponse,
  WorkbookSheetConfig
} from './knowledge'
import type { Settings } from './settings'
import type {
  ImportAdminUsersResponse,
  PickedAvatarImage,
  UploadMyAvatarPayload,
  UploadMyAvatarResponse
} from './users'

export interface DesktopApi {
  /** Authenticated HTTP bridge through main process using Electron session partition. */
  httpRequest: (params: HttpRequestParams) => Promise<HttpResponse>
  /** Authenticated binary download with native Save dialog. */
  downloadBinary: (params: DownloadBinaryParams) => Promise<BinaryDownloadResult | null>
  /** Read `settings.json` from the main process userData dir. */
  getSettings: () => Promise<Settings>
  saveSettings: (data: Settings) => Promise<boolean>
  /** Merged UI settings from `{userData}/ui-settings.json`. */
  getUiSettings: () => Promise<UiSettings>
  /** Raw file contents for the JSON editor. */
  getUiSettingsFile: () => Promise<string>
  /** Replaces `ui-settings.json` with the parsed document (not a merge). */
  saveUiSettings: (data: unknown) => Promise<UiSettings>
  /** Replaces `ui-settings.json` with factory defaults (`{}`). */
  resetUiSettings: () => Promise<UiSettings>
  getUiSettingsPath: () => Promise<string>
  /** Atomically patch only `tickets.table` settings in main process. */
  patchUiSettingsTicketsTable: (partial: Partial<TicketsTableSettings>) => Promise<UiSettings>
  /** Atomically patch only `workflow` settings in main process. */
  patchUiSettingsWorkflow: (partial: Partial<WorkflowSettings>) => Promise<UiSettings>
  /** Better Auth email/password login through the main process. */
  login: (params: { url: string; email: string; password: string }) => Promise<LoginResult>
  /** Restore the Better Auth session held by the Electron partition. */
  restoreSession: () => Promise<LoginResult>
  logout: () => Promise<boolean>
  /** `GET /chat/config` — chat session metadata. */
  getChatBoot: (params: { url: string; config?: string }) => Promise<ChatBoot | null>
  /** `POST /chat` canonical structured NDJSON stream; chunks via `onAiChunk`. */
  startStream: (params: {
    requestId: string
    url: string
    config: string
    message: string
    conv_id: string
    data?: string
    files?: File[]
  }) => Promise<boolean>
  cancelStream: (requestId: string) => Promise<void>
  onAiChunk: (requestId: string, cb: (chunk: string) => void) => () => void
  /** `POST /workflows` — same NDJSON protocol as `/chat`. */
  generateAnswer: (params: {
    requestId: string
    url: string
    conv_id: string
    payload: string
    id_skill: string
    files: File[]
  }) => Promise<boolean>
  /** `POST /chat/responses` — resume a pending native Pi questionnaire. */
  postAiUiResponse: (params: {
    url: string
    conv_id: string
    request_id: string
    response_secret: string
    answers: Array<{ question: string; answer: string }>
  }) => Promise<boolean>
  /** `DELETE /chat/sessions/:conversationId` — destroy the VM for a conversation immediately. */
  releaseConversationVm: (params: { url: string; conv_id: string }) => Promise<boolean>
  /** Native CSV picker + multipart upload for admin user import. */
  importAdminUsersCsv: (params: { url: string }) => Promise<ImportAdminUsersResponse | null>
  /** Native photo picker; main process reads and re-encodes the file. */
  pickAvatarImage: () => Promise<PickedAvatarImage | null>
  /** `POST /me/avatar` — upload cropped WebP. */
  uploadMyAvatar: (params: UploadMyAvatarPayload) => Promise<UploadMyAvatarResponse | null>
  pickKnowledgeFiles: () => Promise<PickedKnowledgeFile[]>
  inspectKnowledgeWorkbook: (params: {
    url: string
    filePath: string
    maxRows?: number
  }) => Promise<WorkbookInspectResponse | null>
  uploadKnowledgeFiles: (params: {
    url: string
    filePaths: string[]
    sheet?: WorkbookSheetConfig
  }) => Promise<KnowledgeUploadResponse | null>
  transcribeDictation: (params: { url: string; pcm: Uint8Array }) => Promise<{ text: string }>
  getMicrophoneAccessStatus: () => Promise<
    'granted' | 'denied' | 'restricted' | 'not-determined' | 'unknown'
  >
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

declare global {
  interface Window {
    api: DesktopApi
  }
}
