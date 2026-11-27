/** Single registry for Electron IPC channel names (wire protocol). */
export const IpcChannel = {
  http: {
    request: 'http-request',
    downloadBinary: 'http-download-binary'
  },
  settings: {
    get: 'get-settings',
    save: 'save-settings'
  },
  uiSettings: {
    get: 'get-ui-settings',
    getFile: 'get-ui-settings-file',
    save: 'save-ui-settings',
    getPath: 'get-ui-settings-path',
    patchTicketsTable: 'patch-ui-settings-tickets-table',
    patchWorkflow: 'patch-ui-settings-workflow',
    reset: 'reset-ui-settings'
  },
  auth: {
    login: 'login',
    restoreSession: 'restore-session',
    logout: 'logout',
    getChatBoot: 'get-chat-boot'
  },
  stream: {
    start: 'start-stream',
    generateAnswer: 'generate-answer',
    postUiResponse: 'post-ai-ui-response',
    cancel: 'cancel-stream',
    releaseConversationVm: 'release-conversation-vm'
  },
  users: {
    adminImportCsv: 'import-admin-users-csv',
    uploadAvatar: 'upload-avatar',
    pickAvatar: 'pick-avatar'
  },
  knowledge: {
    pick: 'pick-knowledge-files',
    inspect: 'inspect-knowledge-workbook',
    upload: 'upload-knowledge-files'
  },
  dictation: {
    transcribe: 'transcribe-dictation',
    microphoneStatus: 'dictation-microphone-status',
    requestMicrophone: 'dictation-request-microphone',
    openMicrophoneSettings: 'dictation-open-microphone-settings'
  },
  system: {
    writeClipboard: 'write-clipboard',
    openExternal: 'open-external',
    openAutomationReport: 'open-automation-report',
    openExternalApplication: 'open-external-application',
    setAuthWindowLayout: 'set-auth-window-layout',
    authWindowLayoutSwapAck: 'auth-window-layout-swap-ack',
    resetWindowToFactory: 'reset-window-to-factory',
    fetchUrl: 'fetch-url',
    getAppVersion: 'get-app-version',
    checkForAppUpdates: 'check-for-app-updates',
    getAppUpdateState: 'get-app-update-state',
    dismissAppUpdateError: 'dismiss-app-update-error',
    installAppUpdate: 'install-app-update',
    findInPage: 'find-in-page',
    stopFindInPage: 'stop-find-in-page'
  },
  mascot: {
    setUnreadCount: 'mascot-set-unread-count',
    activate: 'mascot-activate',
    setBounds: 'mascot-set-bounds',
    setEnabled: 'mascot-set-enabled',
    setSize: 'mascot-set-size',
    setLook: 'mascot-set-look',
    showMenu: 'mascot-show-menu',
    syncVisibility: 'mascot-sync-visibility'
  }
} as const

/** Event channel for streamed AI chunks (not invoke/handle). */
export function aiChunkEventChannel(requestId: string): string {
  return `ai-chunk:${requestId}`
}

/** Main → mascot window: unread notification count. */
export const MascotUnreadCountEvent = 'mascot:unread-count'

/** Main → mascot window: shape + color. */
export const MascotLookEvent = 'mascot:look'

/** Main → main renderer: open the activity notifications rail. */
export const MascotOpenNotificationsEvent = 'mascot:open-notifications'

/** Main → main renderer: result of `webContents.findInPage`. */
export const FoundInPageEvent = 'found-in-page'

/** Main → renderer: swap login/session UI while the window shell is frozen. */
export const AuthWindowLayoutSwapEvent = 'auth-window-layout-swap'

/** Main → main renderer: forced app update lifecycle state. */
export const AppUpdateStateEvent = 'app-update:state'
