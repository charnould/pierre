import type { ReactNode } from 'react'

import { SelectGroup, SelectItem } from '@/shared/components/ui/select'

export type SelectOption<T extends string | null = string | null> = {
  label: ReactNode
  value: T
  disabled?: boolean
  description?: string
}

export function SelectItems<T extends string | null>({
  items
}: {
  items: readonly SelectOption<T>[]
}) {
  return (
    <SelectGroup>
      {items.map((item) => (
        <SelectItem
          key={item.value ?? 'none'}
          value={item.value}
          disabled={item.disabled}
          description={item.description}
        >
          {item.label}
        </SelectItem>
      ))}
    </SelectGroup>
  )
}
