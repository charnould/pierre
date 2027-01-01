import type { IntakeRecord } from '@pierre/shared/intakes'
import { Copy, Eye, FileArchive } from 'lucide-react'
import { useMemo, useState } from 'react'

import {
  IntakeFormDialog,
  type SaveIntakePayload
} from '@/features/intakes/components/intake-form-dialog'
import { IntakesList } from '@/features/intakes/components/intakes-list'
import { useIntakeLogo } from '@/features/intakes/hooks/use-intake-logo'
import { exportIntakeZipWithToast } from '@/features/intakes/lib/intake-downloads'
import {
  INTAKE_STATUS_META,
  type IntakeMenuAction,
  type IntakePreviewDraft,
  intakePublicUrl,
  remotePreviewLogo
} from '@/features/intakes/lib/intake-ui'
import { serverApi } from '@/shared/api'
import { ConfirmDialog } from '@/shared/components/confirm-dialog'
import { copyToClipboard } from '@/shared/components/form-fields'
import {
  groupIntakeFieldsBySection,
  IntakeFormHeader,
  IntakeNoticeCard,
  IntakeSectionCards
} from '@/shared/components/intake-form-fields'
import { Badge } from '@/shared/components/ui/badge'
import { Button } from '@/shared/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle
} from '@/shared/components/ui/dialog'
import { Separator } from '@/shared/components/ui/separator'
import { usePolledDirectory } from '@/shared/hooks/use-polled-directory'
import { authenticatedScopeKey } from '@/shared/lib/authenticated-scope'
import { canManageCollaboratorResource } from '@/shared/lib/collaborator-access'
import { runIpcMutation } from '@/shared/lib/ipc-mutation'
import { cn } from '@/shared/lib/utils'
import type { Settings } from '@/shared/types/settings'
import type { IpcDataResult } from '@/shared/types/window-api'

type ActionSpec = {
  err: string
  ok: string
  confirm?: [string, (n: string) => string, string, ('default' | 'destructive')?]
}

const ACTIONS: Record<IntakeMenuAction, ActionSpec> = {
  publish: { err: 'Publication impossible', ok: 'Formulaire publié' },
  reopen: { err: 'Réouverture impossible', ok: 'Formulaire rouvert' },
  revoke: {
    err: 'Révocation impossible',
    ok: 'Nouveau lien généré, l’ancien lien est révoqué',
    confirm: [
      'Révoquer le lien actuel ?',
      (n) =>
        `L’ancien lien de « ${n} » ne fonctionnera plus et un nouveau lien sera généré immédiatement.`,
      'Révoquer le lien'
    ]
  },
  close: {
    err: 'Clôture impossible',
    ok: 'Formulaire clôturé',
    confirm: [
      'Clôturer le formulaire ?',
      (n) =>
        `Le lien public de « ${n} » sera désactivé. Les réponses déjà enregistrées restent consultables et exportables.`,
      'Clôturer'
    ]
  },
  purge: {
    err: 'Purge impossible',
    ok: 'Réponses purgées',
    confirm: [
      'Purger toutes les réponses ?',
      (n) =>
        `Toutes les réponses et pièces jointes enregistrées dans « ${n} » seront définitivement supprimées. Le formulaire reste actif.`,
      'Purger',
      'destructive'
    ]
  },
  delete: {
    err: 'Suppression impossible',
    ok: 'Formulaire supprimé',
    confirm: [
      'Supprimer le formulaire ?',
      (n) =>
        `Le formulaire « ${n} », sa table de réponses et toutes ses pièces jointes seront supprimés définitivement.`,
      'Supprimer',
      'destructive'
    ]
  }
}

