import {
  blankInstallment,
  type Installment,
  MAX_SCHEDULE_MONTHS,
  type Schedule as ScheduleValue,
  SCHEDULE_ASSESSMENTS,
  type ScheduleAssessment,
  scheduleGap
} from '@pierre/shared/repayment-case-file'
import { useState } from 'react'

import { ConfirmDialog } from '@/shared/components/confirm-dialog'
import { FieldContent, FieldDescription, FieldLabel } from '@/shared/components/ui/field'
import { HoverCard, HoverCardContent, HoverCardTrigger } from '@/shared/components/ui/hover-card'
import { Switch } from '@/shared/components/ui/switch'
import { TableCell, TableRow } from '@/shared/components/ui/table'
import { formatEuro } from '@/shared/lib/format-fr'
import { repaymentSetup } from '@/shared/lib/instance-customization'
import { cn } from '@/shared/lib/utils'

import {
  AddButton,
  DateField,
  EditableTable,
  EuroFieldRow,
  EuroInput,
  FieldRows,
  FormSection,
  RemoveButton,
  SelectFieldRow,
  SwitchRow,
  type TableColumn,
  TextFieldRow
} from './form-controls'
import { netRentAlert } from './schedule-edits'

type FormulaSpec = {
  numerator: string
  denominator: string
  operator?: '>' | '<'
  limit?: string
}
type Assessment = {
  appreciation_echeancier: ScheduleAssessment
  motif_non_soutenabilite: string | null
}

function currency(v: number | null) {
  return v == null ? null : formatEuro(v, true)
}
function percent(v: number | null) {
  return v == null
    ? null
    : `${(v * 100).toLocaleString('fr-FR', { minimumFractionDigits: 1, maximumFractionDigits: 1 })} %`
}
function unitsLabel(v: number | null) {
  return v == null ? null : v.toLocaleString('fr-FR', { maximumFractionDigits: 1 })
}
function limit(v: number, suffix: string) {
  return `${v.toLocaleString('fr-FR', { maximumFractionDigits: 2 })} ${suffix}`
}

function formulaSpecs(
  effort: number,
  remainder: number
): readonly [string, string, FormulaSpec?][] {
  return [
    [
      'UC',
      'Unités de consommation à la date de l’échéance : 1 pour le premier adulte qui vit dans le logement, 0,5 à partir de 14 ans, 0,3 en dessous. Seuls les résidents permanents et alternés comptent.'
    ],
    [
      'TE·LN',
      'Taux d’effort sur le coût net du logement',
      {
        numerator: 'coût net du logement + mensualité',
        denominator: 'ressources totales',
        operator: '<',
        limit: limit(effort, '%')
      }
    ],
    [
      'RAV·LN',
      'Reste à vivre après le coût net du logement',
      {
        numerator: 'ressources − coût net du logement − mensualité',
        denominator: 'unités de consommation × 30 jours',
        operator: '>',
        limit: limit(remainder, 'euros')
      }
    ],
    [
      'TE·G',
      'Taux d’effort sur l’ensemble des charges.',
      {
        numerator: 'total des charges + mensualité',
        denominator: 'total des ressources'
      }
    ],
    [
      'RAV·G',
      'Reste à vivre après l’ensemble des charges.',
      {
        numerator: 'ressources − charges − mensualité',
        denominator: 'unités de consommation × 30 jours'
      }
    ]
  ]
}

