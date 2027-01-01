import type { ReactNode } from 'react'

import { FieldLabel } from '@/shared/components/ui/field'
import {
  Item,
  ItemActions,
  ItemContent,
  ItemDescription,
  ItemMedia,
  ItemTitle
} from '@/shared/components/ui/item'
import { cn } from '@/shared/lib/utils'

export function ChoiceTile(p: {
  htmlFor: string
  icon?: ReactNode
  title: ReactNode
  caption?: ReactNode
  signal: ReactNode
  selected: boolean
  disabled?: boolean
}) {
  return (
    <Item
      variant="outline"
      size="sm"
      data-selected={p.selected || undefined}
      data-disabled={p.disabled || undefined}
      aria-disabled={p.disabled || undefined}
      render={<FieldLabel htmlFor={p.htmlFor} />}
      className={cn('items-start', !p.disabled && 'cursor-pointer')}
    >
      {p.icon ? <ItemMedia variant="icon">{p.icon}</ItemMedia> : null}
      <ItemContent className="min-w-0">
        <ItemTitle className="max-w-full">{p.title}</ItemTitle>
        {p.caption ? <ItemDescription>{p.caption}</ItemDescription> : null}
      </ItemContent>
      <ItemActions className="[&_svg:not([class*='size-'])]:size-4">{p.signal}</ItemActions>
    </Item>
  )
}
