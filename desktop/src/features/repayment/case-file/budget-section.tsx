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
import { Children, type ReactNode } from 'react'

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
import {
  Table,
  TableBody,
  TableCaption,
  TableCell,
  TableHead,
  TableHeader,
  TableRow
} from '@/shared/components/ui/table'

import {
  CodeSelect,
  DateField,
  EuroInput,
  FormSection,
  RemoveButton,
  TableFieldSet
} from './form-controls'

function updateAt<T>(items: readonly T[], index: number, patch: Partial<T>): T[] {
  return items.map((item, itemIndex) => (itemIndex === index ? { ...item, ...patch } : item))
}

const HOUSEHOLD_OPTION = 'foyer'
const MONTHLY_INCOME_ITEMS = Object.fromEntries(
  MONTHLY_INCOME.flatMap(([, rows]) => rows.map(([code, label]) => [code, label]))
)
const OTHER_MONTHLY_EXPENSES = MONTHLY_EXPENSES.filter(([code]) => code !== HOUSING_COST)

export function BudgetSection({
  household,
  budget,
  onChange
}: {
  household: CommonData['foyer']
  budget: CommonData['budget']
  onChange: (patch: Partial<CommonData['budget']>) => void
}) {
  const people = householdPersonOptions(household)

  return (
    <FormSection id="budget" title="Budget du foyer">
      <FieldSet>
        <FieldLegend variant="legend">Ressources</FieldLegend>
        <FieldDescription>
          Sommes perçues par le foyer, régulièrement ou une seule fois. Laissez les dates vides si
          la ligne s’applique tout le temps.
        </FieldDescription>
        <BudgetLinesFieldSet
          kind="monthly"
          addId="ressources_mensuelles_ajouter"
          title="Mensuelles"
          description="Revenus perçus chaque mois."
          caption="Ressources mensuelles"
          rowKeyPrefix="monthly-income"
          idPrefix="ressource_mensuelle"
          amountLabel="Montant de la ressource"
          removeLabel="Retirer la ressource"
          people={people}
          lines={budget.ressources_mensuelles}
          onChange={(ressources_mensuelles) => onChange({ ressources_mensuelles })}
          renderType={(line, index, patchLine) => (
            <Select
              value={line.type}
              onValueChange={(type) => patchLine({ type: typeof type === 'string' ? type : null })}
              items={MONTHLY_INCOME_ITEMS}
            >
              <SelectTrigger
                id={`ressource_mensuelle_${index}_type`}
                aria-label="Type de ressource"
                className="w-full"
              >
                <SelectValue placeholder="Ressource" />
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
          )}
        />
        <BudgetLinesFieldSet
          kind="one-off"
          title="Ponctuelles"
          description="Revenus perçus une seule fois, imputés à un mois."
          caption="Ressources ponctuelles"
          rowKeyPrefix="one-off-income"
          idPrefix="ressource_ponctuelle"
          amountLabel="Montant ponctuel"
          removeLabel="Retirer la ressource ponctuelle"
          people={people}
          lines={budget.ressources_ponctuelles}
          onChange={(ressources_ponctuelles) => onChange({ ressources_ponctuelles })}
          renderType={(line, index, patchLine) => (
            <CodeSelect
              id={`ressource_ponctuelle_${index}_type`}
              className="w-full"
              label="Ressource"
              value={line.type}
              options={ONE_OFF_INCOME}
              onValueChange={(type) => patchLine({ type })}
            />
          )}
        />
      </FieldSet>

      <FieldSet>
        <FieldLegend variant="legend">Charges</FieldLegend>
        <FieldDescription>
          Le coût net du logement est une charge : loyer et charges, déduction faite des aides au
          logement.
        </FieldDescription>
        <BudgetLinesFieldSet
          kind="monthly"
          addId="charges_mensuelles_ajouter"
          title="Mensuelles"
          description="Dépenses dues chaque mois."
          caption="Charges mensuelles"
          rowKeyPrefix="monthly-expense"
          idPrefix="charge_mensuelle"
          amountLabel="Montant de la charge"
          removeLabel="Retirer la charge"
          people={people}
          lines={budget.charges_mensuelles}
          onChange={(charges_mensuelles) => onChange({ charges_mensuelles })}
          canRemove={(line, index) => !(index === 0 && line.type === HOUSING_COST)}
          renderType={(line, index, patchLine) =>
            index === 0 && line.type === HOUSING_COST ? (
              <Input
                id={`charge_mensuelle_${index}_type`}
                aria-label="Loyer net"
                value="Loyer net"
                disabled
              />
            ) : (
              <CodeSelect
                id={`charge_mensuelle_${index}_type`}
                className="w-full"
                label="Charge"
                value={line.type}
                options={OTHER_MONTHLY_EXPENSES}
                onValueChange={(type) => patchLine({ type })}
              />
            )
          }
        />
        <BudgetLinesFieldSet
          kind="one-off"
          title="Ponctuelles"
          description="Dépenses limitées à un mois donné."
          caption="Charges ponctuelles"
          rowKeyPrefix="one-off-expense"
          idPrefix="charge_ponctuelle"
          amountLabel="Montant de la charge ponctuelle"
          removeLabel="Retirer la charge ponctuelle"
          people={people}
          lines={budget.charges_ponctuelles}
          onChange={(charges_ponctuelles) => onChange({ charges_ponctuelles })}
          renderType={(line, index, patchLine) => (
            <CodeSelect
              id={`charge_ponctuelle_${index}_type`}
              className="w-full"
              label="Charge"
              value={line.type}
              options={ONE_OFF_EXPENSES}
              onValueChange={(type) => patchLine({ type })}
            />
          )}
        />
      </FieldSet>
    </FormSection>
  )
}