export function ScheduleSection(p: {
  schedule: ScheduleValue | null
  onScheduleChange: (schedule: ScheduleValue) => void
  onIncludedChange: (included: boolean) => void
  assessment: Assessment
  onAssessmentChange: (assessment: Assessment) => void
}) {
  const id = 'echeancier'
  const { schedule, assessment, onScheduleChange, onAssessmentChange } = p
  const cfg = repaymentSetup().schedule
  const [confirmPrompt, setConfirmPrompt] = useState<{
    installments: number
    message: string
  } | null>(null)
  const gap = schedule == null ? null : scheduleGap(schedule)
  function patchSchedule(patch: Partial<ScheduleValue>) {
    return schedule && onScheduleChange({ ...schedule, ...patch })
  }
  function patchRow(index: number, patch: Partial<Installment>) {
    return (
      schedule &&
      patchSchedule({
        echeances: schedule.echeances.map((r, i) => (i === index ? { ...r, ...patch } : r))
      })
    )
  }

  const columns: readonly TableColumn[] = [
    { header: '#', colClass: 'w-8' },
    { header: 'Échéance', colClass: 'w-32' },
    { header: 'Mensualité', colClass: 'w-28' },
    'Ressources',
    'Charges',
    ...formulaSpecs(cfg.maxEffortPercent, cfg.minDailyRemainderEuros).map(
      ([name, def, formula]) => ({
        header: <ColumnFormula name={name} definition={def} formula={formula} />
      })
    ),
    { header: 'Retirer', colClass: 'w-10', srOnly: true }
  ]

  function add() {
    if (!schedule || schedule.echeances.length >= MAX_SCHEDULE_MONTHS) return
    const message = cfg.confirmAfterInstallments[String(schedule.echeances.length)]
    if (message)
      return setConfirmPrompt({
        installments: schedule.echeances.length,
        message
      })
    patchSchedule({ echeances: [...schedule.echeances, blankInstallment()] })
  }

  return (
    <FormSection
      id={id}
      title="Proposition d’échéancier"
      action={
        <Switch
          id={`${id}_proposer`}
          checked={schedule != null}
          aria-label="Proposer un échéancier"
          aria-controls={schedule ? `${id}_details` : undefined}
          aria-expanded={schedule != null}
          onCheckedChange={(next) => p.onIncludedChange(next)}
        />
      }
    >
      {schedule ? (
        <div id={`${id}_details`} className="flex flex-col">
          <div>
            <FieldRows>
              <SwitchRow
                id={`${id}_ancienne_dette`}
                title="Inclure l’ancienne dette locative dans l'échéancier"
                description="Faut-il inclure l’ancienne dette au montant total à apurer ?"
                checked={schedule.inclure_ancienne_dette_locative}
                onCheckedChange={(includePreviousDebt) =>
                  patchSchedule({
                    inclure_ancienne_dette_locative: includePreviousDebt
                  })
                }
              />
              <SwitchRow
                id={`${id}_contestation`}
                title="Inclure le montant contesté dans l'échéancier"
                description="Faut-il inclure le montant contesté dans le montant total à apurer ?"
                checked={
                  schedule.traitement_montant_conteste === 'inclus' ||
                  schedule.traitement_montant_conteste === 'non_concerne'
                }
                onCheckedChange={(included) =>
                  patchSchedule({
                    traitement_montant_conteste: included ? 'inclus' : 'exclu'
                  })
                }
              />
              <EuroFieldRow
                id="montant_a_apurer"
                title="Montant total à apurer"
                description="Indique automatiquement le montant total à apurer, tenant compte des choix ci-dessus relatifs à une éventuelle ancienne dette et une éventuelle contestation."
                label="Montant total à apurer"
                value={schedule.montant_a_apurer_en_euros}
                disabled
              />
            </FieldRows>
            <div className="border-border/60 mt-2 flex flex-col gap-4 border-t pt-2">
              <div className="flex items-start justify-between gap-2">
                <FieldContent>
                  <FieldLabel>Proposition d’échéancier</FieldLabel>
                  <FieldDescription>
                    Vous pouvez ajouter ou supprimer des échéances, ainsi que modifier leur montant
                    et leur date, et ce, afin d'adapter le plan de remboursement à la capacité
                    financière du ménage.{' '}
                  </FieldDescription>
                </FieldContent>
                <AddButton
                  id="echeancier_ajouter"
                  disabled={schedule.echeances.length >= MAX_SCHEDULE_MONTHS}
                  onClick={add}
                >
                  Ajouter une échéance
                </AddButton>
              </div>
              <EditableTable
                caption="Proposition d'échéancier"
                columns={columns}
                empty="Aucune échéance."
                isEmpty={schedule.echeances.length === 0}
              >
                {schedule.echeances.map((row, index) => {
                  const alert = netRentAlert(
                    row.taux_effort_loyer_net,
                    row.reste_a_vivre_loyer_net_par_unite_consommation_et_par_jour_en_euros,
                    cfg.maxEffortPercent,
                    cfg.minDailyRemainderEuros
                  )
                  const metrics: readonly [string | null, boolean?][] = [
                    [currency(row.ressources_totales_du_mois_en_euros)],
                    [currency(row.charges_totales_du_mois_en_euros)],
                    [unitsLabel(row.unites_de_consommation)],
                    [percent(row.taux_effort_loyer_net), alert],
                    [
                      currency(
                        row.reste_a_vivre_loyer_net_par_unite_consommation_et_par_jour_en_euros
                      ),
                      alert
                    ],
                    [percent(row.taux_effort_global)],
                    [currency(row.reste_a_vivre_global_par_unite_consommation_et_par_jour_en_euros)]
                  ]
                  return (
                    <TableRow key={`installment-${index}`}>
                      <TableCell>{index + 1}</TableCell>
                      <TableCell className="min-w-0">
                        <DateField
                          id={`echeancier_${index}_date`}
                          value={row.date_echeance}
                          disabled={(d) => !cfg.allowedDays.includes(d.getDate())}
                          onChange={(dueDate) => patchRow(index, { date_echeance: dueDate })}
                          label={`Date de l’échéance ${index + 1}`}
                        />
                      </TableCell>
                      <TableCell className="min-w-0">
                        <EuroInput
                          id={`${id}_${index}_montant`}
                          label={`Mensualité ${index + 1}`}
                          value={row.montant_en_euros}
                          onChange={(amount) => patchRow(index, { montant_en_euros: amount })}
                        />
                      </TableCell>
                      {metrics.map(([text, isAlert], i) => (
                        <TableCell key={i}>
                          {text == null ? (
                            <span className="text-muted-foreground">—</span>
                          ) : (
                            <span className={cn('tabular-nums', isAlert && 'text-destructive')}>
                              {text}
                            </span>
                          )}
                        </TableCell>
                      ))}
                      <TableCell>
                        <RemoveButton
                          label={`Retirer l’échéance ${index + 1}`}
                          onClick={() =>
                            patchSchedule({
                              echeances: schedule.echeances.filter((_, i) => i !== index)
                            })
                          }
                        />
                      </TableCell>
                    </TableRow>
                  )
                })}
              </EditableTable>
              {gap != null && gap !== 0 ? (
                <FieldDescription>
                  Écart avec le montant à apurer : {formatEuro(Math.abs(gap), true)}{' '}
                  {gap > 0 ? 'restent à répartir' : 'sont répartis en trop'}.
                </FieldDescription>
              ) : null}
              <ConfirmDialog
                open={confirmPrompt != null}
                title={confirmPrompt ? `Plus de ${confirmPrompt.installments} mensualités !` : ''}
                description={confirmPrompt?.message ?? ''}
                confirmLabel="J’ai compris"
                onConfirm={() => {
                  setConfirmPrompt(null)
                  patchSchedule({
                    echeances: [...schedule.echeances, blankInstallment()]
                  })
                }}
                onCancel={() => setConfirmPrompt(null)}
              />
            </div>
          </div>
          <div className="border-border/60 mt-2 border-t pt-2">
            <FieldRows>
              <SelectFieldRow
                id="appreciation_echeancier"
                title="Soutenabilité de l’échéancier"
                description="La proposition d'échéancier affichée ci-dessus est-elle soutenable ?"
                label="Appréciation"
                value={assessment.appreciation_echeancier}
                options={SCHEDULE_ASSESSMENTS}
                onValueChange={(v) =>
                  v &&
                  onAssessmentChange({
                    appreciation_echeancier: v,
                    motif_non_soutenabilite:
                      v === 'non_soutenable' ? assessment.motif_non_soutenabilite : null
                  })
                }
              />
              {assessment.appreciation_echeancier === 'non_soutenable' ? (
                <TextFieldRow
                  id="motif_non_soutenabilite"
                  title="Pourquoi ce n’est pas soutenable"
                  value={assessment.motif_non_soutenabilite}
                  onChange={(unsustainabilityReason) =>
                    onAssessmentChange({
                      ...assessment,
                      motif_non_soutenabilite: unsustainabilityReason
                    })
                  }
                />
              ) : null}
            </FieldRows>
          </div>
        </div>
      ) : null}
    </FormSection>
  )
}

