import {
  chmodSync,
  existsSync,
  mkdirSync,
  readFileSync,
  statSync,
  unlinkSync,
  writeFileSync
} from 'fs'
import { dirname } from 'path'

import {
  type AutomationsSettings,
  buildFactoryUiSettingsDocument,
  formatUiSettingsFileContent,
  type MascotSettings,
  parseUiSettings,
  resolveUiSettingsFromRaw,
  type TicketsTableSettings,
  type UiSettings,
  type UpdatesSettings,
  type WindowSettings,
  type WorkflowSettings
} from '../../src/shared/lib/ui-settings/schema'
import { logMainError } from './logging'
import {
  parseAndPatchAutomations,
  parseAndPatchMascot,
  parseAndPatchTicketsTable,
  parseAndPatchUpdates,
  parseAndPatchWindow,
  parseAndPatchWorkflow
} from './ui-settings-patch'
import { createWriteQueue } from './write-queue'

/**
 * Minimal read/write wrapper around user settings JSON files.
 */
export type SettingsStore = {
  readSettings: () => Record<string, unknown> | null
  writeSettings: (data: unknown) => void
  readUiSettingsRaw: () => Record<string, unknown>
  readUiSettingsContent: () => string
  /**
   * Replaces `ui-settings.json` with the parsed document (not a merge).
   * Serialized — safe under concurrent IPC from the renderer.
   */
  writeUiSettingsSerialized: (data: unknown) => Promise<UiSettings>
  /** Replaces `ui-settings.json` with factory defaults (`{}`), without merging disk state. */
  resetUiSettingsSerialized: () => Promise<UiSettings>
  /** Serialized patch of `tickets.table` only. */
  patchTicketsTableSerialized: (partial: Partial<TicketsTableSettings>) => Promise<UiSettings>
  /** Serialized patch of `workflow` only. */
  patchWorkflowSerialized: (partial: Partial<WorkflowSettings>) => Promise<UiSettings>
  /** Serialized patch of `automations` only. */
  patchAutomationsSerialized: (partial: Partial<AutomationsSettings>) => Promise<UiSettings>
  /** Serialized patch of `updates` only. */
  patchUpdatesSerialized: (partial: Partial<UpdatesSettings>) => Promise<UiSettings>
  /** Serialized patch of `window` only. */
  patchWindowSerialized: (partial: Partial<WindowSettings>) => Promise<UiSettings>
  /** Serialized patch of `mascot` only. */
  patchMascotSerialized: (partial: Partial<MascotSettings>) => Promise<UiSettings>
}

function ensureParentDirectory(path: string): void {
  const dir = dirname(path)
  if (!existsSync(dir)) mkdirSync(dir, { recursive: true })
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value)

