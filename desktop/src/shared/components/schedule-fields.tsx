import {
  formatScheduleSummary,
  type IntakeNotificationSchedule,
  isRecurrenceSchedule,
  MONTHS,
  type RecurrenceSchedule,
  switchScheduleFrequency,
  WEEKDAYS
} from '@pierre/shared/schedule'

import { SelectItems, type SelectOption } from '@/shared/components/select-items'
import { Button } from '@/shared/components/ui/button'
import { Field, FieldDescription, FieldGroup, FieldLabel } from '@/shared/components/ui/field'
import { Input } from '@/shared/components/ui/input'
import { Select, SelectContent, SelectTrigger, SelectValue } from '@/shared/components/ui/select'

const RECURRENCE_ITEMS: SelectOption<RecurrenceSchedule['frequency']>[] = [
  { value: 'hourly', label: 'Toutes les heures' },
  { value: 'daily', label: 'Tous les jours' },
  { value: 'weekly', label: 'Toutes les semaines' },
  { value: 'monthly', label: 'Tous les mois' },
  { value: 'months', label: 'Mois au choix' }
]
const INTAKE_ITEMS: SelectOption<IntakeNotificationSchedule['frequency']>[] = [
  { value: 'none', label: 'Aucune notification' },
  { value: 'immediate', label: 'Immédiate à chaque réponse' },
  ...RECURRENCE_ITEMS
]
const MINUTE_ITEMS = Array.from({ length: 60 }, (_, m) => ({
  value: String(m),
  label: `:${String(m).padStart(2, '0')}`
}))
const MONTH_DAY_ITEMS = Array.from({ length: 28 }, (_, i) => ({
  value: String(i + 1),
  label: `Le ${i + 1}`
}))
const TIME_RE = /^([01]\d|2[0-3]):([0-5]\d)$/
function pad2(n: number) {
  return String(n).padStart(2, '0')
}

function toggleInSet<T extends number>(current: readonly T[], target: T): T[] | null {
  const next = new Set(current)
  if (next.has(target)) {
    if (next.size <= 1) return null
    next.delete(target)
  } else next.add(target)
  return [...next].toSorted((a, b) => a - b)
}

type ScheduleFieldsProps =
  | {
      idPrefix: string
      allowImmediate?: false
      value: RecurrenceSchedule
      onChange: (next: RecurrenceSchedule) => void
    }
  | {
      idPrefix: string
      allowImmediate: true
      value: IntakeNotificationSchedule
      onChange: (next: IntakeNotificationSchedule) => void
    }

export function ScheduleFields(props: ScheduleFieldsProps) {
  const { idPrefix, value, onChange } = props
  function selectField<T extends string>(
    suffix: string,
    label: string,
    items: SelectOption<T>[],
    val: T,
    onValueChange: (next: string | null) => void,
    wide?: boolean
  ) {
    return (
      <Field orientation="horizontal">
        <FieldLabel htmlFor={`${idPrefix}-${suffix}`}>{label}</FieldLabel>
        <Select items={items} value={val} onValueChange={onValueChange}>
          <SelectTrigger id={`${idPrefix}-${suffix}`} className={wide ? 'w-60' : 'w-48'}>
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItems items={items} />
          </SelectContent>
        </Select>
      </Field>
    )
  }
  function toggleGrid<T extends number>(
    kind: 'weekly' | 'months',
    items: readonly { value: T; label: string; shortLabel: string }[],
    selected: readonly T[],
    onToggle: (v: T) => void
  ) {
    return (
      <Field orientation="horizontal">
        <FieldLabel>{kind === 'weekly' ? 'Jours' : 'Mois'}</FieldLabel>
        <div
          role="group"
          aria-label={kind === 'weekly' ? 'Jours de la semaine' : 'Mois de l’année'}
          className={
            kind === 'weekly' ? 'grid grid-cols-7 gap-1' : 'grid grid-cols-4 gap-1.5 sm:grid-cols-6'
          }
        >
          {items.map((item) => {
            const active = selected.includes(item.value)
            return (
              <Button
                key={item.value}
                type="button"
                size="sm"
                variant={active ? 'secondary' : 'outline'}
                aria-pressed={active}
                aria-label={item.label}
                className="w-full"
                onClick={() => onToggle(item.value)}
              >
                {item.shortLabel}
              </Button>
            )
          })}
        </div>
      </Field>
    )
  }
  function intInRange(raw: string | null, min: number, max: number) {
    const n = raw ? Number.parseInt(raw, 10) : NaN
    return Number.isInteger(n) && n >= min && n <= max ? n : null
  }

  return (
    <FieldGroup>
      {selectField(
        'frequency',
        'Fréquence',
        props.allowImmediate ? INTAKE_ITEMS : RECURRENCE_ITEMS,
        value.frequency,
        (next) => {
          if (!next) return
          if (props.allowImmediate) {
            props.onChange(
              switchScheduleFrequency(props.value, next as IntakeNotificationSchedule['frequency'])
            )
          } else {
            props.onChange(
              switchScheduleFrequency(props.value, next as RecurrenceSchedule['frequency'])
            )
          }
        },
        true
      )}
      {value.frequency === 'hourly'
        ? selectField('minute', 'Minute', MINUTE_ITEMS, String(value.minute), (next) => {
            const minute = intInRange(next, 0, 59)
            if (minute !== null) onChange({ ...value, minute })
          })
        : null}
      {value.frequency === 'weekly'
        ? toggleGrid('weekly', WEEKDAYS, value.days, (day) => {
            const days = toggleInSet(value.days, day)
            if (days) onChange({ ...value, days })
          })
        : null}
      {value.frequency === 'months'
        ? toggleGrid('months', MONTHS, value.months, (month) => {
            const months = toggleInSet(value.months, month)
            if (months) onChange({ ...value, months })
          })
        : null}
      {value.frequency === 'monthly' || value.frequency === 'months'
        ? selectField('day', 'Jour', MONTH_DAY_ITEMS, String(value.dayOfMonth), (next) => {
            const dayOfMonth = intInRange(next, 1, 28)
            if (dayOfMonth !== null) onChange({ ...value, dayOfMonth })
          })
        : null}
      {value.frequency !== 'none' &&
      value.frequency !== 'immediate' &&
      value.frequency !== 'hourly' ? (
        <Field orientation="horizontal">
          <FieldLabel htmlFor={`${idPrefix}-time`}>Heure</FieldLabel>
          <Input
            id={`${idPrefix}-time`}
            aria-label="Heure"
            type="time"
            className="w-48"
            value={`${pad2(value.hour)}:${pad2(value.minute)}`}
            onMouseDown={(e) => {
              e.preventDefault()
              e.currentTarget.focus()
            }}
            onChange={(e) => {
              const m = TIME_RE.exec(e.target.value)
              if (m)
                onChange({
                  ...value,
                  hour: Number(m[1]),
                  minute: Number(m[2])
                })
            }}
          />
        </Field>
      ) : null}
      {isRecurrenceSchedule(value) ? (
        <FieldDescription>{formatScheduleSummary(value)}</FieldDescription>
      ) : null}
    </FieldGroup>
  )
}
