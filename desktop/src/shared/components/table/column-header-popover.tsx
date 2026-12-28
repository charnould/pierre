import type { ColumnPinningState, Updater } from '@tanstack/react-table'
import {
  ArrowDown,
  ArrowLeft,
  ArrowRight,
  ArrowUp,
  Check,
  Eraser,
  EyeOff,
  type LucideIcon,
  Palette,
  Pin,
  PinOff,
  X
} from 'lucide-react'
import type { ReactNode } from 'react'

import { Button } from '@/shared/components/ui/button'
import { Command, CommandGroup, CommandItem, CommandList } from '@/shared/components/ui/command'
import { Input } from '@/shared/components/ui/input'
import { Popover, PopoverContent, PopoverTrigger } from '@/shared/components/ui/popover'
import { Separator } from '@/shared/components/ui/separator'
import { columnDecolorizeButtonLabel } from '@/shared/lib/ui-settings/column-value-palette'

export type PierreTableColumn = {
  id: string
  getIsSorted: () => false | 'asc' | 'desc'
  getIsPinned: () => false | 'start' | 'end'
  getCanSort: () => boolean
  toggleSorting: (desc?: boolean) => void
  clearSorting: () => void
  getCanPin: () => boolean
  pin: (position: false | 'start' | 'end') => void
  getCanHide: () => boolean
  toggleVisibility: (value?: boolean) => void
}

export type PierreTableInstance = {
  getVisibleLeafColumns: () => ReadonlyArray<{
    id: string
    getIsPinned: () => false | 'start' | 'end'
  }>
  setColumnPinning: (updater: Updater<ColumnPinningState>) => void
  setColumnOrder: (updater: Updater<string[]>) => void
}

export type PierreTableHeader = {
  column: {
    getCanResize: () => boolean
    getIsResizing: () => boolean
  }
  getResizeHandler: () => (event: unknown) => void
}

function swapIn(list: readonly string[], a: string, b: string) {
  const [from, to] = [list.indexOf(a), list.indexOf(b)]
  if (from === -1 || to === -1) return null
  const next = [...list]
  ;[next[from], next[to]] = [b, a]
  return next
}

function groupColumnIds(
  t: PierreTableInstance,
  col: PierreTableColumn,
  locked?: ReadonlySet<string>
) {
  return t
    .getVisibleLeafColumns()
    .filter((c) => c.getIsPinned() === col.getIsPinned() && !locked?.has(c.id))
    .map((c) => c.id)
}

function moveColumn(
  table: PierreTableInstance,
  col: PierreTableColumn,
  dir: -1 | 1,
  locked?: ReadonlySet<string>
) {
  const group = groupColumnIds(table, col, locked)
  const neighbour = group[group.indexOf(col.id) + dir]
  if (!neighbour) return
  if (col.getIsPinned() === 'start') {
    table.setColumnPinning((prev) => {
      const start = swapIn(prev.start ?? [], col.id, neighbour)
      return start ? { ...prev, start } : prev
    })
  } else {
    table.setColumnOrder((order) => swapIn(order, col.id, neighbour) ?? order)
  }
}

export type ColumnHeaderPopoverProps = {
  open: boolean
  onOpenChange: (open: boolean) => void
  column?: PierreTableColumn
  table?: PierreTableInstance
  columnLabel: string
  lockedColumnIds?: ReadonlySet<string>
  badgeCount: number
  enableFacets: boolean
  search: string
  onSearchChange: (value: string) => void
  searchHint?: string | null
  showColorize: boolean
  colorizeLabel: string
  colorizing: boolean
  onColorize: () => void
  onDecolorize?: () => void
  loading?: boolean
  showValueList: boolean
  displayedValues: string[]
  selectedSet: ReadonlySet<string>
  emptyListMessage?: string
  onSelectAll: () => void
  onClear: () => void
  onToggleValue: (value: string) => void
  renderValueLabel: (value: string) => ReactNode
}

