import {
  blankMonthlyLine,
  blankOneOffLine,
  type CommonData,
  HOUSING_COST,
  MONTHLY_EXPENSES,
  MONTHLY_INCOME,
  type MonthlyLine,
  ONE_OFF_EXPENSES,
  ONE_OFF_INCOME,
  type OneOffLine,
  PROOF_LEVELS
} from '@pierre/shared/repayment-case-file'

import { toLocalIsoDate } from '@/shared/components/ui/date-picker'
import { FieldDescription, FieldLegend, FieldSet } from '@/shared/components/ui/field'
import { Input } from '@/shared/components/ui/input'
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectLabel,
  SelectTrigger,
  SelectValue
} from '@/shared/components/ui/select'
import { TableCell, TableRow } from '@/shared/components/ui/table'

import {
  CodeSelect,
  DateField,
  EuroInput,
  FormSection,
  RemoveButton,
  SelectCell,
  type SelectOption,
  type TableColumn,
  TableFieldSet
} from './form-controls'

const HOUSEHOLD_OPTION = 'foyer'
const MONTHLY_INCOME_ITEMS = Object.fromEntries(
  MONTHLY_INCOME.flatMap(([, rows]) => rows.map(([c, l]) => [c, l]))
)
const OTHER_MONTHLY_EXPENSES = MONTHLY_EXPENSES.filter(([code]) => code !== HOUSING_COST)
const BASE_COLS: readonly TableColumn[] = ['Type', 'Personne', 'Montant', 'Preuve']
const REMOVE_COL: TableColumn = {
  header: 'Retirer',
  colClass: 'w-col-8',
  center: true,
  srOnly: true
}
const MONTHLY_COLS: readonly TableColumn[] = [
  ...BASE_COLS,
  { header: 'Début', colClass: 'w-col-date' },
  { header: 'Fin', colClass: 'w-col-date' },
  REMOVE_COL
]
const ONE_OFF_COLS: readonly TableColumn[] = [
  ...BASE_COLS,
  { header: "Mois d'imputation", colClass: 'w-col-date' },
  { colClass: 'w-col-date' },
  REMOVE_COL
]

const GROUPS = [
  {
    legend: 'Ressources',
    noun: 'ressource',
    typeLabel: 'Ressource',
    intro:
      'Sommes perçues par le foyer, régulièrement ou une seule fois. Laissez les dates vides si la ligne s’applique tout le temps.',
    mKey: 'ressources_mensuelles' as const,
    oKey: 'ressources_ponctuelles' as const,
    mDesc: 'Revenus perçus chaque mois.',
    oDesc: 'Revenus perçus une seule fois, imputés à un mois.',
    oAmount: 'Montant ponctuel',
    mOpts: 'monthly-income' as const,
    oOpts: ONE_OFF_INCOME,
    lockHousing: false
  },
  {
    legend: 'Charges',
    noun: 'charge',
    typeLabel: 'Charge',
    intro:
      'Le coût net du logement est une charge : loyer et charges, déduction faite des aides au logement.',
    mKey: 'charges_mensuelles' as const,
    oKey: 'charges_ponctuelles' as const,
    mDesc: 'Dépenses dues chaque mois.',
    oDesc: 'Dépenses limitées à un mois donné.',
    oAmount: 'Montant de la charge ponctuelle',
    mOpts: OTHER_MONTHLY_EXPENSES,
    oOpts: ONE_OFF_EXPENSES,
    lockHousing: true
  }
] as const

export function BudgetSection(p: {
  household: CommonData['foyer']
  budget: CommonData['budget']
  onChange: (patch: Partial<CommonData['budget']>) => void
}) {
  const people = householdPersonOptions(p.household)
  return (
    <FormSection id="budget" title="Budget du foyer">
      {GROUPS.map((g) => (
        <FieldSet key={g.legend}>
          <FieldLegend variant="legend">{g.legend}</FieldLegend>
          <FieldDescription>{g.intro}</FieldDescription>
          <BudgetLinesFieldSet
            kind="monthly"
            addId={`${g.mKey}_ajouter`}
            title="Mensuelles"
            description={g.mDesc}
            caption={`${g.legend} mensuelles`}
            idPrefix={`${g.noun}_mensuelle`}
            amountLabel={`Montant de la ${g.noun}`}
            removeLabel={`Retirer la ${g.noun}`}
            typeLabel={g.typeLabel}
            typeOptions={g.mOpts}
            lockHousing={g.lockHousing}
            people={people}
            lines={p.budget[g.mKey]}
            onChange={(next) => p.onChange({ [g.mKey]: next })}
          />
          <BudgetLinesFieldSet
            kind="one-off"
            title="Ponctuelles"
            description={g.oDesc}
            caption={`${g.legend} ponctuelles`}
            idPrefix={`${g.noun}_ponctuelle`}
            amountLabel={g.oAmount}
            removeLabel={`Retirer la ${g.noun} ponctuelle`}
            typeLabel={g.typeLabel}
            typeOptions={g.oOpts}
            people={people}
            lines={p.budget[g.oKey]}
            onChange={(next) => p.onChange({ [g.oKey]: next })}
          />
        </FieldSet>
      ))}
    </FormSection>
  )
}

