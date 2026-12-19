import {
  lazy,
  startTransition,
  Suspense,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState
} from 'react'

import { AgentIdentityProvider, DEFAULT_AGENT_NAME } from '@/contexts/agent-identity-context'
import {
  NavigationHistoryProvider,
  useNavigationHistory
} from '@/contexts/navigation-history-context'
import { ThemeProvider } from '@/contexts/theme-provider'
import { UiSettingsProvider } from '@/contexts/ui-settings-context'
import { ActivityNotificationsTrigger } from '@/features/activity/components/activity-notifications-trigger'
import { useActivityFeed } from '@/features/activity/hooks/use-activity-feed'
import {
  ActivityRailProvider,
  useActivityRailActions,
  useActivityRailContextTarget,
  useActivityRailPanel
} from '@/features/activity/lib/activity-rail-context'
import { ChatWindowTrigger } from '@/features/chat/components/chat-window-trigger'
import type { PendingChatPrompt } from '@/features/chat/desktop-chat-body'
import { VoiceDictationProvider } from '@/features/dictation/voice-dictation-context'
import { clearIntakeLogoCache } from '@/features/intakes/hooks/use-intake-logo'
import { clearRepaymentTimelineCache } from '@/features/repayment/lib/repayment-timeline-cache'
import { FindInPageBar } from '@/shared/components/find-in-page/find-in-page-bar'
import { TitleBar } from '@/shared/components/layout/title-bar'
import { toast, Toaster } from '@/shared/components/ui/toast'
import { TooltipProvider } from '@/shared/components/ui/tooltip'
import { useAppEscapeHome } from '@/shared/hooks/use-app-escape-home'
import { invalidateInspectorTimeline } from '@/shared/hooks/use-inspector-timeline'
import { authenticatedScopeKey } from '@/shared/lib/authenticated-scope'
import {
  hydrateCustomizationFromServer,
  resetCustomization
} from '@/shared/lib/instance-customization'
import { setSetupAdministrator, useSetupRequest } from '@/shared/lib/open-setup'
import { clearOrgUsersCache, fetchOrgUsers } from '@/shared/lib/org-users-cache'
import { releaseHiddenPanelFocus } from '@/shared/lib/release-hidden-panel-focus'
import { warnRenderer } from '@/shared/lib/renderer-log'
import { writeStoredTab } from '@/shared/lib/session-tab'
import { canAccessTab, type Tab } from '@/shared/lib/tab-registry'
import type { Settings } from '@/shared/types/settings'
import type { UserPrincipal } from '@/shared/types/users'

import { AppUpdateScreen, useAppUpdateState } from './app-update-screen'
import { loadDesktopStartup } from './startup'
import { TabWorkspace } from './tab-workspace'

const ActivityPanel = lazy(() =>
  import('@/features/activity/activity-panel').then((module) => ({
    default: module.ActivityPanel
  }))
)
const ChatWindow = lazy(() =>
  import('@/features/chat/chat-window').then((module) => ({ default: module.ChatWindow }))
)

