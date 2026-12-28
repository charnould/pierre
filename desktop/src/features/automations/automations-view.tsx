import { type Capability, DEFAULT_INTERNAL_CAPABILITIES } from '@pierre/shared/access'
import type { AutomationRecord } from '@pierre/shared/automations'
import type { KnowledgeSource } from '@pierre/shared/knowledge'
import type { BusinessModuleId } from '@pierre/shared/modules'
import { DEFAULT_AUTOMATION_SCHEDULE, type RecurrenceSchedule } from '@pierre/shared/schedule'
import { Lock, Pause, Play, Plus, RotateCcw, Square, Trash2 } from 'lucide-react'
import { type ReactNode, useEffect, useRef, useState } from 'react'

import type { NotificationsApi } from '@/features/activity/hooks/use-notifications'
import { AutomationsList } from '@/features/automations/components/automations-list'
import { PromptMarkdownEditor } from '@/features/automations/components/prompt-markdown-editor'
import { serverApi } from '@/shared/api'
import {
  CapabilitiesEditor,
  clampCapabilitiesForOwner,
  ownerCapabilityBounds
} from '@/shared/components/capabilities-editor'
import { CollaboratorsCombobox } from '@/shared/components/collaborators-combobox'
import { ConfirmDialog } from '@/shared/components/confirm-dialog'
import { ScheduleFields } from '@/shared/components/schedule-fields'
import { Badge } from '@/shared/components/ui/badge'
import { Button } from '@/shared/components/ui/button'
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/shared/components/ui/dialog'
import {
  Empty,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle
} from '@/shared/components/ui/empty'
import {
  Field,
  FieldDescription,
  FieldGroup,
  FieldLabel,
  FieldSet
} from '@/shared/components/ui/field'
import { Input } from '@/shared/components/ui/input'
import { Spinner } from '@/shared/components/ui/spinner'
import { Textarea } from '@/shared/components/ui/textarea'
import { toast } from '@/shared/components/ui/toast'
import { usePolledDirectory } from '@/shared/hooks/use-polled-directory'
import { authenticatedScopeKey } from '@/shared/lib/authenticated-scope'
import { canManageCollaboratorResource } from '@/shared/lib/collaborator-access'
import { ipcErrorMessage, isIpcData } from '@/shared/lib/ipc-error'
import { runIpcMutation } from '@/shared/lib/ipc-mutation'
import { cn } from '@/shared/lib/utils'
import type { Settings } from '@/shared/types/settings'
import type { IpcDataResult } from '@/shared/types/window-api'

type Draft = {
  name: string
  description: string
  schedule: RecurrenceSchedule
  mentions: string[]
  prompt: string
  maxReports: number
  capabilities: Capability[]
}
type EditAction = 'launch' | 'stop' | 'togglePause' | 'delete'

type OwnerRightsState =
  | { status: 'loading' }
  | { status: 'ready'; moduleIds: readonly BusinessModuleId[]; missing: boolean }

