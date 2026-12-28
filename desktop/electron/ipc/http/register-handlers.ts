import { type BrowserWindow, ipcMain, session } from 'electron'

import type {
  BinaryDownloadResult,
  DownloadBinaryParams,
  HttpRequestParams
} from '../../../src/shared/types/window-api'
import { assertConfiguredServerUrl } from '../../lib/assert-server-origin'
import { assertWindowMainFrameSender } from '../../lib/ipc-sender'
import { netFetch } from '../../lib/net-fetch'
import { logMainError } from '../../services/logging'
import type { SettingsStore } from '../../services/settings-store'
import { IPC_CHANNEL } from '../channels'
import { downloadBinary } from '../download-binary'
import { performHttpRequest, resolveHttpUrl } from './execute'

export function registerHttpHandlers(
  partition: string,
  deps: {
    getStore: () => SettingsStore | null
    getWindow: () => BrowserWindow | null
  }
): void {
  ipcMain.handle(IPC_CHANNEL.http.request, async (event, params: HttpRequestParams) => {
    assertWindowMainFrameSender(event, deps.getWindow)
    const baseUrl = assertConfiguredServerUrl(deps.getStore(), params.baseUrl)
    return performHttpRequest(
      { ...params, baseUrl },
      {
        fetcher: (url, init) =>
          netFetch(url, {
            ...init,
            session: init.session as Electron.Session
          }),
        session: session.fromPartition(partition),
        logError: logMainError
      }
    )
  })

  ipcMain.handle(
    IPC_CHANNEL.http.downloadBinary,
    async (event, params: DownloadBinaryParams): Promise<BinaryDownloadResult | null> => {
      try {
        assertWindowMainFrameSender(event, deps.getWindow)
        const baseUrl = assertConfiguredServerUrl(deps.getStore(), params.baseUrl)
        const url = resolveHttpUrl(baseUrl, params.path)
        return downloadBinary({
          partition,
          url,
          method: params.method,
          body: params.body,
          fallbackFilename: params.fallbackFilename,
          fallbackError: params.fallbackError,
          label: params.label,
          filters: params.filters
        })
      } catch (error) {
        logMainError(params.label, error)
        return null
      }
    }
  )
}
