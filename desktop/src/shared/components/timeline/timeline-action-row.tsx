import type { LucideIcon } from 'lucide-react'
import type { ReactNode } from 'react'

import { Button } from '@/shared/components/ui/button'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuTrigger
} from '@/shared/components/ui/dropdown-menu'

type TimelineActionRowProps = { icon: LucideIcon; label: string } & (
  | { onClick: () => void; trigger?: never; emphasis?: 'primary' | 'outline' }
  | { onClick?: never; trigger: ReactNode; emphasis?: never }
)

function Label({ icon: Icon, label }: { icon: LucideIcon; label: string }) {
  return (
    <>
      <Icon data-icon="inline-start" className="size-4" aria-hidden />
      <span className="truncate" title={label}>
        {label}
      </span>
    </>
  )
}

export function TimelineActionRow(p: TimelineActionRowProps) {
  return (
    <li className="w-full max-w-full">
      {'trigger' in p ? (
        p.trigger
      ) : (
        <Button
          type="button"
          variant={p.emphasis === 'primary' ? 'default' : 'action-outline'}
          size="action"
          onClick={p.onClick}
        >
          <Label icon={p.icon} label={p.label} />
        </Button>
      )}
    </li>
  )
}

export function TimelineActionMenuRow(p: { icon: LucideIcon; label: string; children: ReactNode }) {
  return (
    <TimelineActionRow
      icon={p.icon}
      label={p.label}
      trigger={
        <DropdownMenu>
          <DropdownMenuTrigger
            render={<Button type="button" variant="action-outline" size="action" />}
          >
            <Label icon={p.icon} label={p.label} />
          </DropdownMenuTrigger>
          <DropdownMenuContent align="start" className="max-w-80 min-w-64">
            {p.children}
          </DropdownMenuContent>
        </DropdownMenu>
      }
    />
  )
}
