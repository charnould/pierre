import type { TimelineDateFormat } from '@pierre/shared/timeline-date-format'

import { Field, FieldContent, FieldDescription, FieldLabel } from '@/shared/components/ui/field'
import { Switch } from '@/shared/components/ui/switch'

type TimelineDateFormatFieldsProps = {
  idPrefix: string
  value: TimelineDateFormat
  description: string
  disabled?: boolean
  onChange: (next: TimelineDateFormat) => void
}

export function TimelineDateFormatFields({
  idPrefix,
  value,
  description,
  disabled = false,
  onChange
}: TimelineDateFormatFieldsProps) {
  return (
    <>
      <Field orientation="horizontal">
        <FieldContent>
          <FieldLabel htmlFor={`${idPrefix}-timeline-dates`}>Dates dans les frises</FieldLabel>
          <FieldDescription>{description}</FieldDescription>
        </FieldContent>
        <Switch
          id={`${idPrefix}-timeline-dates`}
          checked={value !== 'none'}
          disabled={disabled}
          onCheckedChange={(checked) => onChange(checked ? 'dd/mm' : 'none')}
        />
      </Field>

      {value !== 'none' ? (
        <Field orientation="horizontal">
          <FieldContent>
            <FieldLabel htmlFor={`${idPrefix}-timeline-year`}>
              Afficher l’année (JJ/MM/AA)
            </FieldLabel>
            <FieldDescription>
              Ajoute l’année sur deux chiffres aux dates des frises.
            </FieldDescription>
          </FieldContent>
          <Switch
            id={`${idPrefix}-timeline-year`}
            checked={value === 'dd/mm/yy'}
            disabled={disabled}
            onCheckedChange={(checked) => onChange(checked ? 'dd/mm/yy' : 'dd/mm')}
          />
        </Field>
      ) : null}
    </>
  )
}