function AutomationForm({
  agentName,
  url,
  userLogin,
  userModuleIds,
  isAdministrator,
  automation,
  onCancel,
  onSave,
  onAction
}: {
  agentName: string
  url?: string
  userLogin: string
  userModuleIds: readonly BusinessModuleId[]
  isAdministrator: boolean
  automation?: AutomationRecord
  onCancel: () => void
  onSave: (draft: Draft) => void
  onAction?: (action: EditAction) => void
}) {
  const ownerEmail = (automation?.owner ?? userLogin).trim().toLowerCase()
  const isOwnAutomation = !automation || ownerEmail === userLogin.trim().toLowerCase()

  const [ownerRights, setOwnerRights] = useState<OwnerRightsState>(() =>
    isOwnAutomation
      ? { status: 'ready', moduleIds: userModuleIds, missing: false }
      : { status: 'loading' }
  )
  const [knowledgeSources, setKnowledgeSources] = useState<KnowledgeSource[] | undefined>(undefined)

  useEffect(() => {
    if (!url || !isAdministrator) return
    let cancelled = false
    if (!isOwnAutomation) {
      void (serverApi.getAdminUsers?.({ url }) ?? Promise.resolve(null)).then((res) => {
        if (cancelled) return
        if (res && 'data' in res) {
          const found = res.data.users.find((u) => u.email.trim().toLowerCase() === ownerEmail)
          setOwnerRights(
            found
              ? { status: 'ready', moduleIds: found.moduleIds, missing: false }
              : { status: 'ready', moduleIds: [], missing: true }
          )
        } else {
          setOwnerRights({ status: 'ready', moduleIds: userModuleIds, missing: false })
        }
      })
    }
    void (serverApi.getAdminKnowledge?.({ url }) ?? Promise.resolve(null)).then((res) => {
      if (!cancelled && res && 'data' in res) setKnowledgeSources(res.data.sources)
    })
    return () => {
      cancelled = true
    }
  }, [isAdministrator, isOwnAutomation, ownerEmail, url, userModuleIds])

  const [draft, setDraft] = useState<Draft>(() => ({
    name: automation?.name ?? '',
    description: automation?.description ?? '',
    schedule: automation?.schedule ?? DEFAULT_AUTOMATION_SCHEDULE,
    mentions: automation?.mentions ?? [],
    prompt: automation?.config.prompt ?? '',
    maxReports: automation?.config.maxReports ?? 6,
    capabilities: automation?.config.capabilities
      ? [...automation.config.capabilities]
      : clampCapabilitiesForOwner(
          DEFAULT_INTERNAL_CAPABILITIES,
          ownerCapabilityBounds(userModuleIds)
        )
  }))
  const [confirmDelete, setConfirmDelete] = useState(false)
  function patch(next: Partial<Draft>) {
    return setDraft((prev) => ({ ...prev, ...next }))
  }
  const isPaused = automation?.status === 'paused'
  const isRunning = automation?.status === 'running'
  const resolvedBounds =
    ownerRights.status === 'ready'
      ? ownerCapabilityBounds(ownerRights.moduleIds)
      : ownerCapabilityBounds(userModuleIds)
  const ownerMissing = ownerRights.status === 'ready' && ownerRights.missing
  const recordsDisabledReason = ownerMissing
    ? 'Le propriétaire de cette automatisation n’existe plus.'
    : 'Nécessite au moins un module métier sur le compte du propriétaire.'
  const activitiesWriteDisabledReason = ownerMissing
    ? 'Le propriétaire de cette automatisation n’existe plus.'
    : 'Nécessite au moins un module dossier (Réclamations, Impayés, Relocation, Assurances ou Synthèses) sur le compte du propriétaire.'

  const fields: [string | undefined, string, string, ReactNode][] = [
    [
      'auto-name',
      'Nom',
      'Affiché dans la liste des automatisations et le centre de notifications. N’influence pas le contenu produit.',
      <Input
        id="auto-name"
        placeholder="Ex. : Points d’attention — prise d’astreinte"
        value={draft.name}
        onChange={(e) => patch({ name: e.target.value })}
      />
    ],
    [
      'auto-description',
      'Description',
      'Court résumé visible uniquement dans la liste des automatisations. N’influence pas le contenu produit.',
      <Textarea
        id="auto-description"
        placeholder="Ex. : Synthèse hebdomadaire pour l’équipe de permanence"
        className="resize-y"
        value={draft.description}
        onChange={(e) => patch({ description: e.target.value })}
      />
    ],
    [
      'auto-max-reports',
      'Rapports conservés',
      'Nombre maximum de rapports gardés dans l’historique. Les plus anciens sont supprimés à la prochaine génération.',
      <Input
        id="auto-max-reports"
        type="number"
        min={1}
        value={draft.maxReports}
        onChange={(e) => patch({ maxReports: Math.max(1, Number(e.target.value) || 1) })}
      />
    ],
    [
      undefined,
      'Planification',
      'La génération démarre approximativement à l’horaire indiqué. Selon la complexité, elle peut prendre plusieurs minutes. Anticipez ce délai si vous avez besoin du résultat à une heure précise.',
      <ScheduleFields
        idPrefix="auto-schedule"
        value={draft.schedule}
        onChange={(schedule) => patch({ schedule })}
      />
    ],
    [
      'auto-collaborators',
      'Collaborateurs',
      'Personnes notifiées à chaque exécution. Le propriétaire n’apparaît pas dans cette liste.',
      <CollaboratorsCombobox
        url={url}
        ownerLogin={automation?.owner ?? userLogin}
        value={draft.mentions}
        onValueChange={(mentions) => patch({ mentions })}
      />
    ],
    [
      'auto-prompt',
      'Instructions',
      `Prompt système envoyé à ${agentName} pour produire le rapport. Plus il est précis, plus le résultat est pertinent.`,
      <PromptMarkdownEditor
        id="auto-prompt"
        value={draft.prompt}
        onChange={(prompt) => patch({ prompt })}
        placeholder="Décrivez le périmètre, les sources à consulter et le format attendu…"
      />
    ]
  ]

  function handleSubmit() {
    onSave({
      ...draft,
      capabilities: clampCapabilitiesForOwner(draft.capabilities, resolvedBounds)
    })
  }

  return (
    <>
      <FieldSet className="w-full">
        <FieldGroup>
          {fields.map(([id, label, desc, control]) => (
            <Field key={label}>
              <FieldLabel htmlFor={id}>{label}</FieldLabel>
              <FieldDescription>{desc}</FieldDescription>
              {control}
            </Field>
          ))}
        </FieldGroup>
      </FieldSet>
      <CapabilitiesEditor
        embedded
        scope="internal"
        value={draft.capabilities}
        sources={knowledgeSources}
        allowRecords={resolvedBounds.canUseRecords}
        allowActivitiesWrite={resolvedBounds.canWriteActivities}
        recordsDisabledReason={recordsDisabledReason}
        activitiesWriteDisabledReason={activitiesWriteDisabledReason}
        description={
          isOwnAutomation
            ? 'Périmètre de données et d’actions autorisé lors des exécutions automatiques (borné à vos droits actuels).'
            : `Périmètre de données et d’actions autorisé lors des exécutions automatiques (borné aux droits de ${automation?.owner ?? ownerEmail}).`
        }
        onChange={(capabilities) => patch({ capabilities })}
      />
      <div className="flex flex-row flex-wrap items-center gap-2">
        {automation && onAction ? (
          <div className="flex flex-row flex-wrap items-center gap-2">
            {isRunning ? (
              <>
                <Badge variant="secondary">
                  <Spinner data-icon="inline-start" />
                  En cours
                </Badge>
                <Button type="button" variant="outline" size="sm" onClick={() => onAction('stop')}>
                  <Square data-icon="inline-start" />
                  Interrompre
                </Button>
              </>
            ) : (
              <Button type="button" variant="outline" size="sm" onClick={() => onAction('launch')}>
                <RotateCcw data-icon="inline-start" />
                Lancer maintenant
              </Button>
            )}
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={isRunning}
              onClick={() => onAction('togglePause')}
            >
              {isPaused ? <Play data-icon="inline-start" /> : <Pause data-icon="inline-start" />}
              {isPaused ? 'Réactiver' : 'Désactiver'}
            </Button>
            <Button
              type="button"
              variant="destructive"
              size="sm"
              onClick={() => setConfirmDelete(true)}
            >
              <Trash2 data-icon="inline-start" />
              Supprimer
            </Button>
          </div>
        ) : null}
        <div className="ms-auto flex flex-row items-center gap-2">
          <Button type="button" variant="outline" size="sm" onClick={onCancel}>
            Annuler
          </Button>
          <Button
            type="button"
            size="sm"
            disabled={isRunning || ownerRights.status === 'loading'}
            onClick={handleSubmit}
          >
            {automation ? (
              'Sauvegarder'
            ) : (
              <>
                <Plus data-icon="inline-start" />
                Programmer l'automatisation
              </>
            )}
          </Button>
        </div>
      </div>
      {automation ? (
        <ConfirmDialog
          open={confirmDelete}
          title="Supprimer cette automatisation ?"
          description={`« ${automation.name} » sera définitivement supprimée. Cette action est irréversible.`}
          confirmLabel="Supprimer"
          confirmVariant="destructive"
          onCancel={() => setConfirmDelete(false)}
          onConfirm={() => {
            setConfirmDelete(false)
            onAction?.('delete')
          }}
        />
      ) : null}
    </>
  )
}

