import { readFile } from 'node:fs/promises'
import { basename } from 'node:path'

import type { ImportAdminUsersResponse, UploadMyAvatarResponse } from '@pierre/shared/users'
import { BrowserWindow, dialog, ipcMain, session } from 'electron'

import type { UploadMyAvatarPayload } from '../../../src/shared/types/window-api'
import { assertConfiguredServerUrl } from '../../lib/assert-server-origin'
import { assertWindowMainFrameSender } from '../../lib/ipc-sender'
import { netFetch } from '../../lib/net-fetch'
import { logMainError } from '../../services/logging'
import type { SettingsStore } from '../../services/settings-store'
import { IPC_CHANNEL } from '../channels'
import { loadPickedAvatar } from './load-picked-avatar'

export function registerUsersHandlers(
  partition: string,
  deps: {
    getStore: () => SettingsStore | null
    getWindow: () => BrowserWindow | null
  }
): void {
  ipcMain.handle(IPC_CHANNEL.users.adminImportCsv, async (event, { url }: { url: string }) => {
    assertWindowMainFrameSender(event, deps.getWindow)
    const win = BrowserWindow.getFocusedWindow() ?? BrowserWindow.getAllWindows()[0]
    const options = {
      title: 'Importer des utilisateurs',
      properties: ['openFile'] as Array<'openFile'>,
      filters: [{ name: 'CSV', extensions: ['csv'] }]
    }
    const result = win
      ? await dialog.showOpenDialog(win, options)
      : await dialog.showOpenDialog(options)
    const path = result.filePaths[0]
    if (result.canceled || !path) return null

    try {
      const baseUrl = assertConfiguredServerUrl(deps.getStore(), url)
      const bytes = await readFile(path)
      const form = new FormData()
      form.set('file', new File([bytes], basename(path), { type: 'text/csv' }))
      const resp = await netFetch(`${baseUrl}/admin/users/import`, {
        session: session.fromPartition(partition),
        method: 'POST',
        body: form,
        timeoutMs: 60_000
      })
      return (await resp.json()) as ImportAdminUsersResponse
    } catch (error) {
      logMainError('import-admin-users-csv', error)
      return null
    }
  })

  ipcMain.handle(IPC_CHANNEL.users.pickAvatar, async (event) => {
    assertWindowMainFrameSender(event, deps.getWindow)
    const win = BrowserWindow.getFocusedWindow() ?? BrowserWindow.getAllWindows()[0]
    const options = {
      title: 'Choisir une photo',
      properties: ['openFile'] as Array<'openFile'>,
      filters: [
        {
          name: 'Images',
          extensions: ['jpg', 'jpeg', 'png', 'webp', 'heic', 'heif']
        }
      ]
    }
    const result = win
      ? await dialog.showOpenDialog(win, options)
      : await dialog.showOpenDialog(options)
    if (result.canceled || !result.filePaths[0]) return null
    try {
      return await loadPickedAvatar(result.filePaths[0])
    } catch (error) {
      logMainError('pick-avatar', error)
      throw error
    }
  })

  ipcMain.handle(IPC_CHANNEL.users.uploadAvatar, async (event, params: UploadMyAvatarPayload) => {
    try {
      assertWindowMainFrameSender(event, deps.getWindow)
      const baseUrl = assertConfiguredServerUrl(deps.getStore(), params.url)
      const bytes = new Uint8Array(params.buffer)
      const formData = new FormData()
      formData.set(
        'avatar',
        new File([bytes], params.name || 'avatar.webp', {
          type: params.type || 'image/webp'
        })
      )
      const resp = await netFetch(`${baseUrl}/me/avatar`, {
        session: session.fromPartition(partition),
        method: 'POST',
        body: formData
      })
      if (!resp.ok) {
        logMainError('upload-avatar', new Error(`${resp.status} ${await resp.text()}`))
        return null
      }
      return (await resp.json()) as UploadMyAvatarResponse
    } catch (error) {
      logMainError('upload-avatar', error)
      return null
    }
  })
}
