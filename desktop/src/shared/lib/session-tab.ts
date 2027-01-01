import { warnRenderer } from './renderer-log'
import { isTab, type Tab } from './tab-registry'

/** sessionStorage key for the last active tab (survives Vite HMR remounts in dev). */
export const ACTIVE_TAB_STORAGE_KEY = 'pierre:activeTab'

/**
 * Reads the persisted tab from sessionStorage.
 * @returns The stored tab, or `null` if missing or invalid.
 */
export function readStoredTab(storage: Storage = sessionStorage): Tab | null {
  try {
    const raw = storage.getItem(ACTIVE_TAB_STORAGE_KEY)
    if (!raw) return null
    if (!isTab(raw)) return null
    return raw
  } catch (error) {
    warnRenderer('session-tab.readStoredTab', error)
    return null
  }
}

/** Sans effet durable pour `settings` (connexion) et `about`, vide sans dossier choisi. */
export function writeStoredTab(tab: Tab, storage: Storage = sessionStorage): void {
  try {
    if (tab === 'settings' || tab === 'about') storage.removeItem(ACTIVE_TAB_STORAGE_KEY)
    else storage.setItem(ACTIVE_TAB_STORAGE_KEY, tab)
  } catch (error) {
    warnRenderer('session-tab.writeStoredTab', error)
  }
}