const EMPTY_MODULE_IDS: readonly BusinessModuleId[] = []

export function AutomationsView({
  hidden,
  agentName,
  userLogin,
  userModuleIds = EMPTY_MODULE_IDS,
  isAdministrator = false,
  settings
}: {
  hidden: boolean
  agentName: string
  userLogin: string
  userModuleIds?: readonly BusinessModuleId[]
  isAdministrator?: boolean
  settings: Settings
  notifications?: NotificationsApi
}) {
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const [creating, setCreating] = useState(false)
  const stoppedRef = useRef(new Set<string>())
  const sheetOpen = creating || selectedId !== null
  const url = settings.url

  const {
    items: automations,
    loading,
    refresh,
    setItems: setAutomations
  } = usePolledDirectory<AutomationRecord>({
    scopeKey: authenticatedScopeKey(url, userLogin, isAdministrator ? 'administrator' : 'member'),
    enabled: !hidden && !sheetOpen,
    intervalMs: (rows) => (rows.some((r) => r.status === 'running') ? 3_000 : 15_000),
    fetcher: async () =>
      url && userLogin ? ((await serverApi.getAutomations({ url }))?.data ?? null) : null
  })

  const selected = automations.find((a) => a.id === selectedId) ?? null
  if (selectedId !== null && automations.length > 0 && !selected) setSelectedId(null)
  function canManage(a: AutomationRecord) {
    return canManageCollaboratorResource(a.owner, userLogin, isAdministrator)
  }
  const canManageSelected = selected ? canManage(selected) : false
  function close() {
    setSelectedId(null)
    setCreating(false)
  }

  async function mutate(
    invoke: (baseUrl: string) => Promise<IpcDataResult<unknown>>,
    errorFallback: string,
    opts?: { ok?: string; close?: boolean; stopId?: string }
  ) {
    if (!url) return
    if (opts?.stopId) stoppedRef.current.add(opts.stopId)
    const ok = await runIpcMutation(() => invoke(url), {
      errorFallback,
      successTitle: opts?.ok,
      onSuccess: async () => {
        await refresh()
        if (opts?.close) close()
      }
    })
    if (!ok && opts?.stopId) stoppedRef.current.delete(opts.stopId)
  }

  function stopRun(id: string) {
    return mutate((u) => serverApi.stopAutomationRun({ url: u, id }), 'Interruption impossible', {
      ok: 'Génération interrompue',
      stopId: id
    })
  }

  function handleSave(draft: Draft) {
    return selectedId && !creating
      ? mutate(
          (u) => serverApi.patchAutomation({ url: u, id: selectedId, patch: draft }),
          'Enregistrement impossible',
          {
            ok: 'Automatisation mise à jour',
            close: true
          }
        )
      : mutate(
          (u) =>
            serverApi.createAutomation({
              url: u,
              type: 'report',
              ...draft,
              name: draft.name || 'Nouvelle automatisation'
            }),
          'Création impossible',
          { ok: 'Automatisation créée', close: true }
        )
  }

  async function handleAction(action: EditAction) {
    if (!selected || !url) return
    const { id } = selected
    if (action === 'stop') return stopRun(id)
    if (action === 'delete') {
      return mutate((u) => serverApi.deleteAutomation({ url: u, id }), 'Suppression impossible', {
        ok: 'Automatisation supprimée',
        close: true,
        stopId: id
      })
    }
    if (action === 'togglePause') {
      return mutate(
        (u) =>
          serverApi.patchAutomation({
            url: u,
            id,
            patch: {
              status: selected.status === 'paused' ? 'scheduled' : 'paused'
            }
          }),
        'Mise en pause impossible',
        { close: true }
      )
    }
    stoppedRef.current.delete(id)
    setAutomations((prev) => prev.map((a) => (a.id === id ? { ...a, status: 'running' } : a)))
    const res = await serverApi.runAutomation({ url, id })
    const stopped = stoppedRef.current.delete(id)
    await refresh()
    if (stopped) return
    if (!isIpcData(res)) {
      return void toast.add({
        title: ipcErrorMessage(res, 'Exécution impossible') ?? 'Exécution impossible',
        type: 'error'
      })
    }
    setSelectedId((cur) => (cur === id ? null : cur))
    toast.add(
      res.data.lastRunStatus === 'error'
        ? { title: 'Exécution impossible', type: 'error' }
        : {
            title: 'Rapport disponible dans les notifications',
            type: 'success'
          }
    )
  }

  return (
    <div
      data-tab-panel
      className={cn(
        'bg-background relative min-h-0 min-w-0 flex-1 flex-col overflow-hidden',
        hidden ? 'hidden' : 'flex'
      )}
    >
      {!hidden ? (
        <AutomationsList
          automations={automations}
          loading={loading}
          url={url}
          agentName={agentName}
          canManage={canManage}
          selectedId={selectedId}
          onSelect={(a) => {
            setSelectedId(a.id)
            setCreating(false)
          }}
          onTogglePin={(a) =>
            void mutate(
              (u) =>
                a.pinned
                  ? serverApi.unpinAutomation({ url: u, id: a.id })
                  : serverApi.pinAutomation({ url: u, id: a.id }),
              'Épinglage impossible'
            )
          }
          onStopRun={(a) => void stopRun(a.id)}
          onNew={() => {
            setSelectedId(null)
            setCreating(true)
          }}
        />
      ) : null}

      <Dialog open={sheetOpen} onOpenChange={(next) => !next && close()}>
        <DialogContent viewport="form" className="overflow-y-auto sm:max-w-2xl" showCloseButton>
          <DialogHeader>
            <DialogTitle>
              {creating ? 'Créer une automatisation' : "Modifier l'automatisation"}
            </DialogTitle>
          </DialogHeader>
          {creating || canManageSelected ? (
            <AutomationForm
              key={selected?.id ?? 'new'}
              agentName={agentName}
              url={url}
              userLogin={userLogin}
              userModuleIds={userModuleIds}
              isAdministrator={isAdministrator}
              automation={creating ? undefined : (selected ?? undefined)}
              onCancel={close}
              onSave={(draft) => void handleSave(draft)}
              onAction={canManageSelected ? (action) => void handleAction(action) : undefined}
            />
          ) : selected ? (
            <Empty>
              <EmptyHeader>
                <EmptyMedia variant="icon">
                  <Lock />
                </EmptyMedia>
                <EmptyTitle>Modification non autorisée</EmptyTitle>
                <EmptyDescription>
                  {selected.name
                    ? `Vous n’êtes pas le propriétaire de « ${selected.name} ». Les rapports générés sont disponibles dans les notifications. Rapprochez-vous du propriétaire si des ajustements sont souhaités.`
                    : 'Vous n’êtes pas le propriétaire de cette automatisation. Les rapports générés sont disponibles dans les notifications.'}
                </EmptyDescription>
              </EmptyHeader>
            </Empty>
          ) : null}
        </DialogContent>
      </Dialog>
    </div>
  )
}
