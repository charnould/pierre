/** Single registry for Electron IPC channel names (wire protocol). */
export const IpcChannel = {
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
  tickets: {
    list: 'get-tickets',
    meta: 'get-tickets-meta',
    facets: 'get-ticket-facets',
    getDraft: 'get-ticket-draft'
  },
  ledger: {
    list: 'get-ledger',
    meta: 'get-ledger-meta',
    repaymentTimeline: 'get-repayment-timeline',
    exportRepaymentDocument: 'export-repayment-document'
  },
  datastore: {
    tables: 'get-datastore-tables'
  },
  setup: {
    get: 'get-setup',
    file: 'get-setup-file',
    adminGet: 'get-admin-setup',
    adminPut: 'put-admin-setup',
    providersGet: 'get-admin-providers',
    providersPut: 'put-admin-providers',
    adminDelete: 'delete-admin-chatbot',
    emailTest: 'post-email-test',
    verifyRepaymentMessage: 'verify-repayment-message'
  },
  admin: {
    conversations: 'get-admin-conversations',
    conversation: 'get-admin-conversation',
    review: 'put-admin-conversation-review',
    llmUsage: 'get-admin-llm-usage',
    llmRuns: 'get-admin-llm-runs',
    llmRun: 'get-admin-llm-run'
  },
  users: {
    list: 'get-users',
    adminList: 'get-admin-users',
    adminCreate: 'create-admin-user',
    adminPatch: 'patch-admin-user',
    adminDelete: 'delete-admin-user',
    adminImportCsv: 'import-admin-users-csv',
    adminCreateProfile: 'create-admin-user-profile',
    adminPatchProfile: 'patch-admin-user-profile',
    adminDeleteProfile: 'delete-admin-user-profile',
    patchPreferences: 'patch-my-preferences',
    getAvatar: 'get-avatar',
    uploadAvatar: 'upload-avatar',
    pickAvatar: 'pick-avatar'
  },
  knowledge: {
    get: 'get-admin-knowledge',
    pick: 'pick-knowledge-files',
    inspect: 'inspect-knowledge-workbook',
    upload: 'upload-knowledge-files',
    patch: 'patch-knowledge-source',
    delete: 'delete-knowledge-source',
    builds: 'get-knowledge-builds',
    rebuild: 'rebuild-knowledge'
  },
  activities: {
    list: 'get-activities',
    syncFeed: 'sync-activity-feed',
    create: 'create-activity',
    recordExternalCommunication: 'record-external-communication',
    sendCommunication: 'send-communication',
    patch: 'patch-activity',
    delete: 'delete-activity'
  },
  automations: {
    list: 'get-automations',
    create: 'create-automation',
    patch: 'patch-automation',
    delete: 'delete-automation',
    run: 'run-automation',
    stopRun: 'stop-automation-run',
    pin: 'pin-automation',
    unpin: 'unpin-automation'
  },
  intakes: {
    list: 'get-intakes',
    create: 'create-intake',
    patch: 'patch-intake',
    delete: 'delete-intake',
    action: 'run-intake-action',
    getLogo: 'get-intake-logo',
    exportZip: 'export-intake-zip',
    downloadFile: 'download-intake-file'
  },
  bulkOperations: {
    list: 'get-bulk-operations',
    get: 'get-bulk-operation',
    create: 'create-bulk-operation',
    patch: 'patch-bulk-operation',
    delete: 'delete-bulk-operation',
    execute: 'execute-bulk-operation',
    reports: 'get-bulk-operation-reports',
    previewQuery: 'preview-bulk-operation-query',
    previewMessage: 'preview-bulk-operation-message'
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
