import { parseUiSettings } from '../../src/shared/lib/ui-settings/schema'
import type { SettingsStore } from './settings-store'
import { boundsToPartial, parseWindowBoundsFromSettings, type WindowBounds } from './window-bounds'

/**
 * Builds the document to persist on launch: known keys from `raw`, plus missing
 * window bounds. Unknown keys are dropped.
 */
export function seedUiSettingsDocument(
  raw: Record<string, unknown>,
  windowBounds?: WindowBounds
): Record<string, unknown> {
  const next: Record<string, unknown> = { ...parseUiSettings(raw) }

  if (!parseWindowBoundsFromSettings(next) && windowBounds) {
    next['window'] = boundsToPartial(windowBounds)
  }

  return next
}

export function seedMissingUiSettingsDefaults(
  store: SettingsStore,
  windowBounds?: WindowBounds
): Promise<void> {
  return store
    .writeUiSettingsSerialized(seedUiSettingsDocument(store.readUiSettingsRaw(), windowBounds))
    .then(() => undefined)
}
