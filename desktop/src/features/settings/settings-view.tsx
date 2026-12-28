import type { UserPrincipal } from '@pierre/shared/users'
import { lazy, Suspense } from 'react'

import { cn } from '@/shared/lib/utils'
import type { Settings } from '@/shared/types/settings'

import type { LoggedInSettingsPageProps } from './components/logged-in-settings-page'
import { LoginPanel } from './components/login-panel'

const LoggedInSettingsPage = lazy(() =>
  import('./components/logged-in-settings-page').then((m) => ({
    default: m.LoggedInSettingsPage
  }))
)

export function SettingsView({
  hidden,
  isLoggedIn,
  user,
  onLogin,
  ...rest
}: Omit<LoggedInSettingsPageProps, 'user'> & {
  hidden: boolean
  isLoggedIn: boolean
  user: UserPrincipal | null
  onLogin: (s: Settings, meta: { user: UserPrincipal }) => void
}) {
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
          <LoggedInSettingsPage user={user} {...rest} />
        </Suspense>
      ) : (
        <LoginPanel settings={rest.settings} onLogin={onLogin} />
      )}
    </div>
  )
}
