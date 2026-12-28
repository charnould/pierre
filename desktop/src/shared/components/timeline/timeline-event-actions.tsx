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

export function TimelineEventActions(p: {
  onStartReply?: () => void
  onEdit?: () => void
  onDelete?: () => void
  onReport?: (reason?: string) => void | Promise<boolean | void>
  className?: string
}) {
  const [open, setOpen] = useState(false)
  const [reason, setReason] = useState('')
  const [busy, setBusy] = useState(false)

  const simple: Array<[string, () => void]> = [
    ...(p.onStartReply ? [['Répondre', p.onStartReply] as [string, () => void]] : []),
    ...(p.onEdit ? [['Modifier', p.onEdit] as [string, () => void]] : []),
    ...(p.onDelete ? [['Supprimer', p.onDelete] as [string, () => void]] : [])
  ]
  if (!simple.length && !p.onReport) return null

  async function submit() {
    if (!p.onReport || busy) return
    setBusy(true)
    try {
      if ((await p.onReport(reason.trim() || undefined)) !== false) {
        setReason('')
        setOpen(false)
      }
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className={cn('mt-2 flex w-fit flex-wrap gap-1', p.className)}>
      {simple.map(([label, handler]) => (
        <Button
          key={label}
          type="button"
          variant="outline"
          size="xs"
          className="w-fit"
          onClick={handler}
        >
          {label}
        </Button>
      ))}
      {p.onReport && (
        <Popover open={open} onOpenChange={(next) => !busy && setOpen(next)}>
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
              disabled={busy}
              onChange={(e) => setReason(e.target.value)}
            />
            <div className="flex justify-end gap-2">
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={busy}
                onClick={() => setOpen(false)}
              >
                Annuler
              </Button>
              <Button type="button" size="sm" disabled={busy} onClick={() => void submit()}>
                Signaler
              </Button>
            </div>
          </PopoverContent>
        </Popover>
      )}
    </div>
  )
}
