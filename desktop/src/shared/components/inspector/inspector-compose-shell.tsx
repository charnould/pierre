import type { LucideIcon } from 'lucide-react'
import { type ReactNode, useId } from 'react'

import { Button } from '@/shared/components/ui/button'
import { cn } from '@/shared/lib/utils'

type ShellProps = {
  icon: LucideIcon
  title: string
  children: ReactNode
  footer?: ReactNode
  pending?: boolean
  className?: string
  contentClassName?: string
}

export function InspectorComposeShell({
  icon: Icon,
  title,
  children,
  footer,
  pending = false,
  className,
  contentClassName
}: ShellProps) {
  const titleId = useId()

  return (
    <div
      role="group"
      aria-labelledby={titleId}
      aria-busy={pending || undefined}
      data-inspector-compose-shell=""
      className={cn(
        'border-border bg-background w-full overflow-hidden rounded-md border shadow-none ring-0',
        pending && 'pointer-events-none opacity-70',
        className
      )}
    >
      <div className="border-border/60 flex h-10 items-center gap-2 border-b px-3">
        <Icon aria-hidden className="text-muted-foreground size-4 shrink-0" />
        <p id={titleId} className="m-0 min-w-0 truncate text-sm leading-5 font-medium">
          {title}
        </p>
      </div>
      <div className={cn('flex flex-col gap-3 p-3', contentClassName)}>{children}</div>
      {footer ? <div className="px-3 pb-3">{footer}</div> : null}
    </div>
  )
}

type FooterProps = {
  onCancel: () => void
  cancelLabel?: string
  pending?: boolean
  extra?: ReactNode
  children: ReactNode
}

export function InspectorComposeFooter({
  onCancel,
  cancelLabel = 'Annuler',
  pending = false,
  extra,
  children
}: FooterProps) {
  return (
    <div className="flex flex-wrap items-center justify-end gap-2">
      {extra ? <div className="me-auto flex flex-wrap gap-2">{extra}</div> : null}
      <Button type="button" variant="outline" size="sm" disabled={pending} onClick={onCancel}>
        {cancelLabel}
      </Button>
      {children}
    </div>
  )
}
