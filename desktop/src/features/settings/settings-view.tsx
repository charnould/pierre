import { lazy, Suspense } from 'react'

import { cn } from '@/shared/lib/utils'
import type { Settings } from '@/shared/types/settings'
import type { UserPrincipal } from '@/shared/types/users'

import { LoginPanel } from './components/login-panel'

const LoggedInSettingsPage = lazy(() =>
  import('./components/logged-in-settings-page').then((module) => ({
    default: module.LoggedInSettingsPage
  }))
)

type SettingsViewProps = {
  hidden: boolean
  settings: Settings
  isLoggedIn: boolean
  user: UserPrincipal | null
  agentName: string
  onLogin: (s: Settings, meta: { user: UserPrincipal }) => void
  onUserChange: (user: UserPrincipal) => void
  onSettingsChange: (settings: Settings) => void
  onHome: () => void
  onLogout: () => void
}

export function SettingsView({
  hidden,
  settings,
  isLoggedIn,
  user,
  agentName,
  onLogin,
  onUserChange,
  onSettingsChange,
  onHome,
  onLogout
}: SettingsViewProps) {
  return (
    <div
      data-tab-panel
      className={cn(
        'bg-background absolute inset-0 min-h-0 flex-col overflow-hidden',
        hidden ? 'hidden' : 'flex'
      )}
    >
      {isLoggedIn && user ? (
        <Suspense fallback={null}>
          <LoggedInSettingsPage
            settings={settings}
            user={user}
            agentName={agentName}
            onHome={onHome}
            onUserChange={onUserChange}
            onSettingsChange={onSettingsChange}
            onLogout={onLogout}
          />
        </Suspense>
      ) : (
        <LoginPanel settings={settings} onLogin={onLogin} />
      )}
    </div>
  )
}
