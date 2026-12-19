import { useState } from 'react'

import { Button } from '@/shared/components/ui/button'
import {
  Popover,
  PopoverContent,
  PopoverDescription,
  PopoverHeader,
  PopoverTitle,
  PopoverTrigger
} from '@/shared/components/ui/popover'
import { Textarea } from '@/shared/components/ui/textarea'
import { cn } from '@/shared/lib/utils'

type TimelineEventActionsProps = {
  onStartReply?: () => void
  onEdit?: () => void
  onDelete?: () => void
  onReport?: (reason?: string) => void | Promise<boolean | void>
  className?: string
}

export function TimelineEventActions({
  onStartReply,
  onEdit,
  onDelete,
  onReport,
  className
}: TimelineEventActionsProps) {
  const [reportOpen, setReportOpen] = useState(false)
  const [reason, setReason] = useState('')
  const [reporting, setReporting] = useState(false)

  if (!onStartReply && !onEdit && !onDelete && !onReport) return null

  const submitReport = async () => {
    if (!onReport || reporting) return
    setReporting(true)
    try {
      const result = await onReport(reason.trim() || undefined)
      if (result !== false) {
        setReason('')
        setReportOpen(false)
      }
    } finally {
      setReporting(false)
    }
  }

  return (
    <div className={cn('mt-2 flex w-fit flex-wrap gap-1', className)}>
      {onStartReply ? (
        <Button type="button" variant="outline" size="xs" className="w-fit" onClick={onStartReply}>
          Répondre
        </Button>
      ) : null}
      {onEdit ? (
        <Button type="button" variant="outline" size="xs" className="w-fit" onClick={onEdit}>
          Modifier
        </Button>
      ) : null}
      {onDelete ? (
        <Button type="button" variant="outline" size="xs" className="w-fit" onClick={onDelete}>
          Supprimer
        </Button>
      ) : null}
      {onReport ? (
        <Popover
          open={reportOpen}
          onOpenChange={(nextOpen) => {
            if (!reporting) setReportOpen(nextOpen)
          }}
        >
          <PopoverTrigger
            render={<Button type="button" variant="outline" size="xs" className="w-fit" />}
          >
            Signaler
          </PopoverTrigger>
          <PopoverContent align="start">
            <PopoverHeader>
              <PopoverTitle>Signaler cette réponse</PopoverTitle>
              <PopoverDescription>
                Elle sera masquée pour l’assistant et transmise pour revue.
              </PopoverDescription>
            </PopoverHeader>
            <Textarea
              aria-label="Motif du signalement"
              placeholder="Motif (facultatif)"
              rows={2}
              value={reason}
              disabled={reporting}
              onChange={(event) => setReason(event.target.value)}
            />
            <div className="flex justify-end gap-2">
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={reporting}
                onClick={() => setReportOpen(false)}
              >
                Annuler
              </Button>
              <Button
                type="button"
                size="sm"
                disabled={reporting}
                onClick={() => void submitReport()}
              >
                Signaler
              </Button>
            </div>
          </PopoverContent>
        </Popover>
      ) : null}
    </div>
  )
}
