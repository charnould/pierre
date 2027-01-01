import { Columns3 } from 'lucide-react'
import { useState } from 'react'

import { Button } from '@/shared/components/ui/button'
import { Command, CommandGroup, CommandItem, CommandList } from '@/shared/components/ui/command'
import { Input } from '@/shared/components/ui/input'
import { Popover, PopoverContent, PopoverTrigger } from '@/shared/components/ui/popover'

export function ColumnVisibilityPopover(p: {
  columnIds: readonly string[]
  isVisible: (columnId: string) => boolean
  onToggle: (columnId: string, visible: boolean) => void
}) {
  const [open, setOpen] = useState(false)
  const [search, setSearch] = useState('')
  const q = search.trim().toLowerCase()
  const filtered = q ? p.columnIds.filter((id) => id.toLowerCase().includes(q)) : p.columnIds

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
      <PopoverContent align="end" flush className="w-60">
        <div className="p-2 pb-1">
          <Input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Rechercher une colonne…"
            aria-label="Rechercher une colonne"
          />
        </div>
        <Command shouldFilter={false} embedded>
          <CommandList className="max-h-64">
            <CommandGroup>
              {filtered.length === 0 ? (
                <div className="text-muted-foreground px-2 py-1.5 text-xs leading-4">
                  Aucune colonne
                </div>
              ) : (
                filtered.map((columnId) => {
                  const visible = p.isVisible(columnId)
                  return (
                    <CommandItem
                      key={columnId}
                      value={columnId}
                      data-checked={visible}
                      onSelect={() => p.onToggle(columnId, !visible)}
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
