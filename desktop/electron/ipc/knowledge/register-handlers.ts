import { openAsBlob } from 'node:fs'
import { basename } from 'node:path'

import { BrowserWindow, dialog, ipcMain, session } from 'electron'

import type {
  KnowledgeUploadResponse,
  PickedKnowledgeFile
} from '../../../src/shared/types/knowledge'
import { assertHttpUrl } from '../../lib/assert-http-url'
import { netFetch } from '../../lib/net-fetch'
import { logMainError } from '../../services/logging'
import { IpcChannel } from '../channels'

const windowForDialog = () => BrowserWindow.getFocusedWindow() ?? BrowserWindow.getAllWindows()[0]
const endpoint = (url: string, path = '') => `${assertHttpUrl(url)}/knowledge${path}`

export function registerKnowledgeHandlers(partition: string): void {
  const pickedPaths = new Set<string>()

  ipcMain.handle(IpcChannel.knowledge.pick, async (): Promise<PickedKnowledgeFile[]> => {
    const win = windowForDialog()
    const options = {
      title: 'Ajouter des sources',
      properties: ['openFile', 'multiSelections'] as Array<'openFile' | 'multiSelections'>,
      filters: [
        {
          name: 'Sources Encyclopédie',
          extensions: ['zip', 'csv', 'md', 'docx', 'xlsx', 'xls', 'xlsm', 'xlsb']
        }
      ]
    }
    const result = win
      ? await dialog.showOpenDialog(win, options)
      : await dialog.showOpenDialog(options)
    if (result.canceled || result.filePaths.length === 0) return []
    for (const path of result.filePaths) pickedPaths.add(path)
    return result.filePaths.map((path) => ({ path, name: basename(path) }))
  })

  ipcMain.handle(
    IpcChannel.knowledge.upload,
    async (_, { url, filePaths }: { url: string; filePaths: string[] }) => {
      try {
        if (!Array.isArray(filePaths) || filePaths.some((path) => !pickedPaths.has(path))) {
          return null
        }
        const form = new FormData()
        for (const path of filePaths) {
          form.append('files[]', await openAsBlob(path), basename(path))
          pickedPaths.delete(path)
        }
        const response = await netFetch(endpoint(url, '/sources'), {
          session: session.fromPartition(partition),
          method: 'POST',
          body: form
        })
        return (await response.json()) as KnowledgeUploadResponse
      } catch (error) {
        logMainError('upload-knowledge-files', error)
        return null
      }
    }
  )
}
