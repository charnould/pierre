import type { SettingsStore } from '../services/settings-store'
import { assertHttpUrl } from './assert-http-url'

/**
 * Resolves the configured PIERRE server URL from main-process settings and verifies
 * that any renderer-supplied URL matches its exact origin (preventing main-process SSRF).
 */
export function assertConfiguredServerUrl(
  store: SettingsStore | null,
  requestedUrl?: string
): string {
  const saved = store?.readSettings()
  const configuredRaw = typeof saved?.['url'] === 'string' ? saved['url'].trim() : ''
  if (!configuredRaw) {
    throw new Error('Server URL is not configured')
  }
  const configured = assertHttpUrl(configuredRaw)
  if (requestedUrl !== undefined && requestedUrl.trim() !== '') {
    const requested = assertHttpUrl(requestedUrl)
    if (new URL(requested).origin !== new URL(configured).origin) {
      throw new Error('Requested URL origin does not match configured server origin')
    }
    return requested
  }
  return configured
}
