import { Plus, Trash2 } from 'lucide-react'
import { type ChangeEvent, type ReactNode, useState } from 'react'
import { fr } from 'react-day-picker/locale'

import { Button } from '@/shared/components/ui/button'
import { Calendar } from '@/shared/components/ui/calendar'
import { Card, CardAction, CardContent, CardHeader, CardTitle } from '@/shared/components/ui/card'
import {
  Combobox,
  ComboboxChip,
  ComboboxChips,
  ComboboxChipsInput,
  ComboboxContent,
  ComboboxEmpty,
  ComboboxItem,
  ComboboxList,
  ComboboxValue,
  useComboboxAnchor
} from '@/shared/components/ui/combobox'
import { parseLocalIsoDate, toLocalIsoDate } from '@/shared/components/ui/date-picker'
import {
  Field,
  FieldContent,
  FieldDescription,
  FieldGroup,
  FieldLabel,
  FieldLegend,
  FieldSet
} from '@/shared/components/ui/field'
import { InputGroup, InputGroupAddon, InputGroupInput } from '@/shared/components/ui/input-group'
import { Popover, PopoverContent, PopoverTrigger } from '@/shared/components/ui/popover'
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectTrigger,
  SelectValue
} from '@/shared/components/ui/select'
import { Switch } from '@/shared/components/ui/switch'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/shared/components/ui/tooltip'
import { cn } from '@/shared/lib/utils'

const euroNumberFormat = new Intl.NumberFormat('fr-FR', {
  minimumFractionDigits: 2,
  maximumFractionDigits: 2
})

const frenchDate = new Intl.DateTimeFormat('fr-FR', {
  day: '2-digit',
  month: '2-digit',
  year: 'numeric'
})