function ColumnFormula(p: { name: string; definition: string; formula?: FormulaSpec }) {
  const text = (
    <div className="flex flex-col gap-0.5">
      <h4 className="font-semibold">{p.name}</h4>
      <FieldDescription>{p.definition}</FieldDescription>
    </div>
  )
  return (
    <HoverCard>
      {/* eslint-disable-next-line no-restricted-syntax -- Approved desktop/DESIGN.md HoverCardTrigger render button */}
      <HoverCardTrigger render={<button type="button" />}>{p.name}</HoverCardTrigger>
      <HoverCardContent className={cn(p.formula && 'w-fit min-w-64')}>
        {p.formula ? (
          <div className="flex flex-col gap-4">
            {text}
            <math display="block" className="font-math mx-auto w-fit">
              <mrow>
                <mfrac>
                  <mtext>{p.formula.numerator}</mtext>
                  <mtext>{p.formula.denominator}</mtext>
                </mfrac>
                {p.formula.operator && p.formula.limit ? (
                  <>
                    <mo>{p.formula.operator}</mo>
                    <mtext>{p.formula.limit}</mtext>
                  </>
                ) : null}
              </mrow>
            </math>
          </div>
        ) : (
          text
        )}
      </HoverCardContent>
    </HoverCard>
  )
}
