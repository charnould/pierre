import { ipcMain, session } from 'electron'

import type {
  BinaryDownloadResult,
  DownloadBinaryParams,
  HttpRequestParams
} from '../../../src/shared/types/ipc'
import { netFetch } from '../../lib/net-fetch'
import { logMainError } from '../../services/logging'
import { IpcChannel } from '../channels'
import { downloadBinary } from '../download-binary'
import { performHttpRequest, resolveHttpUrl } from './execute'

export function registerHttpHandlers(partition: string): void {
  ipcMain.handle(IpcChannel.http.request, async (_, params: HttpRequestParams) =>
    performHttpRequest(params, {
      fetcher: (url, init) => netFetch(url, { ...init, session: init.session as Electron.Session }),
      session: session.fromPartition(partition),
      logError: logMainError
    })
  )

  ipcMain.handle(
    IpcChannel.http.downloadBinary,
    async (_, params: DownloadBinaryParams): Promise<BinaryDownloadResult | null> => {
      try {
        const url = resolveHttpUrl(params.baseUrl, params.path)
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