function IntakePreviewDialog({
  draft,
  url,
  organizationName,
  onClose
}: {
  draft: IntakePreviewDraft
  url?: string
  organizationName?: string | null
  onClose: () => void
}) {
  const { logo, name, config } = draft
  const remoteLogo = useIntakeLogo(
    url,
    logo.kind === 'remote' ? logo.intakeId : undefined,
    logo.kind === 'remote' ? logo.version : undefined
  )
  const logoUrl = logo.kind === 'dataUrl' ? logo.url : remoteLogo
  const intro = config.form.description?.trim() || ''
  const notice = config.form.notice?.trim() || ''
  const sections = useMemo(
    () => groupIntakeFieldsBySection(config.form.fields),
    [config.form.fields]
  )

  return (
    <Dialog open onOpenChange={(next) => !next && onClose()}>
      <DialogContent viewport="form" className="overflow-y-auto sm:max-w-xl" showCloseButton>
        <DialogHeader>
          <div className="flex flex-wrap items-center gap-2">
            <Badge variant="secondary">Aperçu</Badge>
            {config.access.passwords.some((p) => p.trim()) ? (
              <Badge variant="outline">Protégé par mot de passe</Badge>
            ) : null}
            {organizationName ? (
              <span className="text-muted-foreground text-xs">{organizationName}</span>
            ) : null}
          </div>
          <DialogTitle>
            {config.form.title.trim() || name.trim() || 'Formulaire sans titre'}
          </DialogTitle>
        </DialogHeader>
        <IntakeFormHeader logoSrc={logoUrl} description={intro} as="div" />
        {logoUrl || intro ? <Separator /> : null}
        <div className="flex flex-col gap-4">
          {sections.length === 0 ? (
            <p className="text-muted-foreground text-sm">Aucun champ configuré pour le moment.</p>
          ) : (
            <IntakeSectionCards sections={sections} layout="stacked" disabled />
          )}
          {notice ? <IntakeNoticeCard notice={notice} /> : null}
        </div>
        <DialogFooter className="flex-col items-stretch sm:flex-row sm:items-center sm:justify-between">
          <p className="text-muted-foreground text-xs">
            Aperçu uniquement — le bouton d’envoi est actif après publication.
          </p>
          <div className="flex items-center justify-end gap-2">
            <Button type="button" variant="outline" onClick={onClose}>
              Fermer
            </Button>
            <Button type="button" disabled>
              Envoyer
            </Button>
          </div>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

export function IntakesView({
  hidden,
  agentName,
  userLogin,
  isAdministrator = false,
  settings
}: {
  hidden: boolean
  agentName: string
  userLogin: string
  isAdministrator?: boolean
  settings: Settings
}) {
  const [dialog, setDialog] = useState<
    { mode: 'create' } | { mode: 'edit'; intakeId: string } | null
  >(null)
  const [saving, setSaving] = useState(false)
  const [preview, setPreview] = useState<IntakePreviewDraft | null>(null)
  const [confirm, setConfirm] = useState<{
    kind: IntakeMenuAction
    intake: IntakeRecord
  } | null>(null)
  const url = settings.url

  const {
    items: intakes,
    loading,
    refresh
  } = usePolledDirectory<IntakeRecord>({
    scopeKey: authenticatedScopeKey(url, userLogin),
    enabled: !hidden && dialog === null,
    fetcher: async () =>
      url && userLogin ? ((await serverApi.getIntakes({ url }))?.data ?? null) : null
  })

  const selected =
    dialog?.mode === 'edit' ? (intakes.find((i) => i.id === dialog.intakeId) ?? null) : null
  const dialogOpen = dialog !== null && (dialog.mode === 'create' || selected !== null)
  const canEdit =
    dialog?.mode === 'create' ||
    (selected ? canManageCollaboratorResource(selected.owner, userLogin, isAdministrator) : false)
  function closeDialog() {
    return setDialog(null)
  }
  function openPreview(intake: IntakeRecord) {
    return setPreview({
      logo: remotePreviewLogo(intake),
      name: intake.name,
      config: intake.config
    })
  }

  function mutate(
    invoke: (baseUrl: string) => Promise<IpcDataResult<unknown>>,
    errorFallback: string,
    successTitle: string,
    close = false
  ) {
    return url
      ? runIpcMutation(() => invoke(url), {
          errorFallback,
          successTitle,
          onSuccess: async () => {
            await refresh()
            if (close) closeDialog()
          }
        })
      : Promise.resolve(null)
  }

  async function handleSave(payload: SaveIntakePayload) {
    if (!url || !window.api) return
    setSaving(true)
    try {
      if (payload.mode === 'patch' && selected) {
        await mutate(
          (u) =>
            serverApi.patchIntake({
              url: u,
              id: selected.id,
              patch: payload.body
            }),
          'Enregistrement impossible',
          'Formulaire mis à jour',
          true
        )
      } else if (payload.mode === 'create') {
        await mutate(
          (u) => serverApi.createIntake({ url: u, ...payload.body }),
          'Création impossible',
          'Formulaire créé',
          true
        )
      }
    } finally {
      setSaving(false)
    }
  }

  function handleCopyLink(intake: IntakeRecord) {
    const link = intakePublicUrl(url, intake.token)
    if (link) void copyToClipboard(link, 'Lien public copié dans le presse-papiers')
  }

  function handleExportZip(intake: IntakeRecord) {
    return (
      url &&
      void exportIntakeZipWithToast({
        url,
        id: intake.id,
        suggestedFilename: `${intake.tableName}.zip`
      })
    )
  }

  function executeAction(kind: IntakeMenuAction, intake: IntakeRecord) {
    return mutate(
      (u) =>
        kind === 'delete'
          ? serverApi.deleteIntake({ url: u, id: intake.id })
          : serverApi.runIntakeAction({ url: u, id: intake.id, action: kind }),
      ACTIONS[kind].err,
      ACTIONS[kind].ok,
      kind === 'delete' && dialog?.mode === 'edit' && dialog.intakeId === intake.id
    )
  }

  const confirmSpec = confirm ? ACTIONS[confirm.kind].confirm : undefined
  const collabStatus = selected ? INTAKE_STATUS_META[selected.status] : null

  return (
    <div
      data-tab-panel
      className={cn(
        'bg-background relative min-h-0 min-w-0 flex-1 flex-col overflow-hidden',
        hidden ? 'hidden' : 'flex'
      )}
    >
      {!hidden ? (
        <IntakesList
          intakes={intakes}
          loading={loading}
          url={url}
          userLogin={userLogin}
          isAdministrator={isAdministrator}
          selectedId={selected?.id ?? null}
          onSelect={(intake) => setDialog({ mode: 'edit', intakeId: intake.id })}
          onNew={() => setDialog({ mode: 'create' })}
          onPreview={openPreview}
          onCopyLink={handleCopyLink}
          onExportZip={handleExportZip}
          onAction={(kind, intake) =>
            ACTIONS[kind].confirm ? setConfirm({ kind, intake }) : void executeAction(kind, intake)
          }
        />
      ) : null}

      {dialogOpen && canEdit ? (
        <IntakeFormDialog
          key={selected?.id ?? 'new'}
          open
          intake={dialog?.mode === 'create' ? null : selected}
          url={url}
          userLogin={userLogin}
          isAdministrator={isAdministrator}
          saving={saving}
          onClose={closeDialog}
          onSave={handleSave}
          onPreview={setPreview}
        />
      ) : null}

      {dialogOpen && !canEdit && selected && collabStatus ? (
        <Dialog open onOpenChange={(next) => !next && closeDialog()}>
          <DialogContent viewport="form" className="overflow-y-auto sm:max-w-2xl" showCloseButton>
            <DialogHeader>
              <div className="flex flex-wrap items-center gap-2">
                <DialogTitle>{selected.name}</DialogTitle>
                <Badge variant={collabStatus.variant}>{collabStatus.label}</Badge>
              </div>
              <DialogDescription>
                Vous êtes collaborateur sur ce formulaire. Vous pouvez le prévisualiser, copier son
                lien public et exporter les réponses.
              </DialogDescription>
            </DialogHeader>
            <div className="flex flex-col gap-4 py-2">
              {selected.description ? (
                <p className="text-muted-foreground text-sm">{selected.description}</p>
              ) : null}
              <div className="flex flex-wrap items-center gap-2">
                <Button type="button" variant="outline" onClick={() => openPreview(selected)}>
                  <Eye data-icon="inline-start" />
                  Prévisualiser
                </Button>
                {selected.status === 'published' && selected.token ? (
                  <Button type="button" variant="outline" onClick={() => handleCopyLink(selected)}>
                    <Copy data-icon="inline-start" />
                    Copier le lien
                  </Button>
                ) : null}
                {selected.publishedAt ? (
                  <Button type="button" variant="outline" onClick={() => handleExportZip(selected)}>
                    <FileArchive data-icon="inline-start" />
                    Exporter en ZIP
                  </Button>
                ) : null}
              </div>
            </div>
            <DialogFooter>
              <Button type="button" variant="outline" onClick={closeDialog}>
                Fermer
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      ) : null}

      {preview ? (
        <IntakePreviewDialog
          draft={preview}
          url={url}
          organizationName={agentName}
          onClose={() => setPreview(null)}
        />
      ) : null}

      {confirm && confirmSpec ? (
        <ConfirmDialog
          open
          title={confirmSpec[0]}
          description={confirmSpec[1](confirm.intake.name)}
          confirmLabel={confirmSpec[2]}
          confirmVariant={confirmSpec[3] ?? 'default'}
          onCancel={() => setConfirm(null)}
          onConfirm={() => {
            const { kind, intake } = confirm
            setConfirm(null)
            void executeAction(kind, intake)
          }}
        />
      ) : null}
    </div>
  )
}