export function ColumnHeaderPopover(p: ColumnHeaderPopoverProps) {
  const { column: col, table, lockedColumnIds: locked, badgeCount, columnLabel } = p
  const sorted = col?.getIsSorted() ?? false
  const pinned = col?.getIsPinned() === 'start'
  const movable = col && table ? groupColumnIds(table, col, locked) : []
  const pos = col ? movable.indexOf(col.id) : -1
  const [canLeft, canRight] = [pos > 0, pos !== -1 && pos < movable.length - 1]
  const hasFilter = badgeCount > 0
  const emptyText = p.loading
    ? 'Chargement…'
    : p.showValueList && !p.displayedValues.length
      ? (p.emptyListMessage ?? 'Aucune valeur')
      : null
  function close(fn: () => void) {
    return () => {
      fn()
      p.onOpenChange(false)
    }
  }
  function act(
    Icon: LucideIcon,
    label: string,
    onClick: () => void,
    checked?: boolean,
    disabled?: boolean
  ) {
    return (
      <Button
        type="button"
        variant="ghost"
        size="sm"
        disabled={disabled}
        className="w-full justify-start"
        onClick={onClick}
      >
        <Icon data-icon="inline-start" />
        {label}
        {checked && <Check className="ms-auto" />}
      </Button>
    )
  }

  return (
    <Popover open={p.open} onOpenChange={p.onOpenChange}>
      <PopoverTrigger
        aria-label={
          hasFilter
            ? `${columnLabel} — ${badgeCount} valeur${badgeCount > 1 ? 's' : ''} filtrée${badgeCount > 1 ? 's' : ''}`
            : columnLabel
        }
        className="flex h-full w-full min-w-0 items-center"
      >
        <span className="hover:text-foreground flex min-w-0 flex-1 items-center gap-1.5 text-left transition-colors">
          <span className="min-w-0 flex-1 truncate" title={columnLabel}>
            {columnLabel}
          </span>
          {pinned && <Pin aria-hidden className="text-muted-foreground size-3 shrink-0" />}
          {sorted === 'asc' && <ArrowUp aria-hidden className="text-foreground size-3 shrink-0" />}
          {sorted === 'desc' && (
            <ArrowDown aria-hidden className="text-foreground size-3 shrink-0" />
          )}
          {hasFilter && <span aria-hidden className="bg-primary size-1.5 shrink-0 rounded-full" />}
        </span>
      </PopoverTrigger>

      <PopoverContent align="start" flush className="w-64">
        <div className="border-border/60 flex items-center justify-between gap-2 border-b px-2.5 py-2">
          <span className="text-muted-foreground min-w-0 truncate font-mono text-xs font-medium">
            {columnLabel}
          </span>
          {hasFilter && (
            <span className="text-primary shrink-0 text-xs font-medium tabular-nums">
              {badgeCount} filtre{badgeCount > 1 ? 's' : ''}
            </span>
          )}
        </div>

        {col && table && (
          <div className="flex flex-col gap-0.5 p-1">
            {col.getCanSort() && (
              <>
                {act(
                  ArrowUp,
                  'Trier croissant',
                  close(() => col.toggleSorting(false)),
                  sorted === 'asc'
                )}
                {act(
                  ArrowDown,
                  'Trier décroissant',
                  close(() => col.toggleSorting(true)),
                  sorted === 'desc'
                )}
                {sorted !== false &&
                  act(
                    X,
                    'Retirer le tri',
                    close(() => col.clearSorting())
                  )}
              </>
            )}
            {!locked?.has(col.id) &&
              col.getCanPin() &&
              act(
                pinned ? PinOff : Pin,
                pinned ? 'Détacher la colonne' : 'Épingler à gauche',
                close(() => col.pin(pinned ? false : 'start'))
              )}
            {(canLeft || canRight) && (
              <div className="grid grid-cols-2 gap-1">
                {act(
                  ArrowLeft,
                  'Gauche',
                  () => moveColumn(table, col, -1, locked),
                  false,
                  !canLeft
                )}
                {act(
                  ArrowRight,
                  'Droite',
                  () => moveColumn(table, col, 1, locked),
                  false,
                  !canRight
                )}
              </div>
            )}
            {p.showColorize && (
              <>
                {act(
                  Palette,
                  p.colorizing ? 'Colorisation…' : p.colorizeLabel,
                  p.onColorize,
                  false,
                  p.colorizing
                )}
                {p.onDecolorize && act(Eraser, columnDecolorizeButtonLabel(), p.onDecolorize)}
              </>
            )}
            {col.getCanHide() &&
              act(
                EyeOff,
                'Masquer la colonne',
                close(() => col.toggleVisibility(false))
              )}
          </div>
        )}

        {p.enableFacets && (
          <>
            <Separator />
            <div className="p-2 pb-1">
              <Input
                value={p.search}
                onChange={(e) => p.onSearchChange(e.target.value)}
                placeholder="Filtrer les valeurs…"
                aria-label="Rechercher une valeur"
                onKeyDown={(e) => e.stopPropagation()}
              />
            </div>
            {p.searchHint && (
              <p className="text-muted-foreground px-2.5 py-1.5 text-xs leading-4">
                {p.searchHint}
              </p>
            )}
            <Command shouldFilter={false} embedded>
              <CommandList className="max-h-52">
                <CommandGroup>
                  {emptyText ? (
                    <div className="text-muted-foreground px-2 py-1.5 text-xs leading-4">
                      {emptyText}
                    </div>
                  ) : p.showValueList ? (
                    p.displayedValues.map((value) => (
                      <CommandItem
                        key={value || '__empty__'}
                        value={value || '__empty__'}
                        data-checked={p.selectedSet.has(value)}
                        onSelect={() => p.onToggleValue(value)}
                      >
                        <span className="min-w-0 flex-1 truncate">{p.renderValueLabel(value)}</span>
                      </CommandItem>
                    ))
                  ) : null}
                </CommandGroup>
              </CommandList>
            </Command>
            <Separator />
            <div className="flex items-center justify-between gap-1 p-1.5">
              <Button
                type="button"
                variant="ghost"
                size="xs"
                disabled={!p.displayedValues.length}
                onClick={p.onSelectAll}
              >
                Tout sélectionner
              </Button>
              <Button
                type="button"
                variant="ghost"
                size="xs"
                disabled={!hasFilter}
                onClick={p.onClear}
              >
                Effacer
              </Button>
            </div>
          </>
        )}
      </PopoverContent>
    </Popover>
  )
}
