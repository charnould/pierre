import { lazy, Suspense, useCallback, useRef, useState } from 'react'

import type { NotificationsApi } from '@/features/activity/hooks/use-notifications'
import type { ActivityFeedApi } from '@/features/activity/hooks/useActivityFeed'
import type { ReaderTarget } from '@/features/activity/lib/reader-target'
import type { PendingChatPrompt } from '@/features/chat/DesktopChatBody'
import { PLACEHOLDER_TABS, PlaceholderFeatureView } from '@/features/placeholder'
import type { ActionActivity } from '@/shared/lib/activities/action-activity'
import type { Tab } from '@/shared/lib/tabs'
import { useVisitedTabs } from '@/shared/lib/use-visited-tabs'
import type { Settings } from '@/shared/types'
import type { UserPrincipal } from '@/shared/types/users'

const HomeView = lazy(() => import('@/features/home').then((m) => ({ default: m.HomeView })))
const SettingsView = lazy(() =>
  import('@/features/settings').then((m) => ({ default: m.SettingsView }))
)

const ActivityReaderOverlay = lazy(() =>
  import('@/features/activity/components/ActivityReaderOverlay').then((module) => ({
    default: module.ActivityReaderOverlay
  }))
)
const ChatView = lazy(() =>
  import('@/features/chat/ChatView').then((m) => ({ default: m.ChatView }))
)
const TicketsView = lazy(() =>
  import('@/features/tickets').then((m) => ({ default: m.TicketsView }))
)
const RepaymentView = lazy(() =>
  import('@/features/repayment').then((m) => ({ default: m.RepaymentView }))
)
const AutomationsView = lazy(() =>
  import('@/features/automations').then((m) => ({ default: m.AutomationsView }))
)
const IntakesView = lazy(() =>
  import('@/features/intakes').then((m) => ({ default: m.IntakesView }))
)
const BulkOperationsView = lazy(() =>
  import('@/features/bulk/BulkOperationsView').then((m) => ({ default: m.BulkOperationsView }))
)
const AboutView = lazy(() => import('@/features/about').then((m) => ({ default: m.AboutView })))
const AdministrationView = lazy(() =>
  import('@/features/administration').then((m) => ({ default: m.AdministrationView }))
)

function LazyTabFallback() {
  return <div className="bg-background absolute inset-0" />
}

interface Props {
  activeTab: Tab
  isLoggedIn: boolean
  settings: Settings
  agentName: string
  userLogin: string
  feed: ActivityFeedApi
  notifications: NotificationsApi
  repaymentDeps: { notifications: NotificationsApi; userLogin: string }
  readerTarget: ReaderTarget | null
  user: UserPrincipal | null
  mine: ActionActivity[]
  delegated: ActionActivity[]
  refreshOpenActions: () => Promise<void>
  onTabChange: (tab: Tab) => void
  onLogin: (s: Settings, meta: { user: UserPrincipal }) => void
  onCurrentUserPasswordChange: () => Promise<void>
  onUserChange: (user: UserPrincipal) => void
  onSettingsChange: (settings: Settings) => void
  onLogout: () => void
}