function BudgetLinesFieldSet<T extends MonthlyLine | OneOffLine>(p: {
  kind: T extends MonthlyLine ? 'monthly' : 'one-off'
  addId?: string
  title: string
  description: string
  caption: string
  idPrefix: string
  amountLabel: string
  removeLabel: string
  typeLabel: string
  typeOptions: 'monthly-income' | readonly SelectOption<string>[]
  lockHousing?: boolean
  people: PersonChoice[]
  lines: readonly T[]
  onChange: (next: T[]) => void
}) {
  const isMonthly = p.kind === 'monthly'
  function replace(i: number, next: T) {
    return p.onChange(p.lines.map((item, idx) => (idx === i ? next : item)))
  }

  return (
    <TableFieldSet
      addId={p.addId}
      title={p.title}
      description={p.description}
      caption={p.caption}
      columns={isMonthly ? MONTHLY_COLS : ONE_OFF_COLS}
      empty="Aucune ligne renseignée."
      isEmpty={p.lines.length === 0}
      onAdd={() =>
        p.onChange([...p.lines, (isMonthly ? blankMonthlyLine() : blankOneOffLine()) as T])
      }
    >
      {p.lines.map((line, i) => {
        const selected = line.id_personne ?? HOUSEHOLD_OPTION
        const locked = Boolean(p.lockHousing && i === 0 && line.type === HOUSING_COST)
        const typeId = `${p.idPrefix}_${i}_type`
        return (
          <TableRow key={`${p.idPrefix}-${i}`}>
            <TableCell>
              {locked ? (
                <Input id={typeId} aria-label="Loyer net" value="Loyer net" disabled />
              ) : p.typeOptions === 'monthly-income' ? (
                <Select
                  value={line.type}
                  onValueChange={(t) =>
                    replace(i, {
                      ...line,
                      type: typeof t === 'string' ? t : null
                    })
                  }
                  items={MONTHLY_INCOME_ITEMS}
                >
                  <SelectTrigger id={typeId} aria-label="Type de ressource" className="w-full">
                    <SelectValue placeholder={p.typeLabel} />
                  </SelectTrigger>
                  <SelectContent alignItemWithTrigger={false} className="w-96">
                    {MONTHLY_INCOME.map(([group, rows]) => (
                      <SelectGroup key={group}>
                        <SelectLabel>{group}</SelectLabel>
                        {rows.map(([code, label, detail]) => (
                          <SelectItem key={code} value={code} description={detail}>
                            {label}
                          </SelectItem>
                        ))}
                      </SelectGroup>
                    ))}
                  </SelectContent>
                </Select>
              ) : (
                <CodeSelect
                  id={typeId}
                  className="w-full"
                  label={p.typeLabel}
                  value={line.type}
                  options={p.typeOptions}
                  onValueChange={(type) => replace(i, { ...line, type })}
                />
              )}
            </TableCell>
            <SelectCell
              id={`${p.idPrefix}_${i}_personne`}
              label="Personne"
              value={selected}
              options={personSelectOptions(p.people, selected).map((c) => [c.id, c.label] as const)}
              onValueChange={(next) =>
                replace(i, {
                  ...line,
                  id_personne: next == null || next === HOUSEHOLD_OPTION ? null : next
                })
              }
            />
            <TableCell>
              <EuroInput
                id={`${p.idPrefix}_${i}_montant`}
                className="w-full"
                label={p.amountLabel}
                value={line.montant_en_euros}
                onChange={(amount) => replace(i, { ...line, montant_en_euros: amount })}
              />
            </TableCell>
            <SelectCell
              id={`${p.idPrefix}_${i}_preuve`}
              label="Sélectionner"
              value={line.niveau_preuve}
              options={PROOF_LEVELS}
              onValueChange={(proofLevel) =>
                replace(i, {
                  ...line,
                  niveau_preuve: proofLevel,
                  date_niveau_preuve: proofLevel == null ? null : toLocalIsoDate(new Date())
                })
              }
            />
            {'date_debut' in line ? (
              <>
                <TableCell>
                  <DateField
                    id={`${p.idPrefix}_${i}_debut`}
                    className="w-fit justify-self-start"
                    label="Début"
                    value={line.date_debut}
                    onChange={(startDate) => replace(i, { ...line, date_debut: startDate })}
                  />
                </TableCell>
                <TableCell>
                  <DateField
                    id={`${p.idPrefix}_${i}_fin`}
                    className="w-fit justify-self-start"
                    label="Fin"
                    value={line.date_fin}
                    onChange={(endDate) => replace(i, { ...line, date_fin: endDate })}
                  />
                </TableCell>
              </>
            ) : (
              <>
                <TableCell>
                  <DateField
                    id={`${p.idPrefix}_${i}_mois`}
                    className="w-fit justify-self-start"
                    label="Mois"
                    value={line.mois_imputation ? `${line.mois_imputation}-01` : null}
                    onChange={(d) =>
                      replace(i, {
                        ...line,
                        mois_imputation: d ? d.slice(0, 7) : null
                      })
                    }
                  />
                </TableCell>
                <TableCell />
              </>
            )}
            <TableCell className="text-center">
              {locked ? null : (
                <RemoveButton
                  label={p.removeLabel}
                  onClick={() => p.onChange(p.lines.filter((_, idx) => idx !== i))}
                />
              )}
            </TableCell>
          </TableRow>
        )
      })}
    </TableFieldSet>
  )
}

type PersonChoice = { id: string; label: string }

export function householdPersonOptions(household: CommonData['foyer']): PersonChoice[] {
  const people = [...household.adultes, ...household.enfants].flatMap((person) => {
    const label = [person.prenom, person.nom]
      .map((s) => s?.trim() ?? '')
      .filter(Boolean)
      .join(' ')
    return label ? [{ id: person.id_personne, label }] : []
  })
  return [{ id: HOUSEHOLD_OPTION, label: 'Foyer' }, ...people]
}

export function personSelectOptions(
  people: readonly PersonChoice[],
  current: string
): PersonChoice[] {
  return people.some((person) => person.id === current)
    ? [...people]
    : [...people, { id: current, label: current }]
}
