import { ArrowDown, ArrowUp, Check, Copy, Trash2 } from 'lucide-react'
import { type ComponentProps, type ReactNode, useState } from 'react'

import { SelectItems, type SelectOption } from '@/shared/components/select-items'
import { Button } from '@/shared/components/ui/button'
import { Checkbox } from '@/shared/components/ui/checkbox'
import {
  InputGroup,
  InputGroupAddon,
  InputGroupButton,
  InputGroupInput
} from '@/shared/components/ui/input-group'
import { Select, SelectContent, SelectTrigger, SelectValue } from '@/shared/components/ui/select'
import { toast } from '@/shared/components/ui/toast'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/shared/components/ui/tooltip'

export async function copyToClipboard(text: string, toastTitle?: string): Promise<boolean> {
  try {
    if (window.api?.writeClipboard) await window.api.writeClipboard(text)
    else await navigator.clipboard.writeText(text)
    if (toastTitle) toast.add({ title: toastTitle, type: 'success' })
    return true
  } catch {
    toast.add({ title: 'Copie impossible', type: 'error' })
    return false
  }
}

export function SelectField<V extends string>({
  id,
  value,
  items,
  disabled,
  placeholder,
  size = 'default',
  className = 'w-full',
  onValueChange
}: {
  id?: string
  value: V
  items: readonly SelectOption[]
  disabled?: boolean
  placeholder?: string
  size?: 'sm' | 'default'
  className?: string
  onValueChange: (value: V) => void
}) {
  return (
    <Select
      items={items}
      value={value}
      disabled={disabled}
      onValueChange={(next) => {
        if (typeof next === 'string') onValueChange(next)
      }}
    >
      <SelectTrigger id={id} size={size} className={className}>
        <SelectValue placeholder={placeholder} />
      </SelectTrigger>
      <SelectContent align="start">
        <SelectItems items={[...items]} />
      </SelectContent>
    </Select>
  )
}

export function CheckboxGroupField<V extends string>({
  options,
  selected,
  disabled,
  columnsClass = 'grid-cols-1 sm:grid-cols-2',
  onChange
}: {
  options: readonly { value: V; label: string }[]
  selected: readonly V[]
  disabled?: boolean
  columnsClass?: string
  onChange: (next: V[]) => void
}) {
  const set = new Set(selected)
  return (
    <div className={`grid gap-2 ${columnsClass}`}>
      {options.map((opt) => (
        <label key={opt.value} className="flex items-center gap-2 text-sm leading-5">
          <Checkbox
            checked={set.has(opt.value)}
            disabled={disabled}
            onCheckedChange={(checked) =>
              onChange(
                checked ? [...selected, opt.value] : selected.filter((item) => item !== opt.value)
              )
            }
          />
          <span className="min-w-0 truncate">{opt.label}</span>
        </label>
      ))}
    </div>
  )
}

export function CopyableInput({
  id,
  value,
  ariaLabel,
  copyLabel = 'Copier',
  toastTitle = 'Copié'
}: {
  id?: string
  value: string
  ariaLabel?: string
  copyLabel?: string
  toastTitle?: string
}) {
  const [copied, setCopied] = useState(false)
  return (
    <InputGroup>
      <InputGroupInput id={id} readOnly value={value} aria-label={ariaLabel} />
      <InputGroupAddon align="inline-end">
        <InputGroupButton
          type="button"
          size="icon-xs"
          variant="ghost"
          aria-label={copied ? 'Copié' : copyLabel}
          onClick={() =>
            void copyToClipboard(value, toastTitle).then((ok) => {
              if (!ok) return
              setCopied(true)
              window.setTimeout(() => setCopied(false), 1800)
            })
          }
        >
          {copied ? <Check /> : <Copy />}
        </InputGroupButton>
      </InputGroupAddon>
    </InputGroup>
  )
}

export function IconTooltipButton({
  label,
  tooltip = label,
  variant = 'ghost',
  size = 'icon-sm',
  children,
  ...props
}: Omit<ComponentProps<typeof Button>, 'children'> & {
  label: string
  tooltip?: string
  children: ReactNode
}) {
  return (
    <Tooltip>
      <TooltipTrigger
        render={
          <Button type="button" variant={variant} size={size} aria-label={label} {...props} />
        }
      >
        {children}
      </TooltipTrigger>
      <TooltipContent>{tooltip}</TooltipContent>
    </Tooltip>
  )
}

export function ReorderButtons({
  index,
  total,
  disabled,
  onMoveUp,
  onMoveDown,
  onDelete,
  deleteLabel = 'Supprimer'
}: {
  index: number
  total: number
  disabled?: boolean
  onMoveUp: () => void
  onMoveDown: () => void
  onDelete?: () => void
  deleteLabel?: string
}) {
  return (
    <div className="flex items-center gap-0.5">
      <IconTooltipButton
        label="Monter"
        size="icon-xs"
        disabled={disabled || index === 0}
        onClick={onMoveUp}
      >
        <ArrowUp />
      </IconTooltipButton>
      <IconTooltipButton
        label="Descendre"
        size="icon-xs"
        disabled={disabled || index >= total - 1}
        onClick={onMoveDown}
      >
        <ArrowDown />
      </IconTooltipButton>
      {onDelete ? (
        <IconTooltipButton
          label={deleteLabel}
          size="icon-xs"
          disabled={disabled}
          onClick={onDelete}
        >
          <Trash2 />
        </IconTooltipButton>
      ) : null}
    </div>
  )
}
