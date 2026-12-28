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
import { Input } from '@/shared/components/ui/input'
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
import {
  Table,
  TableBody,
  TableCaption,
  TableCell,
  TableHead,
  TableHeader,
  TableRow
} from '@/shared/components/ui/table'
import { Textarea } from '@/shared/components/ui/textarea'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/shared/components/ui/tooltip'
import { formatFrenchDate } from '@/shared/lib/format-fr'
import { cn } from '@/shared/lib/utils'

export { formatFrenchDate as formatIsoDate }

const euroFormat = new Intl.NumberFormat('fr-FR', {
  minimumFractionDigits: 2,
  maximumFractionDigits: 2
})
const DATE_PLACEHOLDER = '00/00/0000'
function dedupe(xs: readonly string[]) {
  return xs.filter(
    (x, i) => xs.findIndex((y) => y.toLocaleLowerCase() === x.toLocaleLowerCase()) === i
  )
}

type RowMeta = { id: string; title: string; description?: string }
export type SelectOption<T extends string> = T | readonly [T, string] | readonly [T, string, string]
export type TableColumn =
  | string
  | {
      header?: ReactNode
      colClass?: string
      center?: boolean
      srOnly?: boolean
    }

export function bindNullableText(value: string | null, onChange: (v: string | null) => void) {
  return {
    value: value ?? '',
    onChange: (e: ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) =>
      onChange(e.target.value || null)
  }
}

function parseEuros(text: string, signed = false) {
  const s = text.replace(/\s/g, '').replace(',', '.')
  const n = (signed ? /^-?\d+\.?\d*$/ : /^\d+\.?\d*$/).test(s) ? Number(s) : Number.NaN
  return Number.isFinite(n) ? n : null
}

export function FormSection(p: {
  id: string
  title: string
  invalid?: boolean
  action?: ReactNode
  children: ReactNode
}) {
  return (
    <section aria-labelledby={p.id}>
      <Card data-invalid={p.invalid ? '' : undefined}>
        <CardHeader>
          <CardTitle id={p.id}>{p.title}</CardTitle>
          {p.action ? <CardAction>{p.action}</CardAction> : null}
        </CardHeader>
        {p.children ? (
          <CardContent>
            <div className="flex flex-col gap-6">{p.children}</div>
          </CardContent>
        ) : null}
      </Card>
    </section>
  )
}

export function FieldRows(p: { children: ReactNode }) {
  return <FieldGroup variant="rows">{p.children}</FieldGroup>
}

export function FieldRow(p: {
  title?: string
  description?: string
  htmlFor?: string
  titleId?: string
  wide?: boolean
  children: ReactNode
}) {
  return (
    <Field orientation={p.wide ? 'wide' : 'horizontal'}>
      <FieldContent>
        {p.title ? (
          <FieldLabel htmlFor={p.htmlFor} id={p.titleId}>
            {p.title}
          </FieldLabel>
        ) : null}
        {p.description ? <FieldDescription>{p.description}</FieldDescription> : null}
      </FieldContent>
      {p.children}
    </Field>
  )
}

export function DateField(p: {
  id?: string
  value: string | null
  onChange: (value: string | null) => void
  label?: string
  className?: string
  captionLayout?: 'label' | 'dropdown'
  disabled?: (date: Date) => boolean
}) {
  const [year] = useState(() => new Date().getFullYear())
  const layout = p.captionLayout ?? 'label'
  const dropdown = layout === 'dropdown'
  const selected = p.value ? parseLocalIsoDate(p.value) : undefined
  return (
    <Popover>
      <PopoverTrigger
        id={p.id}
        render={
          <Button
            variant="outline"
            aria-label={p.label}
            data-slot="date-field"
            className={cn('w-fit justify-self-end', p.className)}
          />
        }
      >
        <span className="inline-grid text-center tabular-nums">
          <span className="invisible col-start-1 row-start-1" aria-hidden>
            {DATE_PLACEHOLDER}
          </span>
          <span className={cn('col-start-1 row-start-1', !selected && 'text-muted-foreground')}>
            {selected ? formatFrenchDate(p.value) : DATE_PLACEHOLDER}
          </span>
        </span>
      </PopoverTrigger>
      <PopoverContent align="end" flush className="w-auto">
        <Calendar
          locale={fr}
          mode="single"
          captionLayout={layout}
          reverseYears={dropdown || undefined}
          startMonth={dropdown ? new Date(year - 100, 0) : undefined}
          endMonth={dropdown ? new Date(year + 10, 11) : undefined}
          selected={selected}
          defaultMonth={selected}
          disabled={p.disabled}
          onSelect={(d) => p.onChange(d ? toLocalIsoDate(d) : null)}
        />
      </PopoverContent>
    </Popover>
  )
}

