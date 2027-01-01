import {
  Combobox,
  ComboboxContent,
  ComboboxEmpty,
  ComboboxInput,
  ComboboxItem,
  ComboboxList
} from '@/shared/components/ui/combobox'

export function ActionCombobox(p: {
  id?: string
  value: string
  items: readonly string[]
  onValueChange: (value: string) => void
  disabled?: boolean
  placeholder?: string
  ariaLabel?: string
  className?: string
}) {
  return (
    <Combobox
      autoHighlight
      items={p.items}
      value={p.items.includes(p.value) ? p.value : null}
      inputValue={p.value}
      onValueChange={(next) => p.onValueChange(typeof next === 'string' ? next : '')}
      onInputValueChange={p.onValueChange}
    >
      <ComboboxInput
        id={p.id}
        className={p.className ?? 'w-full'}
        placeholder={p.placeholder ?? 'Choisir une action…'}
        showClear
        disabled={p.disabled}
        aria-label={p.ariaLabel ?? 'Action'}
      />
      <ComboboxContent>
        <ComboboxEmpty>Aucune action</ComboboxEmpty>
        <ComboboxList>
          {(label: string) => (
            <ComboboxItem key={label} value={label}>
              {label}
            </ComboboxItem>
          )}
        </ComboboxList>
      </ComboboxContent>
    </Combobox>
  )
}
