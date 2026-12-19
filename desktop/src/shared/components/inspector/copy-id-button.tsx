import { Check, Copy } from 'lucide-react'
import { type MouseEvent, useEffect, useState } from 'react'

import { Button } from '@/shared/components/ui/button'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/shared/components/ui/tooltip'

export function CopyIdButton({
  value,
  label,
  noDrag = false
}: {
  value: string
  label?: string
  noDrag?: boolean
}) {
  const [copied, setCopied] = useState(false)

  useEffect(() => {
    if (!copied) return
    const timer = window.setTimeout(() => setCopied(false), 1400)
    return () => window.clearTimeout(timer)
  }, [copied])

  const trimmed = value.trim()
  if (!trimmed) return null

  const ariaLabel = label ?? `Copier ${trimmed}`

  const handleClick = (event: MouseEvent<HTMLButtonElement>) => {
    event.stopPropagation()
    if (!navigator.clipboard?.writeText) return
    void navigator.clipboard.writeText(trimmed).then(() => setCopied(true))
  }

  return (
    <Tooltip>
      <TooltipTrigger
        render={
          <Button
            type="button"
            variant="ghost"
            size="icon-xs"
            className={noDrag ? 'no-drag shrink-0' : 'shrink-0'}
            aria-label={ariaLabel}
            onPointerDown={(event) => event.stopPropagation()}
            onClick={handleClick}
          />
        }
      >
        {copied ? (
          <Check aria-hidden className="text-primary size-3" />
        ) : (
          <Copy aria-hidden className="text-muted-foreground/60 size-3" />
        )}
      </TooltipTrigger>
      <TooltipContent>{copied ? 'Copié' : ariaLabel}</TooltipContent>
    </Tooltip>
  )
}

export function CopyableId({
  value,
  title,
  emptyLabel = '—'
}: {
  value: string
  title?: string
  emptyLabel?: string
}) {
  const trimmed = value.trim()
  if (!trimmed) {
    return <span className="text-muted-foreground">{emptyLabel}</span>
  }

  return (
    <span className="inline-flex max-w-full min-w-0 items-center gap-1">
      <span className="text-foreground min-w-0 truncate tabular-nums" title={title ?? trimmed}>
        {trimmed}
      </span>
      <CopyIdButton value={trimmed} />
    </span>
  )
}
