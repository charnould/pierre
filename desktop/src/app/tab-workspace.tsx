import type { UserPrincipal } from '@pierre/shared/users'
import { lazy, Suspense } from 'react'

import type { ActivityFeedApi } from '@/features/activity/hooks/use-activity-feed'
import type { NotificationsApi } from '@/features/activity/hooks/use-notifications'
import type { ReaderTarget } from '@/features/activity/lib/reader-target'
import { useVisitedTabs } from '@/shared/hooks/use-visited-tabs'
import { registerTabPreloader, type Tab } from '@/shared/lib/tab-registry'
import type { Settings } from '@/shared/types/settings'

import { AppErrorBoundary } from './app-error-boundary'

const TAB_LOADERS = {
  home: () => import('@/features/home/home-view').then((m) => ({ default: m.HomeView })),
  settings: () =>
    import('@/features/settings/settings-view').then((m) => ({
      default: m.SettingsView
    })),
  tickets: () =>
    import('@/features/tickets/tickets-view').then((m) => ({
      default: m.TicketsView
    })),
  repayment: () =>
    import('@/features/repayment/repayment-view').then((m) => ({
      default: m.RepaymentView
    })),
  insurance: () =>
    import('@/features/insurance/insurance-view').then((m) => ({
      default: m.InsuranceView
    })),
  relocation: () =>
    import('@/features/relocation/relocation-view').then((m) => ({
      default: m.RelocationView
    })),
  automations: () =>
    import('@/features/automations/automations-view').then((m) => ({
      default: m.AutomationsView
    })),
  intake: () =>
    import('@/features/intakes/intakes-view').then((m) => ({
      default: m.IntakesView
    })),
  bulk: () =>
    import('@/features/bulk/bulk-operations-view').then((m) => ({
      default: m.BulkOperationsView
    })),
  about: () =>
    import('@/features/about/about-view').then((m) => ({
      default: m.AboutView
    })),
  administration: () =>
    import('@/features/administration/administration-view').then((m) => ({
      default: m.AdministrationView
    }))
} as const

registerTabPreloader((tab) => {
  if (tab in TAB_LOADERS) void TAB_LOADERS[tab as keyof typeof TAB_LOADERS]()
})

const HomeView = lazy(TAB_LOADERS.home)
const SettingsView = lazy(TAB_LOADERS.settings)
const TicketsView = lazy(TAB_LOADERS.tickets)
const RepaymentView = lazy(TAB_LOADERS.repayment)
const InsuranceView = lazy(TAB_LOADERS.insurance)
const RelocationView = lazy(TAB_LOADERS.relocation)
const AutomationsView = lazy(TAB_LOADERS.automations)
const IntakesView = lazy(TAB_LOADERS.intake)
const BulkOperationsView = lazy(TAB_LOADERS.bulk)
const AboutView = lazy(TAB_LOADERS.about)
const AdministrationView = lazy(TAB_LOADERS.administration)
const ActivityReaderOverlay = lazy(() =>
  import('@/features/activity/components/activity-reader-overlay').then((m) => ({
    default: m.ActivityReaderOverlay
  }))
)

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
      <AppErrorBoundary resetKey={activeTab}>
        <Suspense fallback={<div className="bg-background absolute inset-0" />}>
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
              userModuleIds={user?.moduleIds ?? []}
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
      </AppErrorBoundary>

      {readerTarget ? (
        <AppErrorBoundary resetKey={readerTarget.kind}>
          <Suspense fallback={null}>
            <ActivityReaderOverlay target={readerTarget} url={settings.url} />
          </Suspense>
        </AppErrorBoundary>
      ) : null}
    </>
  )
}
