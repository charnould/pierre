import { DEFAULT_AUTOMATION_SCHEDULE } from '@pierre/shared/schedule'
import { Lock } from 'lucide-react'
import { useRef, useState } from 'react'

import { useRegisterNavigationHandlers } from '@/contexts/navigation-history-context'
import { useUiSettings } from '@/contexts/ui-settings-context'
import type { NotificationsApi } from '@/features/activity/hooks/use-notifications'
import { AutomationForm } from '@/features/automations/components/automation-form'
import { AutomationFormDialog } from '@/features/automations/components/automation-form-dialog'
import { AutomationsList } from '@/features/automations/components/automations-list'
import { useAutomationsListFilters } from '@/features/automations/hooks/use-automations-list-filters'
import { type Automation, recordToAutomation } from '@/features/automations/lib/automation-types'
import { openAutomationRun } from '@/features/automations/lib/open-automation-run'
import { serverApi } from '@/shared/api'
import {
  Empty,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle
} from '@/shared/components/ui/empty'
import { toast } from '@/shared/components/ui/toast'
import { usePolledDirectory } from '@/shared/hooks/use-polled-directory'
import { authenticatedScopeKey } from '@/shared/lib/authenticated-scope'
import { ipcErrorMessage, isIpcData } from '@/shared/lib/ipc-error'
import { cn } from '@/shared/lib/utils'
import type { CreateAutomationBody, PatchAutomationBody } from '@/shared/types/automations'
import type { Settings } from '@/shared/types/settings'

type AutomationsViewProps = {
  hidden: boolean
  agentName: string
  userLogin: string
  isAdministrator?: boolean
  settings: Settings
  notifications?: NotificationsApi
}

function automationsSheetTitle(isCreatingNew: boolean): string {
  return isCreatingNew ? 'Créer une automatisation' : "Modifier l'automatisation"
}

