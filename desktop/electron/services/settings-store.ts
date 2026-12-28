import { chmodSync, existsSync, mkdirSync, readFileSync, unlinkSync, writeFileSync } from 'node:fs'
import { dirname } from 'node:path'

import { isRecord } from '@pierre/shared/primitives'

import {
  buildFactoryUiSettingsDocument,
  formatUiSettingsFileContent,
  type MascotSettings,
  parseUiSettings,
  resolveUiSettingsFromRaw,
  type TicketsTableSettings,
  type UiSettings,
  type WindowSettings,
  type WorkflowSettings
} from '../../src/shared/lib/ui-settings/schema'
import { logMainError } from './logging'
import {
  parseAndPatchMascot,
  parseAndPatchTicketsTable,
  parseAndPatchWindow,
  parseAndPatchWorkflow
} from './ui-settings-patch'
import { createWriteQueue } from './write-queue'

export type SettingsStore = {
  readSettings: () => Record<string, unknown> | null
  writeSettings: (data: unknown) => void
  readUiSettingsRaw: () => Record<string, unknown>
  readUiSettingsContent: () => string
  writeUiSettingsSerialized: (data: unknown) => Promise<UiSettings>
  resetUiSettingsSerialized: () => Promise<UiSettings>
  patchTicketsTableSerialized: (partial: Partial<TicketsTableSettings>) => Promise<UiSettings>
  patchWorkflowSerialized: (partial: Partial<WorkflowSettings>) => Promise<UiSettings>
  patchWindowSerialized: (partial: Partial<WindowSettings>) => Promise<UiSettings>
  patchMascotSerialized: (partial: Partial<MascotSettings>) => Promise<UiSettings>
}

const SETTINGS_KEYS = [
  'url',
  'email',
  'updatesReadSlugs',
  'showOwnActivity',
  'followedActivityAuthors',
  'dictation'
] as const

function normalizeSettingsDocument(data: unknown): Record<string, unknown> {
  if (!isRecord(data)) return {}
  return Object.fromEntries(
    SETTINGS_KEYS.flatMap((key) => (data[key] === undefined ? [] : [[key, data[key]]]))
  )
}

function readJsonFile(path: string): { raw: string; parsed: Record<string, unknown> } | null {
  if (!existsSync(path)) return null
  try {
    const raw = readFileSync(path, 'utf-8')
    return { raw, parsed: JSON.parse(raw) as Record<string, unknown> }
  } catch (error) {
    logMainError(`read:${path}`, error)
    return null
  }
}

export function createSettingsStore(settingsPath: string, uiSettingsPath: string): SettingsStore {
  const uiWriteQueue = createWriteQueue()
  function ensureDir(p: string) {
    const dir = dirname(p)
    if (!existsSync(dir)) mkdirSync(dir, { recursive: true })
  }

  function persistSettingsDocument(document: unknown): void {
    ensureDir(settingsPath)
    writeFileSync(settingsPath, JSON.stringify(document, null, 2), {
      mode: 0o600
    })
    try {
      chmodSync(settingsPath, 0o600)
    } catch (error) {
      logMainError('settings-chmod', error)
    }
  }

  function readUiSettingsRaw(): Record<string, unknown> {
    return readJsonFile(uiSettingsPath)?.parsed ?? {}
  }

  function replaceUiSettingsFile(data: unknown): UiSettings {
    ensureDir(uiSettingsPath)
    const normalized = parseUiSettings(data)
    writeFileSync(uiSettingsPath, formatUiSettingsFileContent(normalized))
    return resolveUiSettingsFromRaw(normalized)
  }

  function patchSection(
    tag: string,
    patch: (raw: Record<string, unknown>) => Record<string, unknown>
  ): Promise<UiSettings> {
    return uiWriteQueue.enqueue(() => {
      try {
        return replaceUiSettingsFile(patch(readUiSettingsRaw()))
      } catch (error) {
        logMainError(tag, error)
        return resolveUiSettingsFromRaw(readUiSettingsRaw())
      }
    })
  }

  return {
    readSettings: () => {
      const entry = readJsonFile(settingsPath)
      if (!entry) return null
      if (!isRecord(entry.parsed)) return entry.parsed
      const normalized = normalizeSettingsDocument(entry.parsed)
      if (JSON.stringify(normalized) !== JSON.stringify(entry.parsed)) {
        persistSettingsDocument(normalized)
      }
      return normalized
    },
    writeSettings: (data) => persistSettingsDocument(normalizeSettingsDocument(data)),
    readUiSettingsRaw,
    readUiSettingsContent: () => {
      const entry = readJsonFile(uiSettingsPath)
      if (entry) return entry.raw
      try {
        return readFileSync(uiSettingsPath, 'utf-8')
      } catch (error) {
        logMainError('read-ui-settings-content', error)
        return '{}\n'
      }
    },
    writeUiSettingsSerialized: (data) => uiWriteQueue.enqueue(() => replaceUiSettingsFile(data)),
    resetUiSettingsSerialized: () =>
      uiWriteQueue.enqueue(() => {
        if (existsSync(uiSettingsPath)) unlinkSync(uiSettingsPath)
        return replaceUiSettingsFile(buildFactoryUiSettingsDocument())
      }),
    patchTicketsTableSerialized: (p) =>
      patchSection('patch-ui-settings-tickets-table', (r) => parseAndPatchTicketsTable(r, p)),
    patchWorkflowSerialized: (p) =>
      patchSection('patch-ui-settings-workflow', (r) => parseAndPatchWorkflow(r, p)),
    patchWindowSerialized: (p) =>
      patchSection('patch-ui-settings-window', (r) => parseAndPatchWindow(r, p)),
    patchMascotSerialized: (p) =>
      patchSection('patch-ui-settings-mascot', (r) => parseAndPatchMascot(r, p))
  }
}
