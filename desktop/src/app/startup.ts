import type { UserPrincipal } from '@pierre/shared/users'

import { hydrateCustomizationFromServer } from '@/shared/lib/instance-customization'
import { readStoredTab, tabAfterAutoLogin } from '@/shared/lib/session-tab'
import { canAccessTab, type Tab } from '@/shared/lib/tab-registry'
import type { Settings } from '@/shared/types/settings'

export type DesktopStartup =
  | { status: 'missing-settings' }
  | { status: 'logged-out'; settings: Settings }
  | {
      status: 'logged-in'
      settings: Settings
      user: UserPrincipal
      tab: Tab
      agentName: string | null
    }

export async function loadDesktopStartup(): Promise<DesktopStartup> {
  const settings = await window.api?.getSettings()
  if (!settings) return { status: 'missing-settings' }
  if (!settings.url?.trim()) return { status: 'logged-out', settings }
  const [result, agentName] = await Promise.all([
    window.api?.restoreSession
      ? window.api.restoreSession()
      : Promise.resolve({ ok: false as const, message: 'api_unavailable' }),
    hydrateCustomizationFromServer(settings.url)
  ])
  if (!result.ok) return { status: 'logged-out', settings }
  const restored = tabAfterAutoLogin(readStoredTab())
  const tab = canAccessTab(restored, result.user) ? restored : 'home'
  return { status: 'logged-in', settings, user: result.user, tab, agentName }
}
