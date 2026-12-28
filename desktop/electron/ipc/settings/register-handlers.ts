import { type BrowserWindow, ipcMain } from 'electron'

import type {
  TicketsTableSettings,
  WorkflowSettings
} from '../../../src/shared/lib/ui-settings/schema'
import { resolveUiSettingsFromRaw } from '../../../src/shared/lib/ui-settings/schema'
import type { SettingsStore } from '../../services/settings-store'
import { applyWindowBoundsFromSettings, type WindowStateHandle } from '../../services/window-state'
import { IPC_CHANNEL } from '../channels'

type SettingsHandlersContext = {
  getWindow: () => BrowserWindow | null
  getWindowStateHandle: () => WindowStateHandle | null
}

/**
 * Registers settings-related IPC handlers.
 */
export function registerSettingsHandlers(
  store: SettingsStore,
  uiSettingsPath: string,
  ctx?: SettingsHandlersContext
): void {
  ipcMain.handle(IPC_CHANNEL.settings.get, () => store.readSettings() ?? {})

  ipcMain.handle(IPC_CHANNEL.settings.save, (_, data) => {
    store.writeSettings(data)
    return true
  })

  ipcMain.handle(IPC_CHANNEL.uiSettings.get, () =>
    resolveUiSettingsFromRaw(store.readUiSettingsRaw())
  )

  ipcMain.handle(IPC_CHANNEL.uiSettings.getFile, () => store.readUiSettingsContent())

  ipcMain.handle(IPC_CHANNEL.uiSettings.save, async (_, raw) => {
    const result = await store.writeUiSettingsSerialized(raw)
    if (ctx) {
      applyWindowBoundsFromSettings(
        ctx.getWindow(),
        { window: result.window ?? {} },
        ctx.getWindowStateHandle()
      )
    }
    return result
  })

  ipcMain.handle(
    IPC_CHANNEL.uiSettings.patchTicketsTable,
    (_, partial: Partial<TicketsTableSettings>) => store.patchTicketsTableSerialized(partial)
  )

  ipcMain.handle(IPC_CHANNEL.uiSettings.patchWorkflow, (_, partial: Partial<WorkflowSettings>) =>
    store.patchWorkflowSerialized(partial)
  )

  ipcMain.handle(IPC_CHANNEL.uiSettings.getPath, () => uiSettingsPath)

  ipcMain.handle(IPC_CHANNEL.uiSettings.reset, async () => {
    const result = await store.resetUiSettingsSerialized()
    if (ctx) {
      applyWindowBoundsFromSettings(
        ctx.getWindow(),
        { window: result.window ?? {} },
        ctx.getWindowStateHandle()
      )
    }
    return result
  })
}
