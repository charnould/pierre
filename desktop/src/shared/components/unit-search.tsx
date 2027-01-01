import {
  UNIT_SEARCH_LIMIT,
  type UnitColumn,
  type UnitOccupation,
  type UnitRow,
  type UnitSearchResult,
  unitValues
} from '@pierre/shared/units'
import { X } from 'lucide-react'
import { type ReactNode, useRef, useState } from 'react'

import { Badge } from '@/shared/components/ui/badge'
import {
  Combobox,
  ComboboxContent,
  ComboboxEmpty,
  ComboboxInput,
  ComboboxItem,
  ComboboxList,
  useComboboxAnchor
} from '@/shared/components/ui/combobox'
import { InputGroupAddon, InputGroupButton } from '@/shared/components/ui/input-group'
import { useUnitSearch } from '@/shared/hooks/use-unit-search'

const OCCUPATION_LABELS: Partial<Record<UnitOccupation, string>> = {
  'futur-client': 'Bail à venir',
  vacant: 'Lot vacant',
  'ex-client': 'Ex-client'
}

function unitTitle(unit: UnitRow, columns: readonly UnitColumn[]) {
  return unitValues(unit, columns)[0] ?? unit.id_lot
}

/** Un dossier trouvé. Ligne commune à `UnitSearch` et au composer flottant. */
export function UnitOption(p: {
  unit: UnitRow
  columns: readonly UnitColumn[]
  onChoose: (unit: UnitRow) => void
  children?: ReactNode
}) {
  const occupation = p.unit.occupation && OCCUPATION_LABELS[p.unit.occupation]
  return (
    <ComboboxItem value={p.unit} onClick={() => p.onChoose(p.unit)}>
      <span className="flex min-w-0 flex-1 flex-col">
        <span className="flex min-w-0 items-center gap-2 font-medium">
          <span className="truncate">{unitTitle(p.unit, p.columns)}</span>
          {occupation && <Badge variant="secondary">{occupation}</Badge>}
        </span>
        <span className="text-muted-foreground truncate text-xs leading-4">
          {unitValues(p.unit, p.columns).slice(1).join(' · ')}
        </span>
      </span>
      {p.children}
    </ComboboxItem>
  )
}

export function tooManyUnits(result: UnitSearchResult | null | undefined): string | null {
  return result && result.total > UNIT_SEARCH_LIMIT
    ? `${result.total} résultats. Continuez à saisir.`
    : null
}

export type UnitSearchProps = {
  id: string
  name?: string
  label: string
  placeholder: string
  columns: readonly UnitColumn[]
  /** Choix déjà fait au montage. */
  defaultUnit?: UnitRow
  search: (query: string) => Promise<UnitSearchResult | null>
  onSelect: (unit: UnitRow | null) => void
  /** Quitter le choix ouvert. Fourni, la croix reste visible même si le texte change. */
  onClose?: () => void
  closeLabel?: string
  disabled?: boolean
  autoFocus?: boolean
}

export function UnitSearch(p: UnitSearchProps) {
  const [text, setText] = useState(() => (p.defaultUnit ? unitTitle(p.defaultUnit, p.columns) : ''))
  const [selected, setSelected] = useState<UnitRow | null>(p.defaultUnit ?? null)
  const inputRef = useRef<HTMLInputElement>(null)
  const anchorRef = useComboboxAnchor()
  const [open, setOpen] = useState(false)
  const { answer, search } = useUnitSearch(p.search)

  function changeText(next: string) {
    setText(next)
    if (selected) {
      setSelected(null)
      p.onSelect(null)
    }
    void search(next)
  }

  function choose(unit: UnitRow) {
    void search('')
    setSelected(unit)
    setText(unitTitle(unit, p.columns))
    p.onSelect(unit)
  }

  return (
    <Combobox
      items={answer?.result?.units ?? []}
      filter={null}
      autoHighlight
      open={open && answer !== null}
      onOpenChange={setOpen}
      value={selected}
      inputValue={text}
      onInputValueChange={(next, { reason }) => {
        if (reason === 'input-change') changeText(next)
      }}
    >
      <div ref={anchorRef}>
        <ComboboxInput
          ref={inputRef}
          id={p.id}
          name={p.name}
          className="w-full"
          placeholder={p.placeholder}
          aria-label={p.label}
          autoComplete="off"
          autoFocus={p.autoFocus}
          disabled={p.disabled}
          showTrigger={false}
        >
          {(p.onClose || text) && !p.disabled && (
            <InputGroupAddon align="inline-end">
              <InputGroupButton
                size="icon-xs"
                aria-label={p.onClose ? p.closeLabel : 'Effacer la recherche'}
                onClick={() => {
                  changeText('')
                  inputRef.current?.focus()
                  p.onClose?.()
                }}
              >
                <X />
              </InputGroupButton>
            </InputGroupAddon>
          )}
        </ComboboxInput>
      </div>
      <ComboboxContent anchor={anchorRef}>
        <ComboboxEmpty>
          {answer?.result
            ? (tooManyUnits(answer.result) ?? 'Aucun résultat.')
            : 'La recherche a échoué. Modifiez la saisie pour réessayer.'}
        </ComboboxEmpty>
        <ComboboxList>
          {(unit: UnitRow) => (
            <UnitOption
              key={unit.id_bail ?? unit.id_lot}
              unit={unit}
              columns={p.columns}
              onChoose={choose}
            />
          )}
        </ComboboxList>
      </ComboboxContent>
    </Combobox>
  )
}