const SETTINGS_KEYS = [
  'url',
  'email',
  'updatesNotify',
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

type CachedJsonFile = {
  mtimeMs: number
  size: number
  raw: string
  parsed: Record<string, unknown>
}

function readJsonFileCached(
  path: string,
  cache: { current: CachedJsonFile | null }
): { raw: string; parsed: Record<string, unknown> } | null {
  let stat
  try {
    stat = statSync(path)
  } catch {
    cache.current = null
    return null
  }
  const hit = cache.current
  if (hit && hit.mtimeMs === stat.mtimeMs && hit.size === stat.size) {
    return { raw: hit.raw, parsed: hit.parsed }
  }
  try {
    const raw = readFileSync(path, 'utf-8')
    const parsed = JSON.parse(raw) as Record<string, unknown>
    cache.current = { mtimeMs: stat.mtimeMs, size: stat.size, raw, parsed }
    return { raw, parsed }
  } catch (error) {
    cache.current = null
    logMainError(`read:${path}`, error)
    return null
  }
}

/** Creates a file-backed store with a single-writer queue for UI settings. */
export function createSettingsStore(settingsPath: string, uiSettingsPath: string): SettingsStore {
  const uiWriteQueue = createWriteQueue()
  const settingsCache: { current: CachedJsonFile | null } = { current: null }
  const uiSettingsCache: { current: CachedJsonFile | null } = { current: null }

  const persistSettingsDocument = (document: unknown): void => {
    ensureParentDirectory(settingsPath)
    const raw = JSON.stringify(document, null, 2)
    writeFileSync(settingsPath, raw, { mode: 0o600 })
    try {
      const stat = statSync(settingsPath)
      settingsCache.current = {
        mtimeMs: stat.mtimeMs,
        size: stat.size,
        raw,
        parsed: isRecord(document) ? document : {}
      }
    } catch {
      settingsCache.current = null
    }
    try {
      // `mode` only applies when the file is created, so tighten pre-existing
      // ones too — this file used to be world-readable.
      chmodSync(settingsPath, 0o600)
    } catch (error) {
      // The settings are already saved; a filesystem that refuses the mode must
      // not turn into a failed login.
      logMainError('settings-chmod', error)
    }
  }

  const readUiSettingsRaw = (): Record<string, unknown> =>
    readJsonFileCached(uiSettingsPath, uiSettingsCache)?.parsed ?? {}

  /** Parses `data` and writes that document as the whole file (trailing newline). */
  const replaceUiSettingsFile = (data: unknown): UiSettings => {
    ensureParentDirectory(uiSettingsPath)
    const normalized = parseUiSettings(data)
    const raw = formatUiSettingsFileContent(normalized)
    writeFileSync(uiSettingsPath, raw)
    try {
      const stat = statSync(uiSettingsPath)
      uiSettingsCache.current = {
        mtimeMs: stat.mtimeMs,
        size: stat.size,
        raw,
        parsed: normalized as unknown as Record<string, unknown>
      }
    } catch {
      uiSettingsCache.current = null
    }
    return resolveUiSettingsFromRaw(normalized)
  }

  /**
   * Shared scaffolding for the six section patches: serialize against the other
   * writers, patch what is on disk, write the patched document as a replace, and
   * on failure log under the section's own tag and hand back the unchanged
   * document rather than propagating.
   */
  const patchUiSettingsSection = (
    tag: string,
    patch: (raw: Record<string, unknown>) => Record<string, unknown>
  ): Promise<UiSettings> =>
    uiWriteQueue.enqueue(() => {
      try {
        return replaceUiSettingsFile(patch(readUiSettingsRaw()))
      } catch (error) {
        logMainError(tag, error)
        return resolveUiSettingsFromRaw(readUiSettingsRaw())
      }
    })

  return {
    readSettings: () => {
      const entry = readJsonFileCached(settingsPath, settingsCache)
      if (!entry) return null
      const raw = entry.parsed
      if (!isRecord(raw)) return raw
      const normalized = normalizeSettingsDocument(raw)
      if (JSON.stringify(normalized) !== JSON.stringify(raw)) persistSettingsDocument(normalized)
      return normalized
    },

    writeSettings: (data) => persistSettingsDocument(normalizeSettingsDocument(data)),

    readUiSettingsRaw,
    readUiSettingsContent: () => {
      const entry = readJsonFileCached(uiSettingsPath, uiSettingsCache)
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
        uiSettingsCache.current = null
        if (existsSync(uiSettingsPath)) {
          unlinkSync(uiSettingsPath)
        }
        return replaceUiSettingsFile(buildFactoryUiSettingsDocument())
      }),

    patchTicketsTableSerialized: (partial) =>
      patchUiSettingsSection('patch-ui-settings-tickets-table', (raw) =>
        parseAndPatchTicketsTable(raw, partial)
      ),

    patchWorkflowSerialized: (partial) =>
      patchUiSettingsSection('patch-ui-settings-workflow', (raw) =>
        parseAndPatchWorkflow(raw, partial)
      ),

    patchAutomationsSerialized: (partial) =>
      patchUiSettingsSection('patch-ui-settings-automations', (raw) =>
        parseAndPatchAutomations(raw, partial)
      ),

    patchUpdatesSerialized: (partial) =>
      patchUiSettingsSection('patch-ui-settings-updates', (raw) =>
        parseAndPatchUpdates(raw, partial)
      ),

    patchWindowSerialized: (partial) =>
      patchUiSettingsSection('patch-ui-settings-window', (raw) =>
        parseAndPatchWindow(raw, partial)
      ),

    patchMascotSerialized: (partial) =>
      patchUiSettingsSection('patch-ui-settings-mascot', (raw) => parseAndPatchMascot(raw, partial))
  }
}
