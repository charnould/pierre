import { openAsBlob } from 'node:fs'
import { basename } from 'node:path'

import type { KnowledgeUploadResponse } from '@pierre/shared/knowledge'
import { BrowserWindow, dialog, ipcMain, session } from 'electron'

import type { PickedKnowledgeFile } from '../../../src/shared/types/window-api'
import { assertConfiguredServerUrl } from '../../lib/assert-server-origin'
import { assertWindowMainFrameSender } from '../../lib/ipc-sender'
import { netFetch } from '../../lib/net-fetch'
import { logMainError } from '../../services/logging'
import type { SettingsStore } from '../../services/settings-store'
import { IPC_CHANNEL } from '../channels'

function windowForDialog() {
  return BrowserWindow.getFocusedWindow() ?? BrowserWindow.getAllWindows()[0]
}

export function registerKnowledgeHandlers(
  partition: string,
  deps: {
    getStore: () => SettingsStore | null
    getWindow: () => BrowserWindow | null
  }
): void {
  const pickedPaths = new Set<string>()

  ipcMain.handle(IPC_CHANNEL.knowledge.pick, async (event): Promise<PickedKnowledgeFile[]> => {
    assertWindowMainFrameSender(event, deps.getWindow)
    const win = windowForDialog()
    const options = {
      title: 'Ajouter des sources',
      properties: ['openFile', 'multiSelections'] as Array<'openFile' | 'multiSelections'>,
      filters: [
        {
          name: 'Sources Encyclopédie',
          extensions: ['sqlite', 'csv', 'md', 'docx', 'xlsx', 'xls', 'xlsm', 'xlsb']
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
    IPC_CHANNEL.knowledge.upload,
    async (event, { url, filePaths }: { url: string; filePaths: string[] }) => {
      try {
        assertWindowMainFrameSender(event, deps.getWindow)
        const baseUrl = assertConfiguredServerUrl(deps.getStore(), url)
        if (!Array.isArray(filePaths) || filePaths.some((path) => !pickedPaths.has(path))) {
          return null
        }
        const form = new FormData()
        for (const path of filePaths) {
          form.append('files[]', await openAsBlob(path), basename(path))
          pickedPaths.delete(path)
        }
        const response = await netFetch(`${baseUrl}/knowledge/sources`, {
          session: session.fromPartition(partition),
          method: 'POST',
          body: form,
          timeoutMs: 120_000
        })
        return (await response.json()) as KnowledgeUploadResponse
      } catch (error) {
        logMainError('upload-knowledge-files', error)
        return null
      }
    }
  )
}
