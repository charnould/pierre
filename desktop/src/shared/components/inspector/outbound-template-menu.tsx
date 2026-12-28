import type { ModuleMessage } from '@pierre/shared/module-messages'
import { Fragment } from 'react'

import {
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator
} from '@/shared/components/ui/dropdown-menu'

export function OutboundTemplateMenuItems({
  messages,
  isDisabled,
  onSelect
}: {
  messages: readonly ModuleMessage[]
  isDisabled?: (message: ModuleMessage) => boolean
  onSelect: (message: ModuleMessage) => void
}) {
  const groups = new Map<string, ModuleMessage[]>()
  for (const message of messages) {
    const list = groups.get(message.group) ?? []
    list.push(message)
    groups.set(message.group, list)
  }

  return [...groups.entries()].map(([group, entries], groupIndex) => (
    <Fragment key={group}>
      {groupIndex > 0 ? <DropdownMenuSeparator /> : null}
      <DropdownMenuGroup>
        <DropdownMenuLabel>{group}</DropdownMenuLabel>
        {entries.map((message) => (
          <DropdownMenuItem
            key={`${message.group}:${message.label}`}
            disabled={isDisabled?.(message)}
            onClick={() => onSelect(message)}
          >
            {message.label}
          </DropdownMenuItem>
        ))}
      </DropdownMenuGroup>
    </Fragment>
  ))
}
