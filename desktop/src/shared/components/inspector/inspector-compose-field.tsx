import type { ReactNode } from 'react'

import { cn } from '@/shared/lib/utils'

export function InspectorComposeField(p: {
  htmlFor?: string
  label: string
  children: ReactNode
  hint?: string
  error?: string
  className?: string
  contentClassName?: string
}) {
  return (
    <div className={cn('flex flex-col gap-2', p.className)}>
      <label htmlFor={p.htmlFor} className="text-xs leading-4 font-medium">
        {p.label}
      </label>
      <div className={cn('text-sm', p.contentClassName)}>{p.children}</div>
      {p.hint && <p className="text-muted-foreground text-xs leading-4">{p.hint}</p>}
      {p.error && <p className="text-destructive text-xs leading-4">{p.error}</p>}
    </div>
  )
}
