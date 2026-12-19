import { Copy, Eye, FileArchive } from 'lucide-react'

import { intakeStatusLabel, intakeStatusVariant } from '@/features/intakes/lib/intake-ui'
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
import type { IntakeRecord } from '@/shared/types/intakes'

export function IntakeCollaboratorDialog({
  open,
  intake,
  onClose,
  onPreview,
  onCopyLink,
  onExportZip
}: {
  open: boolean
  intake: IntakeRecord
  onClose: () => void
  onPreview: (intake: IntakeRecord) => void
  onCopyLink?: (intake: IntakeRecord) => void
  onExportZip?: (intake: IntakeRecord) => void
}) {
  return (
    <Dialog
      open={open}
      onOpenChange={(nextOpen) => {
        if (!nextOpen) onClose()
      }}
    >
      <DialogContent viewport="form" className="overflow-y-auto sm:max-w-2xl" showCloseButton>
        <DialogHeader>
          <div className="flex flex-wrap items-center gap-2">
            <DialogTitle>{intake.name}</DialogTitle>
            <Badge variant={intakeStatusVariant(intake.status)}>
              {intakeStatusLabel(intake.status)}
            </Badge>
          </div>
          <DialogDescription>
            Vous êtes collaborateur sur cette collecte. Vous pouvez prévisualiser le formulaire,
            copier son lien public et exporter les réponses.
          </DialogDescription>
        </DialogHeader>

        <div className="flex flex-col gap-4 py-2">
          {intake.description ? (
            <p className="text-muted-foreground text-sm">{intake.description}</p>
          ) : null}
          <div className="flex flex-wrap items-center gap-2">
            <Button type="button" variant="outline" onClick={() => onPreview(intake)}>
              <Eye data-icon="inline-start" />
              Prévisualiser
            </Button>
            {intake.status === 'published' && intake.token && onCopyLink ? (
              <Button type="button" variant="outline" onClick={() => onCopyLink(intake)}>
                <Copy data-icon="inline-start" />
                Copier le lien
              </Button>
            ) : null}
            {intake.publishedAt && onExportZip ? (
              <Button type="button" variant="outline" onClick={() => onExportZip(intake)}>
                <FileArchive data-icon="inline-start" />
                Exporter en ZIP
              </Button>
            ) : null}
          </div>
        </div>
        <DialogFooter>
          <Button type="button" variant="outline" onClick={onClose}>
            Fermer
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
