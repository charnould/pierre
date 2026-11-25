import { useMemo } from 'react'

import { useIntakeLogo } from '@/features/intakes/lib/use-intake-logo'
import {
  groupIntakeFieldsBySection,
  IntakeFormHeader,
  IntakeNoticeCard,
  IntakeSectionCards
} from '@/shared/components/IntakeFormFields'
import { Badge } from '@/shared/components/ui/badge'
import { Button } from '@/shared/components/ui/button'
import { Card, CardContent } from '@/shared/components/ui/card'
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle
} from '@/shared/components/ui/dialog'
import type { IntakeConfig, IntakeRecord } from '@/shared/types/intakes'

export type IntakePreviewLogo =
  | { kind: 'none' }
  | { kind: 'dataUrl'; url: string }
  | { kind: 'remote'; intakeId: string; version: string }

export type IntakePreviewDraft = {
  logo: IntakePreviewLogo
  name: string
  config: IntakeConfig
}

export function remotePreviewLogo(
  intake: Pick<IntakeRecord, 'id' | 'logoVersion'>
): IntakePreviewLogo {
  return intake.logoVersion
    ? { kind: 'remote', intakeId: intake.id, version: intake.logoVersion }
    : { kind: 'none' }
}

interface Props {
  open: boolean
  onClose: () => void
  url?: string
  organizationName?: string | null
  logo: IntakePreviewLogo
  name: string
  config: IntakeConfig
}

export function IntakePreviewDialog({
  open,
  onClose,
  url,
  organizationName,
  logo,
  name,
  config
}: Props) {
  const remoteLogoUrl = useIntakeLogo(
    url,
    logo.kind === 'remote' ? logo.intakeId : undefined,
    logo.kind === 'remote' ? logo.version : undefined,
    open
  )
  const resolvedLogoUrl = logo.kind === 'dataUrl' ? logo.url : remoteLogoUrl

  const title = config.form.title.trim() || name.trim() || 'Collecte sans titre'
  const intro = config.form.description?.trim() || ''
  const notice = config.form.notice?.trim() || ''
  const hasPassword = config.access.passwords.some((password) => password.trim().length > 0)
  const sections = useMemo(
    () => groupIntakeFieldsBySection(config.form.fields),
    [config.form.fields]
  )

  return (
    <Dialog
      open={open}
      onOpenChange={(nextOpen) => {
        if (!nextOpen) onClose()
      }}
    >
      <DialogContent viewport="form" className="overflow-y-auto sm:max-w-xl" showCloseButton>
        <DialogHeader>
          <div className="flex flex-wrap items-center gap-2">
            <Badge variant="secondary">Aperçu</Badge>
            {hasPassword ? <Badge variant="outline">Protégé par mot de passe</Badge> : null}
            {organizationName ? (
              <span className="text-muted-foreground text-xs">{organizationName}</span>
            ) : null}
          </div>
          <DialogTitle>{title}</DialogTitle>
        </DialogHeader>

        <IntakeFormHeader logoSrc={resolvedLogoUrl} description={intro} as="div" />

        <Card>
          <CardContent>
            <div className="flex flex-col gap-4">
              {sections.length === 0 ? (
                <p className="text-muted-foreground text-sm">
                  Aucun champ configuré pour le moment.
                </p>
              ) : (
                <IntakeSectionCards sections={sections} layout="stacked" disabled />
              )}

              {notice ? <IntakeNoticeCard notice={notice} /> : null}
            </div>
          </CardContent>
        </Card>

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
