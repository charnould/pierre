import type { Column, Header, Table } from '@tanstack/react-table'
import {
  ArrowDown,
  ArrowLeft,
  ArrowRight,
  ArrowUp,
  Check,
  Eraser,
  EyeOff,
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

import type { PierreTableFeatures } from './table-features'

/** Loose column/table refs — TanStack v9 Column/Table are invariant in TData. */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export type AnyPierreColumn = Column<PierreTableFeatures, any>
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export type AnyPierreTable = Table<PierreTableFeatures, any>
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export type AnyPierreHeader = Header<PierreTableFeatures, any, unknown>

function groupColumnIds(
  table: AnyPierreTable,
  column: AnyPierreColumn,
  lockedColumnIds?: ReadonlySet<string>
): string[] {
  const pinned = column.getIsPinned()
  return table
    .getVisibleLeafColumns()
    .filter((entry) => entry.getIsPinned() === pinned && !lockedColumnIds?.has(entry.id))
    .map((entry) => entry.id)
}

function moveColumn(
  table: AnyPierreTable,
  column: AnyPierreColumn,
  direction: -1 | 1,
  lockedColumnIds?: ReadonlySet<string>
) {
  const group = groupColumnIds(table, column, lockedColumnIds)
  const index = group.indexOf(column.id)
  const neighbour = group[index + direction]
  if (index === -1 || !neighbour) return

  if (column.getIsPinned() === 'start') {
    table.setColumnPinning((prev) => {
      const start = [...(prev.start ?? [])]
      const from = start.indexOf(column.id)
      const to = start.indexOf(neighbour)
      if (from === -1 || to === -1) return prev
      start[from] = neighbour
      start[to] = column.id
      return { ...prev, start }
    })
    return
  }

  table.setColumnOrder((order) => {
    const next = [...order]
    const from = next.indexOf(column.id)
    const to = next.indexOf(neighbour)
    if (from === -1 || to === -1) return order
    next[from] = neighbour
    next[to] = column.id
    return next
  })
}

export type ColumnHeaderPopoverProps = {
  open: boolean
  onOpenChange: (open: boolean) => void
  column?: AnyPierreColumn
  table?: AnyPierreTable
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

export function ColumnHeaderPopover({
  open,
  onOpenChange,
  column,
  table,
  columnLabel,
  lockedColumnIds,
  badgeCount,
  enableFacets,
  search,
  onSearchChange,
  searchHint,
  showColorize,
  colorizeLabel,
  colorizing,
  onColorize,
  onDecolorize,
  loading = false,
  showValueList,
  displayedValues,
  selectedSet,
  emptyListMessage = 'Aucune valeur',
  onSelectAll,
  onClear,
  onToggleValue,
  renderValueLabel
}: ColumnHeaderPopoverProps) {
  const sorted = column?.getIsSorted() ?? false
  const pinned = column?.getIsPinned() === 'start'
  const isLocked = column ? Boolean(lockedColumnIds?.has(column.id)) : true
  const canPin = Boolean(column && !isLocked && column.getCanPin())
  const canSort = Boolean(column?.getCanSort())
  const canHide = Boolean(column?.getCanHide())
  const movableGroup = column && table ? groupColumnIds(table, column, lockedColumnIds) : []
  const position = column ? movableGroup.indexOf(column.id) : -1
  const canMoveLeft = position > 0
  const canMoveRight = position !== -1 && position < movableGroup.length - 1
  const hasFilter = badgeCount > 0

  return (
    <Popover open={open} onOpenChange={onOpenChange}>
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
          {pinned ? <Pin aria-hidden className="text-muted-foreground size-3 shrink-0" /> : null}
          {sorted === 'asc' ? (
            <ArrowUp aria-hidden className="text-foreground size-3 shrink-0" />
          ) : sorted === 'desc' ? (
            <ArrowDown aria-hidden className="text-foreground size-3 shrink-0" />
          ) : null}
          {hasFilter ? (
            <span aria-hidden className="bg-primary size-1.5 shrink-0 rounded-full" />
          ) : null}
        </span>
      </PopoverTrigger>

      <PopoverContent align="start" className="w-64 gap-0 rounded-lg p-0 shadow-md">
        <div className="border-border/60 flex items-center justify-between gap-2 border-b px-2.5 py-2">
          <span className="text-muted-foreground min-w-0 truncate font-mono text-xs font-medium">
            {columnLabel}
          </span>
          {hasFilter ? (
            <span className="text-primary shrink-0 text-xs font-medium tabular-nums">
              {badgeCount} filtre{badgeCount > 1 ? 's' : ''}
            </span>
          ) : null}
        </div>

        {column && table ? (
          <div className="flex flex-col gap-0.5 p-1">
            {canSort ? (
              <>
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  className="w-full justify-start"
                  onClick={() => {
                    column.toggleSorting(false)
                    onOpenChange(false)
                  }}
                >
                  <ArrowUp data-icon="inline-start" />
                  Trier croissant
                  {sorted === 'asc' ? <Check className="ms-auto" /> : null}
                </Button>
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  className="w-full justify-start"
                  onClick={() => {
                    column.toggleSorting(true)
                    onOpenChange(false)
                  }}
                >
                  <ArrowDown data-icon="inline-start" />
                  Trier décroissant
                  {sorted === 'desc' ? <Check className="ms-auto" /> : null}
                </Button>
                {sorted !== false ? (
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    className="w-full justify-start"
                    onClick={() => {
                      column.clearSorting()
                      onOpenChange(false)
                    }}
                  >
                    <X data-icon="inline-start" />
                    Retirer le tri
                  </Button>
                ) : null}
              </>
            ) : null}

            {canPin ? (
              <Button
                type="button"
                variant="ghost"
                size="sm"
                className="w-full justify-start"
                onClick={() => {
                  column.pin(pinned ? false : 'start')
                  onOpenChange(false)
                }}
              >
                {pinned ? (
                  <>
                    <PinOff data-icon="inline-start" />
                    Détacher la colonne
                  </>
                ) : (
                  <>
                    <Pin data-icon="inline-start" />
                    Épingler à gauche
                  </>
                )}
              </Button>
            ) : null}

            {canMoveLeft || canMoveRight ? (
              <div className="grid grid-cols-2 gap-1">
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  disabled={!canMoveLeft}
                  className="w-full justify-start"
                  onClick={() => moveColumn(table, column, -1, lockedColumnIds)}
                >
                  <ArrowLeft data-icon="inline-start" />
                  Gauche
                </Button>
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  disabled={!canMoveRight}
                  className="w-full justify-start"
                  onClick={() => moveColumn(table, column, 1, lockedColumnIds)}
                >
                  <ArrowRight data-icon="inline-start" />
                  Droite
                </Button>
              </div>
            ) : null}

            {showColorize ? (
              <>
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  disabled={colorizing}
                  className="w-full justify-start"
                  onClick={() => onColorize()}
                >
                  <Palette data-icon="inline-start" />
                  {colorizing ? 'Colorisation…' : colorizeLabel}
                </Button>
                {onDecolorize ? (
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    className="w-full justify-start"
                    onClick={() => onDecolorize()}
                  >
                    <Eraser data-icon="inline-start" />
                    {columnDecolorizeButtonLabel()}
                  </Button>
                ) : null}
              </>
            ) : null}

            {canHide ? (
              <Button
                type="button"
                variant="ghost"
                size="sm"
                className="w-full justify-start"
                onClick={() => {
                  column.toggleVisibility(false)
                  onOpenChange(false)
                }}
              >
                <EyeOff data-icon="inline-start" />
                Masquer la colonne
              </Button>
            ) : null}
          </div>
        ) : null}

        {enableFacets ? (
          <>
            <Separator />
            <div className="p-2 pb-1">
              <Input
                value={search}
                onChange={(event) => onSearchChange(event.target.value)}
                placeholder="Filtrer les valeurs…"
                aria-label="Rechercher une valeur"
                onKeyDown={(event) => event.stopPropagation()}
              />
            </div>
            {searchHint ? (
              <p className="text-muted-foreground px-2.5 py-1.5 text-xs leading-4">{searchHint}</p>
            ) : null}
            <Command shouldFilter={false} className="rounded-none! bg-transparent p-0 shadow-none">
              <CommandList className="max-h-52">
                <CommandGroup>
                  {loading ? (
                    <div className="text-muted-foreground px-2 py-1.5 text-xs leading-4">
                      Chargement…
                    </div>
                  ) : !showValueList ? null : displayedValues.length === 0 ? (
                    <div className="text-muted-foreground px-2 py-1.5 text-xs leading-4">
                      {emptyListMessage}
                    </div>
                  ) : (
                    displayedValues.map((value) => (
                      <CommandItem
                        key={value || '__empty__'}
                        value={value || '__empty__'}
                        data-checked={selectedSet.has(value)}
                        onSelect={() => onToggleValue(value)}
                      >
                        <span className="min-w-0 flex-1 truncate">{renderValueLabel(value)}</span>
                      </CommandItem>
                    ))
                  )}
                </CommandGroup>
              </CommandList>
            </Command>
            <Separator />
            <div className="flex items-center justify-between gap-1 p-1.5">
              <Button
                type="button"
                variant="ghost"
                size="xs"
                disabled={displayedValues.length === 0}
                onClick={onSelectAll}
              >
                Tout sélectionner
              </Button>
              <Button
                type="button"
                variant="ghost"
                size="xs"
                disabled={badgeCount === 0}
                onClick={onClear}
              >
                Effacer
              </Button>
            </div>
          </>
        ) : null}
      </PopoverContent>
    </Popover>
  )
}
