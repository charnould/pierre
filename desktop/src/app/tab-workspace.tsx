import { lazy, Suspense } from 'react'

import type { ActivityFeedApi } from '@/features/activity/hooks/use-activity-feed'
import type { NotificationsApi } from '@/features/activity/hooks/use-notifications'
import type { ReaderTarget } from '@/features/activity/lib/reader-target'
import {
  PLACEHOLDER_TABS,
  PlaceholderFeatureView
} from '@/features/placeholder/placeholder-feature-view'
import { useVisitedTabs } from '@/shared/hooks/use-visited-tabs'
import type { Tab } from '@/shared/lib/tab-registry'
import type { Settings } from '@/shared/types/settings'
import type { UserPrincipal } from '@/shared/types/users'

const HomeView = lazy(() =>
  import('@/features/home/home-view').then((m) => ({ default: m.HomeView }))
)
const SettingsView = lazy(() =>
  import('@/features/settings/settings-view').then((m) => ({ default: m.SettingsView }))
)

const ActivityReaderOverlay = lazy(() =>
  import('@/features/activity/components/activity-reader-overlay').then((module) => ({
    default: module.ActivityReaderOverlay
  }))
)
const TicketsView = lazy(() =>
  import('@/features/tickets/tickets-view').then((m) => ({ default: m.TicketsView }))
)
const RepaymentView = lazy(() =>
  import('@/features/repayment/repayment-view').then((m) => ({ default: m.RepaymentView }))
)
const InsuranceView = lazy(() =>
  import('@/features/insurance/insurance-view').then((m) => ({ default: m.InsuranceView }))
)
const RelocationView = lazy(() =>
  import('@/features/relocation/relocation-view').then((m) => ({ default: m.RelocationView }))
)
const AutomationsView = lazy(() =>
  import('@/features/automations/automations-view').then((m) => ({ default: m.AutomationsView }))
)
const IntakesView = lazy(() =>
  import('@/features/intakes/intakes-view').then((m) => ({ default: m.IntakesView }))
)
const BulkOperationsView = lazy(() =>
  import('@/features/bulk/bulk-operations-view').then((m) => ({ default: m.BulkOperationsView }))
)
const AboutView = lazy(() =>
  import('@/features/about/about-view').then((m) => ({ default: m.AboutView }))
)
const AdministrationView = lazy(() =>
  import('@/features/administration/administration-view').then((m) => ({
    default: m.AdministrationView
  }))
)

function LazyTabFallback() {
  return <div className="bg-background absolute inset-0" />
}

type TabWorkspaceProps = {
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
  chatOpen: boolean
  chatConfigId: string | null
  onChatConfigId: (configId: string) => void
  onSubmitHomePrompt: (text: string) => void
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
  chatOpen,
  chatConfigId,
  onChatConfigId,
  onSubmitHomePrompt,
  onTabChange,
  onLogin,
  onCurrentUserPasswordChange,
  onUserChange,
  onSettingsChange,
  onLogout
}: TabWorkspaceProps) {
  const visited = useVisitedTabs(activeTab, isLoggedIn && user !== null)

  return (
    <>
      <Suspense fallback={<LazyTabFallback />}>
        {visited.has('home') && user ? (
          <HomeView
            hidden={activeTab !== 'home'}
            onNavigate={onTabChange}
            onSubmitPrompt={onSubmitHomePrompt}
            url={settings.url}
            chatOpen={chatOpen}
            configId={chatConfigId}
            onConfigId={onChatConfigId}
            agentName={agentName}
            user={user}
            feed={feed}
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

        {visited.has('insurance') ? (
          <InsuranceView
            hidden={activeTab !== 'insurance'}
            url={settings.url}
            userLogin={userLogin}
            notifications={notifications}
          />
        ) : null}

        {visited.has('relocation') ? (
          <RelocationView
            hidden={activeTab !== 'relocation'}
            url={settings.url}
            userLogin={userLogin}
            notifications={notifications}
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
