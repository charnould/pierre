import { Check, Copy } from 'lucide-react'
import { useEffect, useState } from 'react'

import { Button } from '@/shared/components/ui/button'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/shared/components/ui/tooltip'

export function CopyIdButton(p: { value: string; label?: string }) {
  const [copied, setCopied] = useState(false)
  useEffect(() => {
    if (!copied) return
    const timer = window.setTimeout(() => setCopied(false), 1400)
    return () => window.clearTimeout(timer)
  }, [copied])

  const trimmed = p.value.trim()
  if (!trimmed) return null
  const ariaLabel = p.label ?? `Copier ${trimmed}`

  return (
    <Tooltip>
      <TooltipTrigger
        render={
          <Button
            type="button"
            variant="ghost"
            size="icon-xs"
            className="shrink-0"
            aria-label={ariaLabel}
            onPointerDown={(e) => e.stopPropagation()}
            onClick={(e) => {
              e.stopPropagation()
              void navigator.clipboard?.writeText(trimmed).then(() => setCopied(true))
            }}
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

export function CopyableId(p: { value: string; title?: string; emptyLabel?: string }) {
  const trimmed = p.value.trim()
  if (!trimmed) return <span className="text-muted-foreground">{p.emptyLabel ?? '—'}</span>
  return (
    <span className="inline-flex max-w-full min-w-0 items-center gap-1">
      <span className="text-foreground min-w-0 truncate tabular-nums" title={p.title ?? trimmed}>
        {trimmed}
      </span>
      <CopyIdButton value={trimmed} />
    </span>
  )
}