export function TabWorkspace({
  activeTab,
  isLoggedIn,
  settings,
  agentName,
  userLogin,
  feed,
  notifications,
  repaymentDeps,
  readerTarget,
  user,
  mine,
  delegated,
  refreshOpenActions,
  onTabChange,
  onLogin,
  onCurrentUserPasswordChange,
  onUserChange,
  onSettingsChange,
  onLogout
}: Props) {
  const visited = useVisitedTabs(activeTab, isLoggedIn && user !== null)
  const promptIdRef = useRef(0)
  const [chatConfigId, setChatConfigId] = useState<string | null>(null)
  const [pendingChatPrompt, setPendingChatPrompt] = useState<PendingChatPrompt | null>(null)

  const handleSubmitHomePrompt = useCallback(
    (text: string) => {
      promptIdRef.current += 1
      setPendingChatPrompt({ id: promptIdRef.current, text, configId: chatConfigId })
      onTabChange('chat')
    },
    [chatConfigId, onTabChange]
  )

  const handleConsumePrompt = useCallback((id: number) => {
    setPendingChatPrompt((current) => (current?.id === id ? null : current))
  }, [])

  return (
    <>
      <Suspense fallback={<LazyTabFallback />}>
        {visited.has('home') && user ? (
          <HomeView
            hidden={activeTab !== 'home'}
            onNavigate={onTabChange}
            onSubmitPrompt={handleSubmitHomePrompt}
            url={settings.url}
            configId={chatConfigId}
            onConfigId={setChatConfigId}
            agentName={agentName}
            user={user}
            feed={feed}
            mine={mine}
            delegated={delegated}
            refresh={refreshOpenActions}
          />
        ) : null}

        {!isLoggedIn || activeTab === 'settings' ? (
          <SettingsView
            hidden={activeTab !== 'settings'}
            settings={settings}
            isLoggedIn={isLoggedIn}
            user={user}
            agentName={agentName}
            onHome={() => onTabChange('home')}
            onLogin={onLogin}
            onUserChange={onUserChange}
            onSettingsChange={onSettingsChange}
            onLogout={onLogout}
          />
        ) : null}

        {visited.has('chat') ? (
          <ChatView
            hidden={activeTab !== 'chat'}
            agentName={agentName}
            url={settings.url}
            chatbotIds={user?.chatbotIds}
            configId={chatConfigId}
            onConfigId={setChatConfigId}
            pendingPrompt={pendingChatPrompt}
            onConsumePrompt={handleConsumePrompt}
          />
        ) : null}

        {visited.has('tickets') ? (
          <TicketsView
            hidden={activeTab !== 'tickets'}
            settings={settings}
            onNavigate={onTabChange}
            agentName={agentName}
            userLogin={userLogin}
            notifications={notifications}
          />
        ) : null}

        {visited.has('repayment') ? (
          <RepaymentView
            hidden={activeTab !== 'repayment'}
            url={settings.url}
            repaymentDeps={repaymentDeps}
          />
        ) : null}

        {visited.has('about') ? (
          <AboutView
            hidden={activeTab !== 'about'}
            settings={settings}
            onNavigate={onTabChange}
            agentName={agentName}
          />
        ) : null}

        {visited.has('automations') ? (
          <AutomationsView
            hidden={activeTab !== 'automations'}
            agentName={agentName}
            userLogin={userLogin}
            isAdministrator={user?.isAdministrator ?? false}
            settings={settings}
            notifications={notifications}
          />
        ) : null}

        {visited.has('intake') ? (
          <IntakesView
            hidden={activeTab !== 'intake'}
            agentName={agentName}
            userLogin={userLogin}
            isAdministrator={user?.isAdministrator ?? false}
            settings={settings}
          />
        ) : null}

        {visited.has('bulk') ? (
          <BulkOperationsView
            hidden={activeTab !== 'bulk'}
            settings={settings}
            userLogin={userLogin}
            notifications={notifications}
          />
        ) : null}

        {visited.has('administration') && user?.isAdministrator ? (
          <AdministrationView
            hidden={activeTab !== 'administration'}
            url={settings.url ?? ''}
            user={user}
            onHome={() => onTabChange('home')}
            onCurrentUserPasswordChange={onCurrentUserPasswordChange}
            onUserChange={onUserChange}
          />
        ) : null}
      </Suspense>

      {PLACEHOLDER_TABS.map((tab) =>
        visited.has(tab) ? (
          <PlaceholderFeatureView key={tab} hidden={activeTab !== tab} tab={tab} />
        ) : null
      )}

      {readerTarget ? (
        <Suspense fallback={null}>
          <ActivityReaderOverlay target={readerTarget} url={settings.url} />
        </Suspense>
      ) : null}
    </>
  )
}
