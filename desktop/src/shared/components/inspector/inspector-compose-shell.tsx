import type { LucideIcon } from 'lucide-react'
import { type ReactNode, useId } from 'react'

import { Button } from '@/shared/components/ui/button'
import { cn } from '@/shared/lib/utils'

export function InspectorComposeShell(p: {
  icon: LucideIcon
  title: string
  children: ReactNode
  footer?: ReactNode
  pending?: boolean
  className?: string
  contentClassName?: string
}) {
  const titleId = useId()
  const Icon = p.icon
  return (
    <div
      role="group"
      aria-labelledby={titleId}
      aria-busy={p.pending || undefined}
      data-inspector-compose-shell=""
      className={cn(
        'border-border bg-background w-full overflow-hidden rounded-md border shadow-none ring-0',
        p.pending && 'pointer-events-none opacity-70',
        p.className
      )}
    >
      <div className="border-border/60 flex h-10 items-center gap-2 border-b px-3">
        <Icon aria-hidden className="text-muted-foreground size-4 shrink-0" />
        <p id={titleId} className="m-0 min-w-0 truncate text-sm leading-5 font-medium">
          {p.title}
        </p>
      </div>
      <div className={cn('flex flex-col gap-3 p-3', p.contentClassName)}>{p.children}</div>
      {p.footer && <div className="px-3 pb-3">{p.footer}</div>}
    </div>
  )
}

export function InspectorComposeFooter(p: {
  onCancel: () => void
  cancelLabel?: string
  pending?: boolean
  extra?: ReactNode
  children: ReactNode
}) {
  return (
    <div className="flex flex-wrap items-center justify-end gap-2">
      {p.extra && <div className="me-auto flex flex-wrap gap-2">{p.extra}</div>}
      <Button type="button" variant="outline" size="sm" disabled={p.pending} onClick={p.onCancel}>
        {p.cancelLabel ?? 'Annuler'}
      </Button>
      {p.children}
    </div>
  )
}
