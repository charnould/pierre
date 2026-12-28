import { type BrowserWindow, ipcMain, session, shell, systemPreferences } from 'electron'

import { assertConfiguredServerUrl } from '../../lib/assert-server-origin'
import { assertWindowMainFrameSender } from '../../lib/ipc-sender'
import { netFetch } from '../../lib/net-fetch'
import type { SettingsStore } from '../../services/settings-store'
import { IPC_CHANNEL } from '../channels'

const PRIVACY: Partial<Record<NodeJS.Platform, string>> = {
  darwin: 'x-apple.systempreferences:com.apple.preference.security?Privacy_Microphone',
  win32: 'ms-settings:privacy-microphone'
}

export function registerDictationHandlers(
  partition: string,
  deps: {
    getStore: () => SettingsStore | null
    getWindow: () => BrowserWindow | null
  }
): void {
  ipcMain.handle(
    IPC_CHANNEL.dictation.transcribe,
    async (event, params: { url: string; pcm: Uint8Array }) => {
      assertWindowMainFrameSender(event, deps.getWindow)
      const baseUrl = assertConfiguredServerUrl(deps.getStore(), params.url)
      const response = await netFetch(`${baseUrl}/speech/transcribe`, {
        method: 'POST',
        headers: { 'content-type': 'application/octet-stream' },
        body: new Uint8Array(params.pcm),
        timeoutMs: 90_000,
        session: session.fromPartition(partition)
      })
      const body = (await response.json().catch(() => null)) as {
        data?: { text?: unknown }
        error?: { message?: unknown }
      } | null
      if (!response.ok) {
        throw new Error(
          typeof body?.error?.message === 'string'
            ? body.error.message
            : 'La transcription a échoué.'
        )
      }
      return {
        text: typeof body?.data?.text === 'string' ? body.data.text : ''
      }
    }
  )

  ipcMain.handle(IPC_CHANNEL.dictation.requestMicrophone, async (event) => {
    assertWindowMainFrameSender(event, deps.getWindow)
    return process.platform !== 'darwin' ? true : systemPreferences.askForMediaAccess('microphone')
  })

  ipcMain.handle(IPC_CHANNEL.dictation.openMicrophoneSettings, async (event) => {
    assertWindowMainFrameSender(event, deps.getWindow)
    const url = PRIVACY[process.platform]
    if (!url) return false
    await shell.openExternal(url)
    return true
  })
}