export function AutomationsView({
  hidden,
  agentName,
  userLogin,
  isAdministrator = false,
  settings,
  notifications: _notifications
}: AutomationsViewProps) {
  const { settings: settingsUi, loading } = useUiSettings()
  const panelReady = !loading && !hidden

  const [selectedAutomationId, setSelectedAutomationId] = useState<string | null>(null)
  const [isCreatingNew, setIsCreatingNew] = useState(false)
  const stoppedRunIdsRef = useRef(new Set<string>())

  const sheetOpen = isCreatingNew || selectedAutomationId !== null
  const {
    items: automations,
    loading: loadingList,
    refresh,
    setItems: setAutomations
  } = usePolledDirectory<Automation>({
    scopeKey: authenticatedScopeKey(
      settings.url,
      userLogin,
      isAdministrator ? 'administrator' : 'member'
    ),
    enabled: !hidden && !sheetOpen,
    intervalMs: (rows) => (rows.some((row) => row.status === 'running') ? 3_000 : 15_000),
    fetcher: async () => {
      if (!settings.url || !serverApi.getAutomations || !userLogin) return null
      const res = await serverApi.getAutomations({ url: settings.url })
      return res ? res.data.map((row) => recordToAutomation(row, userLogin, isAdministrator)) : null
    }
  })
  const selectedAutomation = automations.find((a) => a.id === selectedAutomationId) ?? null
  const { query, setQuery, sortKey, setSortKey, normalizedQuery, sortedAutomations } =
    useAutomationsListFilters(automations)

  useRegisterNavigationHandlers('automations', {
    getSnapshot: () =>
      selectedAutomationId
        ? {
            activityTarget: {
              view: 'automations',
              automationId: selectedAutomationId
            }
          }
        : {},
    applySnapshot: (snapshot) => {
      const target = snapshot.activityTarget
      if (target?.view !== 'automations') return
      setSelectedAutomationId(target.automationId)
      setIsCreatingNew(false)
    }
  })

  if (
    selectedAutomationId !== null &&
    automations.length > 0 &&
    !automations.some((automation) => automation.id === selectedAutomationId)
  ) {
    setSelectedAutomationId(null)
  }

  function closeSheet() {
    setSelectedAutomationId(null)
    setIsCreatingNew(false)
  }

  function handleSelectAutomation(automation: Automation) {
    setSelectedAutomationId(automation.id)
    setIsCreatingNew(false)
  }

  function handleNewAutomation() {
    setSelectedAutomationId(null)
    setIsCreatingNew(true)
  }

  async function handleSave(data: Partial<Automation>) {
    if (!settings.url || !window.api) return

    if (selectedAutomationId && !isCreatingNew) {
      const patch: PatchAutomationBody = {
        name: data.name,
        description: data.description,
        mentions: data.mentions,
        schedule: data.schedule
      }
      if ('prompt' in data) patch.prompt = data.prompt
      if ('maxReports' in data) patch.maxReports = data.maxReports
      const res = await serverApi.patchAutomation({
        url: settings.url,
        id: selectedAutomationId,
        patch
      })
      const refused = ipcErrorMessage(res, 'Enregistrement impossible')
      if (refused) {
        toast.add({ title: refused, type: 'error' })
        return
      }
      await refresh()
      closeSheet()
      toast.add({ title: 'Automatisation mise à jour', type: 'success' })
      return
    }

    const body: CreateAutomationBody = {
      type: 'report',
      name: data.name ?? 'Nouvelle automatisation',
      description: data.description ?? '',
      mentions: data.mentions ?? [],
      schedule: data.schedule ?? DEFAULT_AUTOMATION_SCHEDULE,
      prompt: data.prompt ?? '',
      maxReports: data.maxReports ?? 6
    }

    const res = await serverApi.createAutomation({ url: settings.url, ...body })
    const refused = ipcErrorMessage(res, 'Création impossible')
    if (refused) {
      toast.add({ title: refused, type: 'error' })
      return
    }
    await refresh()
    closeSheet()
    toast.add({ title: 'Automatisation créée', type: 'success' })
  }

  async function handleTogglePause(automationId: string) {
    if (!settings.url || !serverApi.patchAutomation) return
    const current = automations.find((a) => a.id === automationId)
    if (!current) return
    const res = await serverApi.patchAutomation({
      url: settings.url,
      id: automationId,
      patch: { status: current.status === 'paused' ? 'scheduled' : 'paused' }
    })
    const refused = ipcErrorMessage(res, 'Mise en pause impossible')
    if (refused) {
      toast.add({ title: refused, type: 'error' })
      return
    }
    await refresh()
    closeSheet()
  }

  async function handleDelete() {
    if (!selectedAutomationId || !settings.url || !serverApi.deleteAutomation) return
    stoppedRunIdsRef.current.add(selectedAutomationId)
    const res = await serverApi.deleteAutomation({
      url: settings.url,
      id: selectedAutomationId
    })
    const refused = ipcErrorMessage(res, 'Suppression impossible')
    if (refused) {
      stoppedRunIdsRef.current.delete(selectedAutomationId)
      toast.add({ title: refused, type: 'error' })
      return
    }
    await refresh()
    closeSheet()
    toast.add({ title: 'Automatisation supprimée', type: 'success' })
  }

  async function handleTogglePin(automation: Automation) {
    if (!settings.url || !window.api) return
    const res = automation.pinned
      ? await serverApi.unpinAutomation({ url: settings.url, id: automation.id })
      : await serverApi.pinAutomation({ url: settings.url, id: automation.id })
    const refused = ipcErrorMessage(res, 'Épinglage impossible')
    if (refused) {
      toast.add({ title: refused, type: 'error' })
      return
    }
    await refresh()
  }

  async function handleStopRun(automationId: string) {
    if (!settings.url || !serverApi.stopAutomationRun) return
    stoppedRunIdsRef.current.add(automationId)
    const res = await serverApi.stopAutomationRun({
      url: settings.url,
      id: automationId
    })
    const refused = ipcErrorMessage(res, 'Interruption impossible')
    if (refused) {
      stoppedRunIdsRef.current.delete(automationId)
      toast.add({ title: refused, type: 'error' })
      return
    }
    await refresh()
    toast.add({ title: 'Génération interrompue', type: 'success' })
  }

  async function handleLaunch() {
    const launchedId = selectedAutomationId
    if (!launchedId || !settings.url || !serverApi.runAutomation) return
    stoppedRunIdsRef.current.delete(launchedId)
    setAutomations((prev) =>
      prev.map((a) => (a.id === launchedId ? { ...a, status: 'running' } : a))
    )
    const res = await serverApi.runAutomation({
      url: settings.url,
      id: launchedId
    })
    const wasStopped = stoppedRunIdsRef.current.delete(launchedId)
    await refresh()
    if (wasStopped) return
    if (!isIpcData(res)) {
      toast.add({
        title: ipcErrorMessage(res, 'Exécution impossible') ?? 'Exécution impossible',
        type: 'error'
      })
      return
    }
    setSelectedAutomationId((current) => (current === launchedId ? null : current))
    if (res.data.lastRunStatus === 'error') {
      toast.add({ title: 'Exécution impossible', type: 'error' })
      return
    }
    toast.add({
      title: 'Rapport disponible dans les notifications',
      type: 'success'
    })
  }

  function renderDialogContent() {
    if (isCreatingNew || selectedAutomation?.canManage) {
      return (
        <AutomationForm
          key={selectedAutomation?.id ?? 'new'}
          agentName={agentName}
          url={settings.url}
          userLogin={userLogin}
          uiSettings={settingsUi}
          automation={isCreatingNew ? undefined : (selectedAutomation ?? undefined)}
          onCancel={closeSheet}
          onSave={(data) => void handleSave(data)}
          onLaunch={selectedAutomation?.canManage ? () => void handleLaunch() : undefined}
          onStopRun={
            selectedAutomation?.canManage && selectedAutomationId
              ? () => void handleStopRun(selectedAutomationId)
              : undefined
          }
          onTogglePause={
            selectedAutomation?.canManage && selectedAutomationId
              ? () => void handleTogglePause(selectedAutomationId)
              : undefined
          }
          onDelete={selectedAutomation?.canManage ? () => void handleDelete() : undefined}
        />
      )
    }
    if (selectedAutomation) {
      return (
        <Empty>
          <EmptyHeader>
            <EmptyMedia variant="icon">
              <Lock />
            </EmptyMedia>
            <EmptyTitle>Modification non autorisée</EmptyTitle>
            <EmptyDescription>
              {selectedAutomation.name
                ? `Vous n’êtes pas le propriétaire de « ${selectedAutomation.name} ». Les rapports générés sont disponibles dans les notifications. Rapprochez-vous du propriétaire si des ajustements sont souhaités.`
                : 'Vous n’êtes pas le propriétaire de cette automatisation. Les rapports générés sont disponibles dans les notifications.'}
            </EmptyDescription>
          </EmptyHeader>
        </Empty>
      )
    }
    return null
  }

  return (
    <div
      data-tab-panel
      className={cn(
        'bg-background relative min-h-0 min-w-0 flex-1 flex-col overflow-hidden',
        hidden ? 'hidden' : 'flex'
      )}
    >
      {panelReady ? (
        <div className="flex min-h-0 w-full min-w-0 flex-1 scroll-pb-4 flex-col overflow-x-hidden overflow-y-auto overscroll-contain pb-6">
          <AutomationsList
            automations={sortedAutomations}
            loading={loadingList}
            url={settings.url}
            agentName={agentName}
            query={query}
            normalizedQuery={normalizedQuery}
            onQueryChange={setQuery}
            sortKey={sortKey}
            onSortKeyChange={setSortKey}
            selectedAutomationId={selectedAutomationId}
            onSelectAutomation={handleSelectAutomation}
            onTogglePin={(automation) => void handleTogglePin(automation)}
            onStopRun={(automation) => void handleStopRun(automation.id)}
            onNewAutomation={handleNewAutomation}
            onOpenRun={openAutomationRun}
          />
        </div>
      ) : null}

      <AutomationFormDialog
        open={sheetOpen}
        title={automationsSheetTitle(isCreatingNew)}
        onClose={closeSheet}
      >
        {renderDialogContent()}
      </AutomationFormDialog>
    </div>
  )
}