type BudgetLinesProps<T extends MonthlyLine | OneOffLine> = {
  kind: T extends MonthlyLine ? 'monthly' : 'one-off'
  addId?: string
  title: string
  description: string
  caption: string
  rowKeyPrefix: string
  idPrefix: string
  amountLabel: string
  removeLabel: string
  people: PersonChoice[]
  lines: readonly T[]
  onChange: (next: T[]) => void
  canRemove?: (line: T, index: number) => boolean
  renderType: (line: T, index: number, patch: (delta: Partial<T>) => void) => ReactNode
}

function BudgetLinesFieldSet<T extends MonthlyLine | OneOffLine>({
  kind,
  addId,
  title,
  description,
  caption,
  rowKeyPrefix,
  idPrefix,
  amountLabel,
  removeLabel,
  people,
  lines,
  onChange,
  canRemove,
  renderType
}: BudgetLinesProps<T>) {
  const isMonthly = kind === 'monthly'
  const replaceLine = (index: number, next: T) =>
    onChange(lines.map((item, itemIndex) => (itemIndex === index ? next : item)))
  const patchLine = (index: number, delta: Partial<T>) => onChange(updateAt(lines, index, delta))

  return (
    <TableFieldSet
      addId={addId}
      title={title}
      description={description}
      onAdd={() => onChange([...lines, (isMonthly ? blankMonthlyLine() : blankOneOffLine()) as T])}
    >
      <BudgetTable caption={caption} dates={isMonthly ? 'range' : 'month'}>
        {lines.map((line, index) => (
          <TableRow key={`${rowKeyPrefix}-${index}`}>
            <TableCell>{renderType(line, index, (delta) => patchLine(index, delta))}</TableCell>
            <TableCell>
              <BudgetPersonSelect
                id={`${idPrefix}_${index}_personne`}
                people={people}
                value={line.id_personne}
                onValueChange={(id_personne) => replaceLine(index, { ...line, id_personne })}
              />
            </TableCell>
            <TableCell>
              <EuroInput
                id={`${idPrefix}_${index}_montant`}
                className="w-full"
                label={amountLabel}
                value={line.montant_en_euros}
                onChange={(montant_en_euros) => replaceLine(index, { ...line, montant_en_euros })}
              />
            </TableCell>
            <TableCell>
              <ProofLevelSelect
                id={`${idPrefix}_${index}_preuve`}
                line={line}
                onChange={(next) => replaceLine(index, next)}
              />
            </TableCell>
            {'date_debut' in line ? (
              <>
                <TableCell>
                  <DateField
                    id={`${idPrefix}_${index}_debut`}
                    className="w-fit justify-self-start"
                    label="Début"
                    value={line.date_debut}
                    onChange={(date_debut) => replaceLine(index, { ...line, date_debut })}
                  />
                </TableCell>
                <TableCell>
                  <DateField
                    id={`${idPrefix}_${index}_fin`}
                    className="w-fit justify-self-start"
                    label="Fin"
                    value={line.date_fin}
                    onChange={(date_fin) => replaceLine(index, { ...line, date_fin })}
                  />
                </TableCell>
              </>
            ) : (
              <>
                <TableCell>
                  <ImputationMonthField
                    id={`${idPrefix}_${index}_mois`}
                    value={line.mois_imputation}
                    onChange={(mois_imputation) => replaceLine(index, { ...line, mois_imputation })}
                  />
                </TableCell>
                <TableCell />
              </>
            )}
            <TableCell className="text-center">
              {canRemove && !canRemove(line, index) ? null : (
                <RemoveButton
                  label={removeLabel}
                  onClick={() => onChange(lines.filter((_, itemIndex) => itemIndex !== index))}
                />
              )}
            </TableCell>
          </TableRow>
        ))}
      </BudgetTable>
    </TableFieldSet>
  )
}