type AppContentProps = {
  activeTab: Tab
  settings: Settings
  isLoggedIn: boolean
  user: UserPrincipal | null
  userLogin: string
  agentName: string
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
  onLogin,
  onLogout,
  setSettings,
  setUser
}: AppContentProps) {
  const { navigate } = useNavigationHistory()
  const promptIdRef = useRef(0)
  const [chatOpen, setChatOpen] = useState(false)
  const [chatConfigId, setChatConfigId] = useState<string | null>(null)
  const [pendingChatPrompt, setPendingChatPrompt] = useState<PendingChatPrompt | null>(null)

  const handleTabChange = useCallback(
    (tab: Tab) => {
      if (!canAccessTab(tab, user)) return
      startTransition(() => {
        navigate({ tab })
      })
    },
    [navigate, user]
  )

  const setupRequest = useSetupRequest()

  useEffect(() => {
    setSetupAdministrator(user?.isAdministrator === true)
  }, [user])

  useEffect(() => {
    if (setupRequest) handleTabChange('administration')
  }, [handleTabChange, setupRequest])

  const handleSettingsChange = useCallback(
    (next: Settings) => {
      setSettings(next)
    },
    [setSettings]
  )

  useEffect(() => {
    if (!isLoggedIn || !settings.url) return
    void fetchOrgUsers(settings.url)
  }, [isLoggedIn, settings.url])

  const feed = useActivityFeed({
    settings,
    onSettingsChange: handleSettingsChange,
    userLogin,
    isLoggedIn
  })
  const notifications = feed.notifications
  const repaymentDeps = useMemo(() => ({ notifications, userLogin }), [notifications, userLogin])
  const { setOpen } = useActivityRailActions()
  const { open: activityOpen, readerTarget } = useActivityRailPanel()
  const { contextTarget } = useActivityRailContextTarget()
  const [hasOpenedChat, setHasOpenedChat] = useState(false)
  const [hasOpenedActivity, setHasOpenedActivity] = useState(false)
  if (chatOpen && !hasOpenedChat) setHasOpenedChat(true)
  if ((activityOpen || contextTarget != null) && !hasOpenedActivity) setHasOpenedActivity(true)

  useEffect(() => {
    void window.api?.setMascotUnreadCount?.(feed.unreadCount, { orbit: activeTab !== 'home' })
  }, [activeTab, feed.unreadCount])

  useEffect(() => {
    void window.api?.syncMascotVisibility?.(isLoggedIn)
  }, [isLoggedIn])

  useEffect(() => {
    return window.api?.onOpenNotificationsFromMascot?.(() => {
      setOpen(true)
    })
  }, [setOpen])

  useEffect(() => {
    releaseHiddenPanelFocus()
  }, [activeTab])

  useEffect(() => {
    if (!isLoggedIn || !user || canAccessTab(activeTab, user)) return
    navigate({ tab: 'home' }, { replace: true })
  }, [activeTab, isLoggedIn, navigate, user])

  const goHome = useCallback(() => {
    handleTabChange('home')
  }, [handleTabChange])

  const toggleChat = useCallback(() => setChatOpen((current) => !current), [])
  const closeChat = useCallback(() => setChatOpen(false), [])
  const handleSubmitHomePrompt = useCallback(
    (text: string) => {
      promptIdRef.current += 1
      setPendingChatPrompt({ id: promptIdRef.current, text, configId: chatConfigId })
      setHasOpenedChat(true)
      setChatOpen(true)
    },
    [chatConfigId]
  )
  const handleConsumePrompt = useCallback((id: number) => {
    setPendingChatPrompt((current) => (current?.id === id ? null : current))
  }, [])
  const handleLogout = useCallback(() => {
    void onLogout()
  }, [onLogout])

  useAppEscapeHome({ activeTab, isLoggedIn, onGoHome: goHome })

  return (
    <VoiceDictationProvider settings={settings}>
      <div className="flex h-full flex-col overflow-hidden">
        <TitleBar
          activeTab={activeTab}
          user={user}
          onTabChange={handleTabChange}
          notifications={<ActivityNotificationsTrigger unreadCount={feed.unreadCount} />}
          chat={<ChatWindowTrigger open={chatOpen} onToggle={toggleChat} />}
        />
        {user && hasOpenedChat ? (
          <Suspense fallback={null}>
            <ChatWindow
              open={chatOpen}
              agentName={agentName}
              url={settings.url}
              chatbotIds={user.chatbotIds}
              configId={chatConfigId}
              onConfigId={setChatConfigId}
              pendingPrompt={pendingChatPrompt}
              onConsumePrompt={handleConsumePrompt}
              onClose={closeChat}
            />
          </Suspense>
        ) : null}
        {user && hasOpenedActivity ? (
          <Suspense fallback={null}>
            <ActivityPanel feed={feed} url={settings.url} userLogin={userLogin} />
          </Suspense>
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
            repaymentDeps={repaymentDeps}
            readerTarget={readerTarget}
            chatOpen={chatOpen}
            chatConfigId={chatConfigId}
            onChatConfigId={setChatConfigId}
            onSubmitHomePrompt={handleSubmitHomePrompt}
            onTabChange={handleTabChange}
            onLogin={onLogin}
            onCurrentUserPasswordChange={onLogout}
            onUserChange={setUser}
            onSettingsChange={setSettings}
            onLogout={handleLogout}
            user={user}
          />
        </main>
      </div>
    </VoiceDictationProvider>
  )
}

export function App() {
  const [activeTab, setActiveTab] = useState<Tab>('settings')
  const [settings, setSettings] = useState<Settings>({})
  const [isLoggedIn, setIsLoggedIn] = useState(false)
  const [agentName, setAgentName] = useState(DEFAULT_AGENT_NAME)
  const [user, setUser] = useState<UserPrincipal | null>(null)

  const pendingLoginRef = useRef<{ settings: Settings; user: UserPrincipal } | null>(null)
  const pendingLogoutRef = useRef(false)

  const onTabChange = useCallback((tab: Tab) => {
    setActiveTab(tab)
    writeStoredTab(tab)
  }, [])

  const commitPendingLogin = useCallback(() => {
    const pending = pendingLoginRef.current
    if (!pending) return
    pendingLoginRef.current = null
    setSettings(pending.settings)
    setUser(pending.user)
    setIsLoggedIn(true)
    onTabChange('home')
  }, [onTabChange])

  const handleLogin = useCallback(
    (s: Settings, meta: { user: UserPrincipal }) => {
      pendingLogoutRef.current = false
      pendingLoginRef.current = { settings: s, user: meta.user }
      if (s.url) {
        void hydrateCustomizationFromServer(s.url).then((name) => {
          if (name) setAgentName(name)
        })
      }
      // Main freezes the renderer, swaps UI via onAuthWindowLayoutSwap, then animates.
      void (async () => {
        await window.api?.setAuthWindowLayout?.({ loggedIn: true })
        commitPendingLogin()
        toast.add({ title: 'Connexion réussie', type: 'success' })
      })()
    },
    [commitPendingLogin]
  )

  const commitLogout = useCallback(() => {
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
  }, [onTabChange])

  const endSession = useCallback(async () => {
    pendingLogoutRef.current = true
    await window.api?.logout()
    await window.api?.setAuthWindowLayout?.({ loggedIn: false })
    if (pendingLogoutRef.current) commitLogout()
  }, [commitLogout])

  useEffect(() => {
    return window.api?.onAuthWindowLayoutSwap?.(({ loggedIn }) => {
      if (loggedIn) {
        commitPendingLogin()
      } else if (pendingLogoutRef.current) {
        commitLogout()
      }
      // Let React commit the swap while #root is still display:none, then ack.
      requestAnimationFrame(() => {
        requestAnimationFrame(() => {
          window.api?.ackAuthWindowLayoutSwap?.()
        })
      })
    })
  }, [commitLogout, commitPendingLogin])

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
      <ThemeProvider>
        <AppUpdateScreen
          state={updateState}
          onInstall={() => window.api?.installAppUpdate?.() ?? Promise.resolve(false)}
          onRetry={() => void window.api?.checkForAppUpdates?.()}
          onDismiss={() => void window.api?.dismissAppUpdateError?.()}
        />
      </ThemeProvider>
    )
  }

  const userLogin = (user?.email ?? '').trim().toLowerCase()
  const sessionScope =
    isLoggedIn && user
      ? (authenticatedScopeKey(settings.url, userLogin) ?? `user:${userLogin}`)
      : 'guest'

  return (
    <ThemeProvider>
      <UiSettingsProvider>
        <AgentIdentityProvider name={agentName}>
          <TooltipProvider>
            <Toaster timeout={2500} />
            <NavigationHistoryProvider
              key={sessionScope}
              activeTab={activeTab}
              onTabChange={onTabChange}
            >
              <FindInPageBar />
              <ActivityRailProvider>
                <NavigationBootstrap activeTab={activeTab} />
                <AppContent
                  activeTab={activeTab}
                  settings={settings}
                  isLoggedIn={isLoggedIn}
                  user={user}
                  userLogin={userLogin}
                  agentName={agentName}
                  onLogin={handleLogin}
                  onLogout={endSession}
                  setSettings={setSettings}
                  setUser={setUser}
                />
              </ActivityRailProvider>
            </NavigationHistoryProvider>
          </TooltipProvider>
        </AgentIdentityProvider>
      </UiSettingsProvider>
    </ThemeProvider>
  )
}

function NavigationBootstrap({ activeTab }: { activeTab: Tab }) {
  const { navigate } = useNavigationHistory()
  const bootstrappedRef = useRef(false)

  useEffect(() => {
    if (bootstrappedRef.current) return
    bootstrappedRef.current = true
    navigate({ tab: activeTab }, { replace: true })
  }, [activeTab, navigate])

  return null
}
