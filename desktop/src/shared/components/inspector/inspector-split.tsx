import type { ReactNode, Ref } from 'react'

import { cn } from '@/shared/lib/utils'

const SCROLL_CLASS =
  'min-h-0 min-w-0 overflow-y-auto overscroll-contain scrollbar-none outline-none focus:outline-none focus-visible:ring-0'

export function InspectorPresentPane({
  ref,
  children
}: {
  children: ReactNode
  ref?: Ref<HTMLDivElement>
}) {
  return (
    <div
      ref={ref}
      tabIndex={-1}
      data-inspector-pane="present"
      className={cn(SCROLL_CLASS, 'w-80 shrink-0')}
    >
      {children}
    </div>
  )
}

export function InspectorHistoryPane({
  ref,
  ...p
}: {
  children: ReactNode
  header?: ReactNode
  ref?: Ref<HTMLDivElement>
  bodyClassName?: string
  canvas?: boolean
}) {
  return (
    <section
      aria-label="Historique"
      data-inspector-pane="history"
      className="border-border bg-background flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden rounded-md border"
    >
      {p.header && (
        <div className="border-border/60 bg-background flex h-10 shrink-0 items-center border-b px-3">
          <div className="min-w-0 flex-1">{p.header}</div>
        </div>
      )}
      <div
        ref={ref}
        tabIndex={-1}
        data-timeline-canvas={(p.canvas ?? true) ? '' : undefined}
        className={cn(SCROLL_CLASS, 'flex-1', p.bodyClassName ?? 'px-5 py-4')}
      >
        {p.children}
      </div>
    </section>
  )
}

export function InspectorSplit({
  leftRef,
  rightRef,
  ...p
}: {
  left: ReactNode
  right: ReactNode
  rightHeader?: ReactNode
  leftRef?: Ref<HTMLDivElement>
  rightRef?: Ref<HTMLDivElement>
  className?: string
  rightClassName?: string
  rightCanvas?: boolean
}) {
  return (
    <div className={cn('bg-background flex min-h-0 min-w-0 flex-1 gap-4 p-4', p.className)}>
      <InspectorPresentPane ref={leftRef}>{p.left}</InspectorPresentPane>
      <InspectorHistoryPane
        ref={rightRef}
        header={p.rightHeader}
        canvas={p.rightCanvas}
        bodyClassName={p.rightClassName}
      >
        {p.right}
      </InspectorHistoryPane>
    </div>
  )
}