type PersonChoice = { id: string; label: string }

export function householdPersonOptions(household: CommonData['foyer']): PersonChoice[] {
  const people = [...household.adultes, ...household.enfants].flatMap((person) => {
    const label = [person.prenom, person.nom]
      .map((part) => part?.trim() ?? '')
      .filter((part) => part !== '')
      .join(' ')
    if (!label) return []
    return [{ id: person.id_personne, label }]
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

function toStoredPersonId(value: string | null): string | null {
  return value == null || value === HOUSEHOLD_OPTION ? null : value
}

function toPersonSelectValue(value: string | null): string {
  return value ?? HOUSEHOLD_OPTION
}

function withProofLevel<
  T extends { niveau_preuve: OneOffLine['niveau_preuve']; date_niveau_preuve: string | null }
>(line: T, niveau_preuve: OneOffLine['niveau_preuve']): T {
  return {
    ...line,
    niveau_preuve,
    date_niveau_preuve: niveau_preuve == null ? null : toLocalIsoDate(new Date())
  }
}

function BudgetPersonSelect({
  id,
  people,
  value,
  onValueChange
}: {
  id: string
  people: PersonChoice[]
  value: string | null
  onValueChange: (value: string | null) => void
}) {
  const selected = toPersonSelectValue(value)
  return (
    <CodeSelect
      id={id}
      className="w-full"
      label="Personne"
      value={selected}
      options={personSelectOptions(people, selected).map(
        (person) => [person.id, person.label] as const
      )}
      onValueChange={(next) => onValueChange(toStoredPersonId(next))}
    />
  )
}

function ImputationMonthField({
  id,
  value,
  onChange
}: {
  id: string
  value: string | null
  onChange: (value: string | null) => void
}) {
  return (
    <DateField
      id={id}
      className="w-fit justify-self-start"
      value={value ? `${value}-01` : null}
      onChange={(date) => onChange(date ? date.slice(0, 7) : null)}
      label="Mois"
    />
  )
}

function ProofLevelSelect<T extends MonthlyLine | OneOffLine>({
  id,
  line,
  onChange
}: {
  id: string
  line: T
  onChange: (line: T) => void
}) {
  return (
    <CodeSelect
      id={id}
      className="w-full"
      label="Sélectionner"
      value={line.niveau_preuve}
      options={PROOF_LEVELS}
      onValueChange={(niveau_preuve) => onChange(withProofLevel(line, niveau_preuve))}
    />
  )
}

function BudgetTable({
  caption,
  dates,
  children
}: {
  caption: string
  dates: 'range' | 'month'
  children: ReactNode
}) {
  const rows = Children.toArray(children)
  const columns = [
    undefined,
    undefined,
    undefined,
    undefined,
    'w-col-date',
    'w-col-date',
    'w-col-8'
  ]
  return (
    <Table className="table-fixed">
      <colgroup>
        {columns.map((column, index) => (
          <col key={index} className={column} />
        ))}
      </colgroup>
      <TableCaption className="sr-only">{caption}</TableCaption>
      <TableHeader>
        <TableRow>
          <TableHead>Type</TableHead>
          <TableHead>Personne</TableHead>
          <TableHead>Montant</TableHead>
          <TableHead>Preuve</TableHead>
          {dates === 'range' ? (
            <>
              <TableHead>Début</TableHead>
              <TableHead>Fin</TableHead>
            </>
          ) : (
            <>
              <TableHead>Mois d'imputation</TableHead>
              <TableHead />
            </>
          )}
          <TableHead className="text-center">
            <span className="sr-only">Retirer</span>
          </TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {rows.length ? (
          rows
        ) : (
          <TableRow>
            <TableCell colSpan={columns.length}>
              <span className="text-muted-foreground">Aucune ligne renseignée.</span>
            </TableCell>
          </TableRow>
        )}
      </TableBody>
    </Table>
  )
}
