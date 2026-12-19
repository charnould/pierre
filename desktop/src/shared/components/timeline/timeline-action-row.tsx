import type { LucideIcon } from 'lucide-react'
import type { ReactNode } from 'react'

import { Button } from '@/shared/components/ui/button'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuTrigger
} from '@/shared/components/ui/dropdown-menu'

const TIMELINE_ACTION_BUTTON_CLASS =
  'w-full max-w-full justify-start gap-2 rounded-md border-border/60 px-3 text-start has-data-[icon=inline-end]:pr-3 has-data-[icon=inline-start]:pl-3 [&_svg]:text-muted-foreground'

const TIMELINE_ACTION_PRIMARY_CLASS =
  'w-full max-w-full justify-start gap-2 rounded-md px-3 text-start has-data-[icon=inline-end]:pr-3 has-data-[icon=inline-start]:pl-3'

type CommonProps = {
  icon: LucideIcon
  label: string
}

type TimelineActionRowProps = CommonProps &
  (
    | {
        onClick: () => void
        trigger?: never
        emphasis?: 'primary' | 'outline'
      }
    | {
        onClick?: never
        /** Remplace le bouton (ex. DrawerTrigger pour drawer imbriqué). */
        trigger: ReactNode
        emphasis?: never
      }
  )

export function TimelineActionRow(props: TimelineActionRowProps) {
  const { icon: Icon, label } = props
  const hasTrigger = 'trigger' in props
  const control = hasTrigger ? (
    props.trigger
  ) : (
    <Button
      type="button"
      variant={props.emphasis === 'primary' ? 'default' : (props.emphasis ?? 'outline')}
      className={
        props.emphasis === 'primary' ? TIMELINE_ACTION_PRIMARY_CLASS : TIMELINE_ACTION_BUTTON_CLASS
      }
      onClick={props.onClick}
    >
      <Icon data-icon="inline-start" className="size-4" aria-hidden />
      <span className="truncate" title={label}>
        {label}
      </span>
    </Button>
  )

  return <li className="w-full max-w-full">{control}</li>
}

export function TimelineActionMenuRow({
  icon: Icon,
  label,
  children
}: {
  icon: LucideIcon
  label: string
  children: ReactNode
}) {
  return (
    <TimelineActionRow
      icon={Icon}
      label={label}
      trigger={
        <DropdownMenu>
          <DropdownMenuTrigger
            render={
              <Button type="button" variant="outline" className={TIMELINE_ACTION_BUTTON_CLASS} />
            }
          >
            <Icon data-icon="inline-start" className="size-4" aria-hidden />
            <span className="truncate" title={label}>
              {label}
            </span>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="start" className="max-w-80 min-w-64">
            {children}
          </DropdownMenuContent>
        </DropdownMenu>
      }
    />
  )
}