export function EuroInput(p: {
  id?: string
  label?: string
  value: number | null
  signed?: boolean
  disabled?: boolean
  className?: string
  onChange?: (value: number | null) => void
}) {
  const [draft, setDraft] = useState<string | null>(null)
  const fill = p.className?.split(/\s+/).includes('w-full')
  return (
    <InputGroup className={cn('w-fit max-w-full justify-self-end', p.className)}>
      <InputGroupInput
        id={p.id}
        className={fill ? 'min-w-0 flex-1' : 'field-sizing-content w-auto flex-none'}
        placeholder="0,00"
        inputMode="decimal"
        aria-label={p.label}
        disabled={p.disabled}
        value={draft ?? (p.value == null ? '' : euroFormat.format(p.value))}
        onChange={(e) => {
          setDraft(e.target.value)
          p.onChange?.(parseEuros(e.target.value, p.signed))
        }}
        onBlur={() => setDraft(null)}
      />
      <InputGroupAddon align="inline-end">€</InputGroupAddon>
    </InputGroup>
  )
}

export function CodeSelect<T extends string>(p: {
  id?: string
  label: string
  placeholder?: string
  value: T | null
  onValueChange: (value: T | null) => void
  options: readonly SelectOption<T>[]
  className?: string
}) {
  const items = p.options.map((o): readonly [T, string, string?] =>
    typeof o === 'string' ? [o, o] : o
  )
  return (
    <Select
      value={p.value}
      onValueChange={(n) => p.onValueChange(typeof n === 'string' ? n : null)}
      items={Object.fromEntries(items.map(([c, t]) => [c, t]))}
    >
      <SelectTrigger
        id={p.id}
        aria-label={p.label}
        className={cn('w-fit max-w-full justify-self-end', p.className)}
      >
        <SelectValue placeholder={p.placeholder ?? p.label} />
      </SelectTrigger>
      <SelectContent alignItemWithTrigger={false} className="w-max">
        <SelectGroup>
          {items.map(([code, text, detail]) => (
            <SelectItem key={code} value={code} description={detail}>
              {text}
            </SelectItem>
          ))}
        </SelectGroup>
      </SelectContent>
    </Select>
  )
}

export function SwitchRow(
  p: RowMeta & {
    checked: boolean
    controls?: string
    onCheckedChange: (checked: boolean) => void
  }
) {
  return (
    <FieldRow wide title={p.title} description={p.description} htmlFor={p.id}>
      <Switch
        id={p.id}
        checked={p.checked}
        aria-controls={p.controls}
        aria-expanded={p.controls ? p.checked : undefined}
        onCheckedChange={(n) => p.onCheckedChange(n)}
      />
    </FieldRow>
  )
}

export function ConditionalFields(p: { id: string; label: string; children: ReactNode }) {
  return (
    <FieldGroup
      id={p.id}
      role="group"
      aria-label={p.label}
      variant="detail"
      data-conditional-detail
    >
      {p.children}
    </FieldGroup>
  )
}

export function TextFieldRow(
  p: RowMeta & {
    placeholder?: string
    disabled?: boolean
    multiline?: boolean
    value: string | null
    onChange: (value: string | null) => void
  }
) {
  const Control = p.multiline ? Textarea : Input
  return (
    <FieldRow title={p.title} description={p.description} htmlFor={p.id}>
      <Control
        id={p.id}
        placeholder={p.placeholder}
        disabled={p.disabled}
        {...bindNullableText(p.value, p.onChange)}
      />
    </FieldRow>
  )
}

export function DateFieldRow(p: RowMeta & Parameters<typeof DateField>[0]) {
  return (
    <FieldRow title={p.title} description={p.description} htmlFor={p.id}>
      <DateField {...p} />
    </FieldRow>
  )
}

export function EuroFieldRow(p: RowMeta & Parameters<typeof EuroInput>[0]) {
  return (
    <FieldRow title={p.title} description={p.description} htmlFor={p.disabled ? undefined : p.id}>
      <EuroInput {...p} />
    </FieldRow>
  )
}

export function SelectFieldRow<T extends string>(p: RowMeta & Parameters<typeof CodeSelect<T>>[0]) {
  return (
    <FieldRow title={p.title} description={p.description} htmlFor={p.id}>
      <CodeSelect {...p} />
    </FieldRow>
  )
}

type ChipsProps<T extends string = string> = {
  inputId?: string
  labelledBy?: string
  ariaLabel?: string
  placeholder: string
  empty: string
  items: readonly T[]
  value: readonly T[]
  onValueChange: (value: T[]) => void
  creatable?: boolean
}

