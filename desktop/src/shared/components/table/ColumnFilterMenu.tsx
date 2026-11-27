import type { ReactNode } from 'react'

import {
  type AnyPierreColumn,
  type AnyPierreTable,
  ColumnHeaderColorMenuItems,
  ColumnHeaderLayoutMenuItems,
  ColumnHeaderOptionsTrigger
} from '@/shared/components/table/column-header-options-menu'
import {
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger
} from '@/shared/components/ui/dropdown-menu'
import { Input } from '@/shared/components/ui/input'

export interface ColumnFilterMenuProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  column?: AnyPierreColumn
  table?: AnyPierreTable
  columnLabel: string
  menuLabel?: string
  compact?: boolean
  highlighted: boolean
  badgeCount: number
  lockedColumnIds?: ReadonlySet<string>
  enableFacets: boolean
  search: string
  onSearchChange: (value: string) => void
  inputClassName?: string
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

export function ColumnFilterMenu({
  open,
  onOpenChange,
  column,
  table,
  columnLabel,
  menuLabel,
  compact = false,
  highlighted,
  badgeCount,
  lockedColumnIds,
  enableFacets,
  search,
  onSearchChange,
  inputClassName,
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
}: ColumnFilterMenuProps) {
  return (
    <DropdownMenu open={open} onOpenChange={onOpenChange} modal={false}>
      <DropdownMenuTrigger
        render={
          <ColumnHeaderOptionsTrigger
            columnLabel={columnLabel}
            compact={compact}
            highlighted={highlighted}
            badgeCount={badgeCount}
          />
        }
      />
      <DropdownMenuContent align="end" className="w-auto min-w-56">
        <DropdownMenuGroup>
          <DropdownMenuLabel>{menuLabel ?? columnLabel}</DropdownMenuLabel>
        </DropdownMenuGroup>
        {column && table ? (
          <>
            <DropdownMenuSeparator />
            <ColumnHeaderLayoutMenuItems
              column={column}
              table={table}
              lockedColumnIds={lockedColumnIds}
            />
          </>
        ) : null}
        {enableFacets ? (
          <>
            <DropdownMenuSeparator />
            <div className="px-1.5 py-1">
              <Input
                className={inputClassName}
                value={search}
                onChange={(e) => onSearchChange(e.target.value)}
                placeholder="Rechercher…"
                aria-label="Rechercher une valeur"
                onKeyDown={(e) => e.stopPropagation()}
              />
            </div>
            {searchHint ? (
              <p className="text-muted-foreground px-2 py-1.5 text-xs">{searchHint}</p>
            ) : null}
            {showColorize ? (
              <>
                <DropdownMenuSeparator />
                <ColumnHeaderColorMenuItems
                  colorizeLabel={colorizeLabel}
                  colorizing={colorizing}
                  onColorize={onColorize}
                  onDecolorize={onDecolorize}
                />
              </>
            ) : null}
            <DropdownMenuSeparator />
            <DropdownMenuGroup>
              <DropdownMenuItem disabled={displayedValues.length === 0} onClick={onSelectAll}>
                Tout sélectionner
              </DropdownMenuItem>
              <DropdownMenuItem onClick={onClear}>Tout effacer</DropdownMenuItem>
            </DropdownMenuGroup>
            <DropdownMenuSeparator />
            <DropdownMenuGroup>
              {loading ? (
                <DropdownMenuItem disabled>Chargement…</DropdownMenuItem>
              ) : !showValueList ? null : displayedValues.length === 0 ? (
                <DropdownMenuItem disabled>{emptyListMessage}</DropdownMenuItem>
              ) : (
                displayedValues.map((value) => (
                  <DropdownMenuCheckboxItem
                    key={value || '__empty__'}
                    checked={selectedSet.has(value)}
                    onCheckedChange={() => onToggleValue(value)}
                  >
                    {renderValueLabel(value)}
                  </DropdownMenuCheckboxItem>
                ))
              )}
            </DropdownMenuGroup>
          </>
        ) : null}
      </DropdownMenuContent>
    </DropdownMenu>
  )
}
