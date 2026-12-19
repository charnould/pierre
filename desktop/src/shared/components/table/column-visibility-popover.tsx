import { Columns3 } from 'lucide-react'
import { useMemo, useState } from 'react'

import { Button } from '@/shared/components/ui/button'
import { Command, CommandGroup, CommandItem, CommandList } from '@/shared/components/ui/command'
import { Input } from '@/shared/components/ui/input'
import { Popover, PopoverContent, PopoverTrigger } from '@/shared/components/ui/popover'

type ColumnVisibilityPopoverProps = {
  columnIds: readonly string[]
  isVisible: (columnId: string) => boolean
  onToggle: (columnId: string, visible: boolean) => void
}

export function ColumnVisibilityPopover({
  columnIds,
  isVisible,
  onToggle
}: ColumnVisibilityPopoverProps) {
  const [open, setOpen] = useState(false)
  const [search, setSearch] = useState('')

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase()
    if (!q) return columnIds
    return columnIds.filter((id) => id.toLowerCase().includes(q))
  }, [columnIds, search])

  return (
    <Popover
      open={open}
      onOpenChange={(next) => {
        setOpen(next)
        if (!next) setSearch('')
      }}
    >
      <PopoverTrigger render={<Button type="button" variant="outline" size="sm" />}>
        <Columns3 data-icon="inline-start" />
        Colonnes
      </PopoverTrigger>
      <PopoverContent align="end" className="w-60 gap-0 rounded-lg p-0 shadow-md">
        <div className="p-2 pb-1">
          <Input
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            placeholder="Rechercher une colonne…"
            aria-label="Rechercher une colonne"
          />
        </div>
        <Command shouldFilter={false} className="rounded-none! bg-transparent p-0 shadow-none">
          <CommandList className="max-h-64">
            <CommandGroup>
              {filtered.length === 0 ? (
                <div className="text-muted-foreground px-2 py-1.5 text-xs leading-4">
                  Aucune colonne
                </div>
              ) : (
                filtered.map((columnId) => {
                  const visible = isVisible(columnId)
                  return (
                    <CommandItem
                      key={columnId}
                      value={columnId}
                      data-checked={visible}
                      onSelect={() => onToggle(columnId, !visible)}
                    >
                      <span className="min-w-0 flex-1 truncate font-mono text-xs">{columnId}</span>
                    </CommandItem>
                  )
                })
              )}
            </CommandGroup>
          </CommandList>
        </Command>
      </PopoverContent>
    </Popover>
  )
}
