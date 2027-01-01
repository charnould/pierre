import type { UnitRow } from '@pierre/shared/units'
import type { UserPrincipal } from '@pierre/shared/users'
import { lazy, startTransition, Suspense, useEffect, useEffectEvent, useRef, useState } from 'react'

import { AgentIdentityProvider, DEFAULT_AGENT_NAME } from '@/contexts/agent-identity-context'
import { TabNavigationProvider } from '@/contexts/tab-navigation-context'
import { UiSettingsProvider } from '@/contexts/ui-settings-context'
import { ActivityNotificationsTrigger } from '@/features/activity/components/activity-notifications-trigger'
import { useActivityFeed } from '@/features/activity/hooks/use-activity-feed'
import {
  ActivityRailProvider,
  useActivityRailActions,
  useActivityRailContextTarget,
  useActivityRailPanel
} from '@/features/activity/lib/activity-rail-context'
import { FloatingComposerTrigger } from '@/features/chat/components/floating-composer-trigger'
import { clearIntakeLogoCache } from '@/features/intakes/hooks/use-intake-logo'
import { MorseProvider } from '@/features/morse/morse-provider'
import { clearRepaymentTimelineCache } from '@/features/repayment/lib/repayment-timeline-cache'
import { FindInPageBar } from '@/shared/components/find-in-page/find-in-page-bar'
import { TitleBar } from '@/shared/components/layout/title-bar'
import { toast, Toaster } from '@/shared/components/ui/toast'
import { TooltipProvider } from '@/shared/components/ui/tooltip'
import { useAppEscapeHome } from '@/shared/hooks/use-app-escape-home'
import { invalidateInspectorTimeline } from '@/shared/hooks/use-inspector-timeline'
import { releaseHiddenPanelFocus } from '@/shared/lib/dom-utils'
import {
  hydrateCustomizationFromServer,
  resetCustomization
} from '@/shared/lib/instance-customization'
import { setSetupAdministrator, useSetupRequest } from '@/shared/lib/open-setup'
import { clearOrgUsersCache, fetchOrgUsers } from '@/shared/lib/org-users-cache'
import { warnRenderer } from '@/shared/lib/renderer-log'
import { writeStoredTab } from '@/shared/lib/session-tab'
import { canAccessTab, type Tab } from '@/shared/lib/tab-registry'
import type { Settings } from '@/shared/types/settings'

import { AppErrorBoundary } from './app-error-boundary'
import { AppUpdateScreen, useAppUpdateState } from './app-update-screen'
import { loadDesktopStartup } from './startup'
import { TabWorkspace } from './tab-workspace'

const ActivityPanel = lazy(() =>
  import('@/features/activity/activity-panel').then((m) => ({
    default: m.ActivityPanel
  }))
)
const FloatingComposer = lazy(() =>
  import('@/features/chat/floating-composer').then((m) => ({
    default: m.FloatingComposer
  }))
)

type AppContentProps = {
  activeTab: Tab
  settings: Settings
  isLoggedIn: boolean
  user: UserPrincipal | null
  userLogin: string
  agentName: string
  onNavigate: (tab: Tab) => void
  onLogin: (s: Settings, meta: { user: UserPrincipal }) => void
  onLogout: () => Promise<void>
  setSettings: React.Dispatch<React.SetStateAction<Settings>>
  setUser: React.Dispatch<React.SetStateAction<UserPrincipal | null>>
}

