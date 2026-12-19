import { Box } from 'lucide-react'
import type { ComponentType, ReactNode } from 'react'

import { CopyIdButton } from '@/shared/components/inspector/copy-id-button'
import { cn } from '@/shared/lib/utils'

export function InspectorSnapshotFact({
  label,
  wrap = false,
  children
}: {
  label: string
  wrap?: boolean
  children: ReactNode
}) {
  return (
    <div className="flex min-h-6 min-w-0 items-center gap-2 text-xs leading-4">
      <span
        data-context-label=""
        className="text-muted-foreground w-28 shrink-0 truncate"
        title={label}
      >
        {label}
      </span>
      <div
        className={cn(
          'flex min-w-0 flex-1 items-center gap-1.5',
          wrap ? 'flex-wrap' : 'overflow-hidden'
        )}
      >
        {children}
      </div>
    </div>
  )
}

export function InspectorSnapshotPills({
  title,
  children
}: {
  title: string
  children: ReactNode
}) {
  return (
    <div role="group" aria-label={title} className="flex min-w-0 flex-col gap-1.5 pt-2 first:pt-0">
      <p className="text-muted-foreground m-0 text-xs leading-4 font-medium">{title}</p>
      <div className="flex min-w-0 flex-wrap items-center gap-1.5">{children}</div>
    </div>
  )
}

export function InspectorSnapshotCard({
  children,
  className,
  icon: Icon = Box,
  title = 'Contexte',
  copyValue
}: {
  children: ReactNode
  className?: string
  icon?: ComponentType<{ className?: string; size?: number; strokeWidth?: number }>
  title?: string
  copyValue?: string
}) {
  const trimmedCopy = copyValue?.trim()

  return (
    <section
      data-inspector-context=""
      className={cn(
        'border-border bg-background w-full overflow-hidden rounded-md border',
        className
      )}
    >
      <div className="border-border/60 flex h-10 items-center gap-2 border-b px-3">
        <Icon aria-hidden className="text-muted-foreground size-4 shrink-0" />
        <div className="flex min-w-0 flex-1 items-center gap-1">
          <p
            className="text-foreground m-0 min-w-0 truncate text-sm leading-5 font-medium tabular-nums"
            title={title}
          >
            {title}
          </p>
          {trimmedCopy ? (
            <CopyIdButton value={trimmedCopy} label={`Copier ${trimmedCopy}`} />
          ) : null}
        </div>
      </div>
      <div className="flex min-w-0 flex-col gap-1 px-3 py-2.5">{children}</div>
    </section>
  )
}
