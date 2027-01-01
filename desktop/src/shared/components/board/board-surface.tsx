import {
  ArrowDownUp,
  FilterX,
  FolderInput,
  type LucideIcon,
  RefreshCw,
  Sparkles,
  Tag,
  X
} from 'lucide-react'
import { type ComponentProps, type ReactNode, type RefObject, useRef } from 'react'

import type { CaseBulkAction } from '@/shared/components/board/case-bulk-action-dialog'
import { ColumnVisibilityPopover } from '@/shared/components/table/column-visibility-popover'
import { Button } from '@/shared/components/ui/button'
import { Separator } from '@/shared/components/ui/separator'
import { Tabs, TabsList, TabsTrigger } from '@/shared/components/ui/tabs'

export type BoardTabItem = { id: string; label: string; count?: number }

export function BoardCanvas(p: {
  tabs?: readonly BoardTabItem[]
  activeTab?: string
  onTabChange?: (tabId: string) => void
  actions?: ReactNode
  selectionDock?: ReactNode
  children: (scrollRef: RefObject<HTMLDivElement | null>) => ReactNode
}) {
  const scrollRef = useRef<HTMLDivElement>(null)
  return (
    <div className="relative flex min-h-0 min-w-0 flex-1 flex-col">
      <div className="flex h-10 shrink-0 items-center justify-between gap-4 border-b px-4">
        <div className="flex min-w-0 flex-1 scrollbar-none items-center overflow-x-auto">
          {p.tabs?.length && p.activeTab && p.onTabChange ? (
            <Tabs value={p.activeTab} onValueChange={p.onTabChange}>
              <TabsList variant="pill">
                {p.tabs.map((tab) => (
                  <TabsTrigger key={tab.id} value={tab.id}>
                    <span>{tab.label}</span>
                    {tab.count !== undefined && (
                      <span className="text-muted-foreground text-xs font-normal tabular-nums">
                        {tab.count}
                      </span>
                    )}
                  </TabsTrigger>
                ))}
              </TabsList>
            </Tabs>
          ) : null}
        </div>
        {p.actions && <div className="flex shrink-0 items-center gap-1.5">{p.actions}</div>}
      </div>
      <div ref={scrollRef} className="flex min-h-0 w-full min-w-0 flex-1 flex-col overflow-hidden">
        {p.children(scrollRef)}
      </div>
      {p.selectionDock && (
        <div className="pointer-events-none absolute inset-x-0 bottom-4 z-30 flex justify-center px-4">
          {p.selectionDock}
        </div>
      )}
    </div>
  )
}

export function SelectionDockButton({
  className,
  ...props
}: Omit<ComponentProps<typeof Button>, 'variant' | 'size'>) {
  return <Button type="button" variant="inverted" size="sm" className={className} {...props} />
}

export function FloatingSelectionDock(p: {
  label: string
  disabled?: boolean
  onClear: () => void
  children: ReactNode
}) {
  return (
    <div
      data-board-selection-dock=""
      role="region"
      aria-label="Actions sur la sélection"
      className="bg-foreground text-background shadow-float pointer-events-auto flex h-10 items-center gap-1 rounded-xl px-2"
    >
      <span className="ps-1.5 text-xs font-medium tabular-nums" aria-live="polite">
        {p.label}
      </span>
      <Button
        type="button"
        variant="inverted"
        size="icon-xs"
        data-muted="true"
        disabled={p.disabled}
        aria-label="Désélectionner"
        onClick={p.onClear}
      >
        <X />
      </Button>
      <div className="mx-1 flex h-4 items-stretch opacity-25">
        <Separator orientation="vertical" />
      </div>
      {p.children}
    </div>
  )
}

export function BoardSelectionDock(p: {
  count: number
  noun: 'dossier' | 'réclamation' | 'lot'
  phaseLabel?: string
  disabled: boolean
  onClear: () => void
  onSelectAction: (kind: CaseBulkAction['kind']) => void
}) {
  const s = p.count > 1 ? 's' : ''
  const label = `${p.count} ${p.noun}${s} sélectionné${p.noun === 'réclamation' ? 'e' : ''}${s}`
  const items: Array<readonly [CaseBulkAction['kind'], LucideIcon, string]> = [
    ...(p.phaseLabel ? ([['phase', FolderInput, p.phaseLabel]] as const) : []),
    ['tag', Tag, 'Tags'],
    ['pierre', Sparkles, 'Demander pour chaque dossier']
  ]
  return (
    <FloatingSelectionDock label={label} disabled={p.disabled} onClear={p.onClear}>
      {items.map(([kind, Icon, text]) => (
        <SelectionDockButton
          key={kind}
          disabled={p.disabled}
          onClick={() => p.onSelectAction(kind)}
        >
          <Icon data-icon="inline-start" />
          {text}
        </SelectionDockButton>
      ))}
    </FloatingSelectionDock>
  )
}

export function BoardToolbarActions(p: {
  summary?: ReactNode
  hasActiveFilters?: boolean
  onClearFilters?: () => void
  hasActiveSorting?: boolean
  onClearSorting?: () => void
  columnIds?: readonly string[]
  isColumnVisible?: (columnId: string) => boolean
  onToggleColumn?: (columnId: string, visible: boolean) => void
  loading?: boolean
  onRefresh: () => void
  children?: ReactNode
}) {
  return (
    <>
      {p.summary}
      {p.hasActiveFilters && p.onClearFilters && (
        <Button type="button" variant="outline" size="sm" onClick={p.onClearFilters}>
          <FilterX data-icon="inline-start" />
          Effacer les filtres
        </Button>
      )}
      {p.hasActiveSorting && p.onClearSorting && (
        <Button type="button" variant="outline" size="sm" onClick={p.onClearSorting}>
          <ArrowDownUp data-icon="inline-start" />
          Effacer les tris
        </Button>
      )}
      {p.columnIds && p.isColumnVisible && p.onToggleColumn && (
        <ColumnVisibilityPopover
          columnIds={p.columnIds}
          isVisible={p.isColumnVisible}
          onToggle={p.onToggleColumn}
        />
      )}
      <Button type="button" variant="outline" size="sm" disabled={p.loading} onClick={p.onRefresh}>
        <RefreshCw data-icon="inline-start" className={p.loading ? 'animate-spin' : undefined} />
        Actualiser
      </Button>
      {p.children}
    </>
  )
}

export function BoardStatusLine(p: { children: ReactNode; alert?: boolean }) {
  return (
    <p
      className="text-muted-foreground px-4 py-4 text-sm leading-5"
      role={p.alert ? 'alert' : 'status'}
    >
      {p.children}
    </p>
  )
}