function AppContent({
  activeTab,
  settings,
  isLoggedIn,
  user,
  userLogin,
  agentName,
  onNavigate,
  onLogin,
  onLogout,
  setSettings,
  setUser
}: AppContentProps) {
  const [composerOpen, setComposerOpen] = useState(false)
  const [hasUnread, setHasUnread] = useState(false)
  const [dossier, setDossier] = useState<UnitRow | null>(null)
  const [hasOpenedActivity, setHasOpenedActivity] = useState(false)

  function handleTabChange(tab: Tab) {
    if (!canAccessTab(tab, user)) return
    startTransition(() => onNavigate(tab))
  }
  function handleComposerOpenChange(isOpen: boolean) {
    setComposerOpen(isOpen)
    if (isOpen) setHasUnread(false)
  }
  function openDossier(unit: UnitRow) {
    // Le cache de l’historique n’expire jamais seul : un dossier choisi est toujours relu.
    invalidateInspectorTimeline(settings.url)
    setDossier(unit)
    handleTabChange('about')
  }

  const setupRequest = useSetupRequest()
  const openAdministration = useEffectEvent(() => handleTabChange('administration'))
  useEffect(() => {
    setSetupAdministrator(user?.isAdministrator === true)
  }, [user])
  useEffect(() => {
    if (setupRequest) openAdministration()
  }, [setupRequest])
  useEffect(() => {
    if (isLoggedIn && settings.url) void fetchOrgUsers(settings.url)
  }, [isLoggedIn, settings.url])

  const feed = useActivityFeed({
    settings,
    onSettingsChange: setSettings,
    userLogin,
    isLoggedIn
  })
  const notifications = feed.notifications
  const { setOpen } = useActivityRailActions()
  const { open: activityOpen, readerTarget } = useActivityRailPanel()
  const { contextTarget } = useActivityRailContextTarget()
  if (!user && (composerOpen || hasUnread)) {
    setComposerOpen(false)
    setHasUnread(false)
  }
  if ((activityOpen || contextTarget != null) && !hasOpenedActivity) setHasOpenedActivity(true)

  useEffect(() => {
    void window.api?.setMascotUnreadCount?.(feed.unreadCount, {
      orbit: activeTab !== 'home'
    })
  }, [activeTab, feed.unreadCount])
  useEffect(() => {
    void window.api?.syncMascotVisibility?.(isLoggedIn)
  }, [isLoggedIn])
  useEffect(() => window.api?.onOpenNotificationsFromMascot?.(() => setOpen(true)), [setOpen])
  useEffect(() => {
    releaseHiddenPanelFocus()
  }, [activeTab])
  useEffect(() => {
    if (isLoggedIn && user && !canAccessTab(activeTab, user)) onNavigate('home')
  }, [activeTab, isLoggedIn, onNavigate, user])

  useAppEscapeHome({
    activeTab,
    isLoggedIn,
    onGoHome: () => handleTabChange('home')
  })

  return (
    <TabNavigationProvider value={handleTabChange}>
      <MorseProvider settings={settings}>
        <div className="flex h-full flex-col overflow-hidden">
          <TitleBar
            activeTab={activeTab}
            user={user}
            onTabChange={handleTabChange}
            notifications={<ActivityNotificationsTrigger unreadCount={feed.unreadCount} />}
            composer={
              <FloatingComposerTrigger
                isOpen={composerOpen}
                hasUnread={hasUnread}
                onToggle={() => handleComposerOpenChange(!composerOpen)}
              />
            }
          />
          {user && settings.url ? (
            <AppErrorBoundary resetKey={composerOpen ? 'open' : 'closed'}>
              <Suspense fallback={null}>
                <FloatingComposer
                  key={settings.url}
                  url={settings.url}
                  agentName={agentName}
                  accessSignature={`${user.isAdministrator ? '1' : '0'}:${user.profileId ?? ''}:${user.moduleIds.join(',')}`}
                  canSearch={canAccessTab('about', user)}
                  isHome={activeTab === 'home'}
                  isOpen={composerOpen}
                  hasUnread={hasUnread}
                  onOpenChange={handleComposerOpenChange}
                  onUnreadChange={setHasUnread}
                  onOpenDossier={openDossier}
                />
              </Suspense>
            </AppErrorBoundary>
          ) : null}
          {user && hasOpenedActivity ? (
            <AppErrorBoundary resetKey={activityOpen ? 'open' : 'closed'}>
              <Suspense fallback={null}>
                <ActivityPanel feed={feed} url={settings.url} userLogin={userLogin} />
              </Suspense>
            </AppErrorBoundary>
          ) : null}
          <main className="bg-background relative flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden">
            <TabWorkspace
              activeTab={activeTab}
              isLoggedIn={isLoggedIn}
              settings={settings}
              agentName={agentName}
              userLogin={userLogin}
              feed={feed}
              notifications={notifications}
              repaymentDeps={{ notifications, userLogin }}
              readerTarget={readerTarget}
              dossier={dossier}
              onTabChange={handleTabChange}
              onLogin={onLogin}
              onCurrentUserPasswordChange={onLogout}
              onUserChange={setUser}
              onSettingsChange={setSettings}
              onLogout={() => void onLogout()}
              user={user}
            />
          </main>
        </div>
      </MorseProvider>
    </TabNavigationProvider>
  )
}

