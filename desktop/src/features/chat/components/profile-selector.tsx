import type { ChatBoot } from '@pierre/shared/chat'
import { ChevronDown } from 'lucide-react'

import * as Menu from '@/shared/components/ui/dropdown-menu'
import { InputGroupButton } from '@/shared/components/ui/input-group'

export function ProfileSelector(p: {
  configs: ChatBoot['displayableConfigs']
  activeId: string
  agentName: string
  onSelect: (id: string) => void
  disabled?: boolean
}) {
  const active = p.configs.find((c) => c.id === p.activeId) ?? p.configs[0]
  if (!active) return null
  return (
    <Menu.DropdownMenu>
      <Menu.DropdownMenuTrigger
        render={
          <InputGroupButton
            type="button"
            variant="ghost"
            size="sm"
            tone="muted"
            className="max-w-40"
            aria-label={`Profil de ${p.agentName}`}
            disabled={p.disabled}
          />
        }
      >
        <span className="truncate">{active.display}</span>
        <ChevronDown data-icon="inline-end" />
      </Menu.DropdownMenuTrigger>
      <Menu.DropdownMenuContent align="start" className="w-max min-w-36">
        <Menu.DropdownMenuGroup>
          <Menu.DropdownMenuRadioGroup
            value={active.id}
            onValueChange={(next: unknown) => {
              if (typeof next === 'string' && next !== active.id) p.onSelect(next)
            }}
          >
            {p.configs.map((c) => (
              <Menu.DropdownMenuRadioItem key={c.id} value={c.id} closeOnClick>
                {c.display}
              </Menu.DropdownMenuRadioItem>
            ))}
          </Menu.DropdownMenuRadioGroup>
        </Menu.DropdownMenuGroup>
      </Menu.DropdownMenuContent>
    </Menu.DropdownMenu>
  )
}
