import { ArrowDownUp, FilterX, FolderInput, RefreshCw, Sparkles, Tag, X } from 'lucide-react'
import { type ComponentProps, type ReactNode, type RefObject, useRef } from 'react'

import type { CaseBulkAction } from '@/shared/components/board/case-bulk-action-dialog'
import { ColumnVisibilityPopover } from '@/shared/components/table/column-visibility-popover'
import { Button } from '@/shared/components/ui/button'
import { Separator } from '@/shared/components/ui/separator'
import { Tabs, TabsList, TabsTrigger } from '@/shared/components/ui/tabs'
import { cn } from '@/shared/lib/utils'

export type BoardTabItem = {
  id: string
  label: string
  count?: number
}

export function BoardCanvas({
  tabs,
  activeTab,
  onTabChange,
  actions,
  selectionDock,
  children
}: {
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
          {tabs && tabs.length > 0 && activeTab && onTabChange ? (
            <Tabs value={activeTab} onValueChange={onTabChange}>
              <TabsList variant="pill">
                {tabs.map((tab) => (
                  <TabsTrigger key={tab.id} value={tab.id}>
                    <span>{tab.label}</span>
                    {tab.count !== undefined ? (
                      <span className="text-muted-foreground text-xs font-normal tabular-nums">
                        {tab.count}
                      </span>
                    ) : null}
                  </TabsTrigger>
                ))}
              </TabsList>
            </Tabs>
          ) : null}
        </div>
        {actions ? <div className="flex shrink-0 items-center gap-1.5">{actions}</div> : null}
      </div>

      <div ref={scrollRef} className="flex min-h-0 w-full min-w-0 flex-1 flex-col overflow-hidden">
        {children(scrollRef)}
      </div>

      {selectionDock ? (
        <div className="pointer-events-none absolute inset-x-0 bottom-4 z-30 flex justify-center px-4">
          {selectionDock}
        </div>
      ) : null}
    </div>
  )
}

export function SelectionDockButton({
  className,
  ...props
}: Omit<ComponentProps<typeof Button>, 'variant' | 'size'>) {
  return (
    <Button
      type="button"
      variant="ghost"
      size="sm"
      className={cn('text-background hover:bg-background/15 hover:text-background', className)}
      {...props}
    />
  )
}

export function FloatingSelectionDock({
  label,
  disabled,
  onClear,
  children
}: {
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
      className="bg-foreground text-background pointer-events-auto flex h-10 items-center gap-1 rounded-xl px-2 shadow-md"
    >
      <span className="ps-1.5 text-xs font-medium tabular-nums" aria-live="polite">
        {label}
      </span>
      <Button
        type="button"
        variant="ghost"
        size="icon-xs"
        disabled={disabled}
        aria-label="Désélectionner"
        className="text-background/70 hover:bg-background/15 hover:text-background"
        onClick={onClear}
      >
        <X />
      </Button>
      <div className="mx-1 flex h-4 items-stretch opacity-25">
        <Separator orientation="vertical" />
      </div>
      {children}
    </div>
  )
}

export function BoardSelectionDock({
  count,
  noun,
  phaseLabel,
  disabled,
  onClear,
  onSelectAction
}: {
  count: number
  noun: 'dossier' | 'réclamation' | 'lot'
  phaseLabel?: string
  disabled: boolean
  onClear: () => void
  onSelectAction: (kind: CaseBulkAction['kind']) => void
}) {
  const plural = count > 1
  const label = `${count} ${noun}${plural ? 's' : ''} sélectionné${noun === 'réclamation' ? (plural ? 'es' : 'e') : plural ? 's' : ''}`

  return (
    <FloatingSelectionDock label={label} disabled={disabled} onClear={onClear}>
      {phaseLabel ? (
        <SelectionDockButton disabled={disabled} onClick={() => onSelectAction('phase')}>
          <FolderInput data-icon="inline-start" />
          {phaseLabel}
        </SelectionDockButton>
      ) : null}
      <SelectionDockButton disabled={disabled} onClick={() => onSelectAction('tag')}>
        <Tag data-icon="inline-start" />
        Tags
      </SelectionDockButton>
      <SelectionDockButton disabled={disabled} onClick={() => onSelectAction('pierre')}>
        <Sparkles data-icon="inline-start" />
        Demander à Pierre
      </SelectionDockButton>
    </FloatingSelectionDock>
  )
}

export function BoardToolbarActions({
  summary,
  hasActiveFilters,
  onClearFilters,
  hasActiveSorting,
  onClearSorting,
  columnIds,
  isColumnVisible,
  onToggleColumn,
  loading,
  onRefresh,
  children
}: {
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
      {summary}
      {hasActiveFilters && onClearFilters ? (
        <Button type="button" variant="outline" size="sm" onClick={onClearFilters}>
          <FilterX data-icon="inline-start" />
          Effacer les filtres
        </Button>
      ) : null}
      {hasActiveSorting && onClearSorting ? (
        <Button type="button" variant="outline" size="sm" onClick={onClearSorting}>
          <ArrowDownUp data-icon="inline-start" />
          Effacer les tris
        </Button>
      ) : null}
      {columnIds && isColumnVisible && onToggleColumn ? (
        <ColumnVisibilityPopover
          columnIds={columnIds}
          isVisible={isColumnVisible}
          onToggle={onToggleColumn}
        />
      ) : null}
      <Button type="button" variant="outline" size="sm" disabled={loading} onClick={onRefresh}>
        <RefreshCw data-icon="inline-start" className={loading ? 'animate-spin' : undefined} />
        Actualiser
      </Button>
      {children}
    </>
  )
}

export function BoardStatusLine({
  children,
  alert = false
}: {
  children: ReactNode
  alert?: boolean
}) {
  return (
    <p
      className="text-muted-foreground px-4 py-4 text-sm leading-5"
      role={alert ? 'alert' : 'status'}
    >
      {children}
    </p>
  )
}