function MultiSelectChips<T extends string = string>(p: ChipsProps<T>) {
  const anchor = useComboboxAnchor()
  const [query, setQuery] = useState('')
  const [catalog, setCatalog] = useState<string[]>(() =>
    p.creatable ? dedupe([...p.items, ...p.value]) : []
  )
  const base: readonly string[] = p.creatable ? catalog : p.items
  const typed = query.trim()
  const options =
    p.creatable && typed && !base.some((x) => x.toLocaleLowerCase() === typed.toLocaleLowerCase())
      ? [...base, typed]
      : [...base]
  function labelOf(item: string) {
    return p.creatable && !catalog.includes(item) ? `Ajouter « ${item} »` : item
  }
  const widest = [p.placeholder, ...options.map(labelOf)].reduce(
    (a, b) => (b.length > a.length ? b : a),
    ''
  )

  return (
    <Combobox
      multiple
      items={options}
      value={[...p.value]}
      inputValue={query}
      onInputValueChange={setQuery}
      onValueChange={(next) => {
        if (p.creatable) {
          setCatalog((cur) => dedupe([...cur, ...next]))
          p.onValueChange([...next] as T[])
        } else {
          p.onValueChange(next.filter((x): x is T => (p.items as readonly string[]).includes(x)))
        }
        setQuery('')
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
                  <ComboboxChip key={item}>{item}</ComboboxChip>
                ))}
                <ComboboxChipsInput
                  id={p.inputId}
                  className="field-sizing-content w-auto flex-none"
                  aria-labelledby={p.labelledBy}
                  aria-label={p.ariaLabel}
                  placeholder={selected.length ? '' : p.placeholder}
                />
              </>
            )}
          </ComboboxValue>
        </ComboboxChips>
      </div>
      <ComboboxContent anchor={anchor}>
        <ComboboxEmpty>{p.empty}</ComboboxEmpty>
        <ComboboxList>
          {(item: string) => (
            <ComboboxItem key={item} className="whitespace-nowrap" value={item}>
              {labelOf(item)}
            </ComboboxItem>
          )}
        </ComboboxList>
      </ComboboxContent>
    </Combobox>
  )
}

export function CreatableChips({
  suggestions,
  ...rest
}: Omit<ChipsProps, 'items' | 'creatable'> & {
  suggestions: readonly string[]
}) {
  return <MultiSelectChips {...rest} items={suggestions} creatable />
}

export function ChipsFieldRow<T extends string = string>(
  p: { title: string; description: string; titleId?: string } & ChipsProps<T>
) {
  return (
    <FieldRow title={p.title} description={p.description} titleId={p.titleId}>
      <MultiSelectChips labelledBy={p.titleId} {...p} />
    </FieldRow>
  )
}

export function RemoveButton(p: { label: string; onClick: () => void; disabled?: boolean }) {
  return (
    <Tooltip>
      <TooltipTrigger
        render={
          <Button
            type="button"
            variant="ghost"
            size="icon"
            aria-label={p.label}
            disabled={p.disabled}
            onClick={p.onClick}
          />
        }
      >
        <Trash2 />
      </TooltipTrigger>
      <TooltipContent>{p.label}</TooltipContent>
    </Tooltip>
  )
}

export function AddButton(p: {
  id?: string
  children: string
  className?: string
  disabled?: boolean
  onClick: () => void
}) {
  return (
    <Button
      id={p.id}
      type="button"
      variant="outline"
      className={cn('w-fit', p.className)}
      disabled={p.disabled}
      onClick={p.onClick}
    >
      <Plus data-icon="inline-start" />
      {p.children}
    </Button>
  )
}

export function TextCell(p: {
  id: string
  label: string
  value: string | null
  onChange: (value: string | null) => void
}) {
  return (
    <TableCell className="min-w-0">
      <Input
        id={p.id}
        aria-label={p.label}
        placeholder={p.label}
        {...bindNullableText(p.value, p.onChange)}
      />
    </TableCell>
  )
}

export function SelectCell<T extends string>(
  p: Omit<Parameters<typeof CodeSelect<T>>[0], 'className'> & {
    minWidth?: boolean
  }
) {
  return (
    <TableCell className={p.minWidth ? 'min-w-0' : undefined}>
      <CodeSelect {...p} className="w-full" />
    </TableCell>
  )
}

export function EditableTable(p: {
  caption: string
  columns: readonly TableColumn[]
  empty?: string
  isEmpty?: boolean
  children: ReactNode
}) {
  const cols = p.columns.map((c) => (typeof c === 'string' ? { header: c } : c))
  return (
    <Table className="table-fixed">
      <colgroup>
        {cols.map((col, i) => (
          <col key={i} className={col.colClass} />
        ))}
      </colgroup>
      <TableCaption className="sr-only">{p.caption}</TableCaption>
      <TableHeader>
        <TableRow>
          {cols.map((col, i) => (
            <TableHead key={i} className={col.center ? 'text-center' : undefined}>
              {col.srOnly ? <span className="sr-only">{col.header}</span> : col.header}
            </TableHead>
          ))}
        </TableRow>
      </TableHeader>
      <TableBody>
        {p.isEmpty && p.empty ? (
          <TableRow>
            <TableCell colSpan={cols.length}>
              <span className="text-muted-foreground">{p.empty}</span>
            </TableCell>
          </TableRow>
        ) : (
          p.children
        )}
      </TableBody>
    </Table>
  )
}

export function TableFieldSet(
  p: {
    addId?: string
    title: string
    description: string
    action?: string
    legendVariant?: 'label' | 'legend'
    onAdd: () => void
  } & Parameters<typeof EditableTable>[0]
) {
  return (
    <FieldSet>
      <FieldLegend variant={p.legendVariant ?? 'label'}>{p.title}</FieldLegend>
      <FieldDescription>{p.description}</FieldDescription>
      <EditableTable {...p} />
      <AddButton id={p.addId} className="ms-2" onClick={p.onAdd}>
        {p.action ?? 'Ajouter'}
      </AddButton>
    </FieldSet>
  )
}
