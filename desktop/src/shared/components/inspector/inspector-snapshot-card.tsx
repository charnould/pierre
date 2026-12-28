import { Box } from 'lucide-react'
import type { ComponentType, ReactNode } from 'react'

import { CopyIdButton } from '@/shared/components/inspector/copy-id-button'
import { cn } from '@/shared/lib/utils'

export function InspectorSnapshotFact(p: { label: string; wrap?: boolean; children: ReactNode }) {
  return (
    <div className="flex min-h-6 min-w-0 items-center gap-2 text-xs leading-4">
      <span
        data-context-label=""
        className="text-muted-foreground w-28 shrink-0 truncate"
        title={p.label}
      >
        {p.label}
      </span>
      <div
        className={cn(
          'flex min-w-0 flex-1 items-center gap-1.5',
          p.wrap ? 'flex-wrap' : 'overflow-hidden'
        )}
      >
        {p.children}
      </div>
    </div>
  )
}

export function InspectorSnapshotPills(p: { title: string; children: ReactNode }) {
  return (
    <div
      role="group"
      aria-label={p.title}
      className="flex min-w-0 flex-col gap-1.5 pt-2 first:pt-0"
    >
      <p className="text-muted-foreground m-0 text-xs leading-4 font-medium">{p.title}</p>
      <div className="flex min-w-0 flex-wrap items-center gap-1.5">{p.children}</div>
    </div>
  )
}

export function InspectorSnapshotCard(p: {
  children: ReactNode
  className?: string
  icon?: ComponentType<{
    className?: string
    size?: number
    strokeWidth?: number
  }>
  title?: string
  copyValue?: string
}) {
  const Icon = p.icon ?? Box
  const title = p.title ?? 'Contexte'
  const copy = p.copyValue?.trim()
  return (
    <section
      data-inspector-context=""
      className={cn(
        'border-border bg-background w-full overflow-hidden rounded-md border',
        p.className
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
          {copy && <CopyIdButton value={copy} label={`Copier ${copy}`} />}
        </div>
      </div>
      <div className="flex min-w-0 flex-col gap-1 px-3 py-2.5">{p.children}</div>
    </section>
  )
}