export function App() {
  const [activeTab, setActiveTab] = useState<Tab>('settings')
  const [settings, setSettings] = useState<Settings>({})
  const [isLoggedIn, setIsLoggedIn] = useState(false)
  const [agentName, setAgentName] = useState(DEFAULT_AGENT_NAME)
  const [user, setUser] = useState<UserPrincipal | null>(null)
  const pendingLoginRef = useRef<{
    settings: Settings
    user: UserPrincipal
  } | null>(null)
  const pendingLogoutRef = useRef(false)

  function onTabChange(tab: Tab) {
    setActiveTab(tab)
    writeStoredTab(tab)
  }

  function commitPendingLogin() {
    const pending = pendingLoginRef.current
    if (!pending) return
    pendingLoginRef.current = null
    setSettings(pending.settings)
    setUser(pending.user)
    setIsLoggedIn(true)
    onTabChange('home')
  }

  function handleLogin(s: Settings, meta: { user: UserPrincipal }) {
    pendingLogoutRef.current = false
    pendingLoginRef.current = { settings: s, user: meta.user }
    if (s.url) {
      void hydrateCustomizationFromServer(s.url).then((name) => {
        if (name) setAgentName(name)
      })
    }
    void (async () => {
      await window.api?.setAuthWindowLayout?.({ loggedIn: true })
      commitPendingLogin()
      toast.add({ title: 'Connexion réussie', type: 'success' })
    })()
  }

  function commitLogout() {
    pendingLogoutRef.current = false
    pendingLoginRef.current = null
    resetCustomization()
    clearIntakeLogoCache()
    clearRepaymentTimelineCache()
    invalidateInspectorTimeline()
    clearOrgUsersCache()
    setAgentName(DEFAULT_AGENT_NAME)
    setUser(null)
    setIsLoggedIn(false)
    onTabChange('settings')
  }

  async function endSession() {
    pendingLogoutRef.current = true
    await window.api?.logout()
    await window.api?.setAuthWindowLayout?.({ loggedIn: false })
    if (pendingLogoutRef.current) commitLogout()
  }

  const onAuthSwap = useEffectEvent(({ loggedIn }: { loggedIn: boolean }) => {
    if (loggedIn) commitPendingLogin()
    else if (pendingLogoutRef.current) commitLogout()
    requestAnimationFrame(() => {
      requestAnimationFrame(() => window.api?.ackAuthWindowLayoutSwap?.())
    })
  })

  useEffect(() => {
    return window.api?.onAuthWindowLayoutSwap?.((payload) => onAuthSwap(payload))
  }, [])

  useEffect(() => {
    let cancelled = false
    void loadDesktopStartup()
      .then((startup) => {
        if (cancelled || startup.status === 'missing-settings') return
        setSettings(startup.settings)
        if (startup.status === 'logged-out') {
          void window.api?.setAuthWindowLayout?.({ loggedIn: false })
          return
        }
        setUser(startup.user)
        setIsLoggedIn(true)
        setActiveTab(startup.tab)
        writeStoredTab(startup.tab)
        if (startup.agentName) setAgentName(startup.agentName)
        void window.api?.setAuthWindowLayout?.({ loggedIn: true })
      })
      .catch((error) => {
        warnRenderer('App.bootstrap', error)
        if (!cancelled) void window.api?.setAuthWindowLayout?.({ loggedIn: false })
      })
    return () => {
      cancelled = true
    }
  }, [])

  const updateState = useAppUpdateState()
  if (updateState.status !== 'idle') {
    return (
      <AppUpdateScreen
        state={updateState}
        onInstall={() => window.api?.installAppUpdate?.() ?? Promise.resolve(false)}
        onRetry={() => void window.api?.checkForAppUpdates?.()}
        onDismiss={() => void window.api?.dismissAppUpdateError?.()}
      />
    )
  }

  const userLogin = (user?.email ?? '').trim().toLowerCase()

  return (
    <UiSettingsProvider>
      <AgentIdentityProvider name={agentName}>
        <TooltipProvider>
          <Toaster timeout={2500} />
          <FindInPageBar />
          <ActivityRailProvider>
            <AppContent
              activeTab={activeTab}
              settings={settings}
              isLoggedIn={isLoggedIn}
              user={user}
              userLogin={userLogin}
              agentName={agentName}
              onNavigate={onTabChange}
              onLogin={handleLogin}
              onLogout={endSession}
              setSettings={setSettings}
              setUser={setUser}
            />
          </ActivityRailProvider>
        </TooltipProvider>
      </AgentIdentityProvider>
    </UiSettingsProvider>
  )
}