export function bindNullableText(value: string | null, onChange: (value: string | null) => void) {
  return {
    value: value ?? '',
    onChange: (event: ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => {
      onChange(event.target.value === '' ? null : event.target.value)
    }
  }
}

function useNumberDraft(
  value: number | null,
  onChange: (value: number | null) => void,
  parse: (text: string) => number | null,
  display: (value: number) => string
) {
  const [draft, setDraft] = useState<string | null>(null)
  return {
    text: draft ?? (value == null ? '' : display(value)),
    change: (text: string) => {
      setDraft(text)
      onChange(parse(text))
    },
    commit: () => setDraft(null)
  }
}

function parseEuros(text: string, signed = false): number | null {
  const cleaned = text.replace(/\s/g, '').replace(',', '.')
  if (cleaned === '' || cleaned === '.' || cleaned === '-' || cleaned === '-.') return null
  if (!(signed ? /^-?\d+\.?\d*$/ : /^\d+\.?\d*$/).test(cleaned)) return null
  const amount = Number(cleaned)
  return Number.isFinite(amount) ? amount : null
}

export function FormSection({
  id,
  title,
  invalid = false,
  action,
  children
}: {
  id: string
  title: string
  invalid?: boolean
  action?: ReactNode
  children: ReactNode
}) {
  return (
    <section aria-labelledby={id}>
      <Card data-invalid={invalid ? '' : undefined}>
        <CardHeader>
          <CardTitle id={id}>{title}</CardTitle>
          {action ? <CardAction>{action}</CardAction> : null}
        </CardHeader>
        {children ? (
          <CardContent>
            <div className="flex flex-col gap-6">{children}</div>
          </CardContent>
        ) : null}
      </Card>
    </section>
  )
}

export function FieldRows({ children }: { children: ReactNode }) {
  return <FieldGroup variant="rows">{children}</FieldGroup>
}

export function FieldRow({
  title,
  description,
  htmlFor,
  titleId,
  wide = false,
  children
}: {
  title?: string
  description?: string
  htmlFor?: string
  titleId?: string
  wide?: boolean
  children: ReactNode
}) {
  return (
    <Field orientation={wide ? 'wide' : 'horizontal'}>
      <FieldContent>
        {title ? (
          <FieldLabel htmlFor={htmlFor} id={titleId}>
            {title}
          </FieldLabel>
        ) : null}
        {description ? <FieldDescription>{description}</FieldDescription> : null}
      </FieldContent>
      {children}
    </Field>
  )
}

const DATE_PLACEHOLDER = '00/00/0000'

export function DateField({
  id,
  value,
  onChange,
  label,
  className,
  captionLayout = 'label',
  disabled
}: {
  id?: string
  value: string | null
  onChange: (value: string | null) => void
  label?: string
  className?: string
  captionLayout?: 'label' | 'dropdown'
  disabled?: (date: Date) => boolean
}) {
  const [year] = useState(() => new Date().getFullYear())
  const dropdown = captionLayout === 'dropdown'
  const selected = value ? parseLocalIsoDate(value) : undefined
  return (
    <Popover>
      <PopoverTrigger
        id={id}
        render={
          <Button
            variant="outline"
            aria-label={label}
            data-slot="date-field"
            className={cn('w-fit justify-self-end', className)}
          />
        }
      >
        <span className="inline-grid text-center tabular-nums">
          <span className="invisible col-start-1 row-start-1" aria-hidden>
            {DATE_PLACEHOLDER}
          </span>
          <span className={cn('col-start-1 row-start-1', !selected && 'text-muted-foreground')}>
            {selected ? frenchDate.format(selected) : DATE_PLACEHOLDER}
          </span>
        </span>
      </PopoverTrigger>
      <PopoverContent align="end" className="w-auto p-0">
        <Calendar
          locale={fr}
          mode="single"
          captionLayout={captionLayout}
          reverseYears={dropdown ? true : undefined}
          startMonth={dropdown ? new Date(year - 100, 0) : undefined}
          endMonth={dropdown ? new Date(year + 10, 11) : undefined}
          selected={selected}
          defaultMonth={selected}
          disabled={disabled}
          onSelect={(date) => onChange(date ? toLocalIsoDate(date) : null)}
        />
      </PopoverContent>
    </Popover>
  )
}

export function EuroInput({
  id,
  label,
  value,
  signed = false,
  disabled = false,
  className,
  onChange = () => {}
}: {
  id?: string
  label?: string
  value: number | null
  signed?: boolean
  disabled?: boolean
  className?: string
  onChange?: (value: number | null) => void
}) {
  const draft = useNumberDraft(
    value,
    onChange,
    (text) => parseEuros(text, signed),
    (amount) => euroNumberFormat.format(amount)
  )
  const fill = className?.split(/\s+/).includes('w-full')
  return (
    <InputGroup className={cn('w-fit max-w-full justify-self-end', className)}>
      <InputGroupInput
        id={id}
        className={fill ? 'min-w-0 flex-1' : 'field-sizing-content w-auto flex-none'}
        placeholder="0,00"
        inputMode="decimal"
        aria-label={label}
        disabled={disabled}
        value={draft.text}
        onChange={(event) => draft.change(event.target.value)}
        onBlur={draft.commit}
      />
      <InputGroupAddon align="inline-end">€</InputGroupAddon>
    </InputGroup>
  )
}

export function StringSelect({
  id,
  value,
  onValueChange,
  options,
  placeholder = 'Choisir',
  className,
  ariaLabel
}: {
  id: string
  value: string | null
  onValueChange: (value: string | null) => void
  options: readonly string[]
  placeholder?: string
  className?: string
  ariaLabel?: string
}) {
  return (
    <Select
      value={value}
      onValueChange={(next) => onValueChange(typeof next === 'string' ? next : null)}
      items={Object.fromEntries(options.map((item) => [item, item]))}
    >
      <SelectTrigger
        id={id}
        aria-label={ariaLabel}
        className={cn('w-fit max-w-full justify-self-end', className)}
      >
        <SelectValue placeholder={placeholder} />
      </SelectTrigger>
      <SelectContent alignItemWithTrigger={false} className="w-max">
        <SelectGroup>
          {options.map((item) => (
            <SelectItem key={item} value={item}>
              {item}
            </SelectItem>
          ))}
        </SelectGroup>
      </SelectContent>
    </Select>
  )
}

export function formatIsoDate(iso: string): string {
  const [year, month, day] = iso.split('-')
  return year && month && day ? `${day}/${month}/${year}` : iso
}

export function CodeSelect<T extends string>({
  id,
  label,
  value,
  onValueChange,
  options,
  className
}: {
  id?: string
  label: string
  value: T | null
  onValueChange: (value: T | null) => void
  options: readonly (readonly [T, string] | readonly [T, string, string])[]
  className?: string
}) {
  return (
    <Select
      value={value}
      onValueChange={(next) => onValueChange(typeof next === 'string' ? next : null)}
      items={Object.fromEntries(options.map(([code, text]) => [code, text]))}
    >
      <SelectTrigger
        id={id}
        aria-label={label}
        className={cn('w-fit max-w-full justify-self-end', className)}
      >
        <SelectValue placeholder={label} />
      </SelectTrigger>
      <SelectContent alignItemWithTrigger={false} className="w-max">
        <SelectGroup>
          {options.map(([code, text, detail]) => (
            <SelectItem key={code} value={code} description={detail}>
              {text}
            </SelectItem>
          ))}
        </SelectGroup>
      </SelectContent>
    </Select>
  )
}

export function SwitchRow({
  id,
  title,
  description,
  checked,
  controls,
  onCheckedChange
}: {
  id: string
  title: string
  description: string
  checked: boolean
  controls?: string
  onCheckedChange: (checked: boolean) => void
}) {
  return (
    <FieldRow wide title={title} description={description} htmlFor={id}>
      <Switch
        id={id}
        checked={checked}
        aria-controls={controls}
        aria-expanded={controls ? checked : undefined}
        onCheckedChange={(next) => onCheckedChange(next === true)}
      />
    </FieldRow>
  )
}

export function ConditionalFields({
  id,
  label,
  children
}: {
  id: string
  label: string
  children: ReactNode
}) {
  return (
    <FieldGroup id={id} role="group" aria-label={label} variant="detail" data-conditional-detail>
      {children}
    </FieldGroup>
  )
}

export function MultiSelectChips({
  inputId,
  labelledBy,
  ariaLabel,
  placeholder,
  empty,
  items,
  value,
  onValueChange,
  query,
  onQueryChange,
  chipLabel = (item) => item,
  optionLabel
}: {
  inputId?: string
  labelledBy?: string
  ariaLabel?: string
  placeholder: string
  empty: string
  items: readonly string[]
  value: readonly string[]
  onValueChange: (value: string[]) => void
  query: string
  onQueryChange: (query: string) => void
  chipLabel?: (item: string) => string
  optionLabel?: (item: string) => string
}) {
  const anchor = useComboboxAnchor()
  const menuLabel = optionLabel ?? chipLabel
  const widest = [placeholder, ...items.map((item) => menuLabel(item))].reduce(
    (best, text) => (text.length > best.length ? text : best),
    ''
  )

  return (
    <Combobox
      multiple
      items={[...items]}
      value={[...value]}
      inputValue={query}
      onInputValueChange={onQueryChange}
      onValueChange={(next) => {
        onValueChange([...next])
        onQueryChange('')
      }}
    >
      <div className="inline-grid max-w-full justify-self-end">
        <span
          className="invisible col-start-1 row-start-1 pr-9 pl-2.5 text-sm whitespace-nowrap"
          aria-hidden
        >
          {widest}
        </span>
        <ComboboxChips ref={anchor} className="col-start-1 row-start-1 min-w-full">
          <ComboboxValue>
            {(selected: string[]) => (
              <>
                {selected.map((item) => (
                  <ComboboxChip key={item}>{chipLabel(item)}</ComboboxChip>
                ))}
                <ComboboxChipsInput
                  id={inputId}
                  className="field-sizing-content w-auto flex-none"
                  aria-labelledby={labelledBy}
                  aria-label={ariaLabel}
                  placeholder={selected.length ? '' : placeholder}
                />
              </>
            )}
          </ComboboxValue>
        </ComboboxChips>
      </div>
      <ComboboxContent anchor={anchor}>
        <ComboboxEmpty>{empty}</ComboboxEmpty>
        <ComboboxList>
          {(item: string) => (
            <ComboboxItem key={item} className="whitespace-nowrap" value={item}>
              {menuLabel(item)}
            </ComboboxItem>
          )}
        </ComboboxList>
      </ComboboxContent>
    </Combobox>
  )
}

export function CreatableChips({
  inputId,
  labelledBy,
  ariaLabel,
  placeholder,
  empty,
  suggestions,
  value,
  onValueChange
}: {
  inputId?: string
  labelledBy?: string
  ariaLabel?: string
  placeholder: string
  empty: string
  suggestions: readonly string[]
  value: readonly string[]
  onValueChange: (value: string[]) => void
}) {
  const [catalog, setCatalog] = useState<string[]>(() => {
    const items: string[] = []
    const seen = new Set<string>()
    for (const item of [...suggestions, ...value]) {
      const key = item.toLocaleLowerCase()
      if (seen.has(key)) continue
      seen.add(key)
      items.push(item)
    }
    return items
  })
  const [query, setQuery] = useState('')
  const typed = query.trim()
  const known = catalog.some((item) => item.toLocaleLowerCase() === typed.toLocaleLowerCase())
  const items = typed && !known ? [...catalog, typed] : catalog

  return (
    <MultiSelectChips
      inputId={inputId}
      labelledBy={labelledBy}
      ariaLabel={ariaLabel}
      placeholder={placeholder}
      empty={empty}
      items={items}
      value={value}
      query={query}
      onQueryChange={setQuery}
      optionLabel={(item) => (catalog.includes(item) ? item : `Ajouter « ${item} »`)}
      onValueChange={(next) => {
        setCatalog((current) => {
          const extra = next.filter(
            (item) =>
              !current.some((existing) => existing.toLocaleLowerCase() === item.toLocaleLowerCase())
          )
          return extra.length ? [...current, ...extra] : current
        })
        onValueChange(next)
      }}
    />
  )
}

export function RemoveButton({
  label,
  onClick,
  disabled = false
}: {
  label: string
  onClick: () => void
  disabled?: boolean
}) {
  return (
    <Tooltip>
      <TooltipTrigger
        render={
          <Button
            type="button"
            variant="ghost"
            size="icon"
            aria-label={label}
            disabled={disabled}
            onClick={onClick}
          />
        }
      >
        <Trash2 />
      </TooltipTrigger>
      <TooltipContent>{label}</TooltipContent>
    </Tooltip>
  )
}

export function AddButton({
  id,
  children,
  className,
  disabled,
  onClick
}: {
  id?: string
  children: string
  className?: string
  disabled?: boolean
  onClick: () => void
}) {
  return (
    <Button
      id={id}
      type="button"
      variant="outline"
      className={cn('w-fit', className)}
      disabled={disabled}
      onClick={onClick}
    >
      <Plus data-icon="inline-start" />
      {children}
    </Button>
  )
}

export function TableFieldSet({
  addId,
  title,
  description,
  action = 'Ajouter',
  onAdd,
  children
}: {
  addId?: string
  title: string
  description: string
  action?: string
  onAdd: () => void
  children: ReactNode
}) {
  return (
    <FieldSet>
      <FieldLegend variant="label">{title}</FieldLegend>
      <FieldDescription>{description}</FieldDescription>
      {children}
      <AddButton id={addId} className="ms-2" onClick={onAdd}>
        {action}
      </AddButton>
    </FieldSet>
  )
}
