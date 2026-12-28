import { Building2, Handshake, Home, User } from 'lucide-react'
import { type ComponentType, useId } from 'react'

import {
  ABOUT_SUBJECTS,
  ABOUT_SUBJECTS_CONFIG,
  type AboutSubject,
  isValidAboutSubject
} from '@/features/about/lib/about-form'
import { ChoiceTile } from '@/shared/components/choice-tile'
import { Field, FieldDescription, FieldLabel } from '@/shared/components/ui/field'
import { RadioGroup, RadioGroupItem } from '@/shared/components/ui/radio-group'

const SUBJECT_ICONS: Record<
  AboutSubject,
  ComponentType<{ className?: string; strokeWidth?: number }>
> = {
  locataire: User,
  client: Handshake,
  lot: Home,
  batiment: Building2
}

export function AboutSubjectCards({
  value,
  onValueChange
}: {
  value: AboutSubject
  onValueChange: (value: AboutSubject) => void
}) {
  const baseId = useId()

  return (
    <Field>
      <FieldLabel id={`${baseId}-label`}>Objet de la synthèse</FieldLabel>
      <FieldDescription id={`${baseId}-description`}>
        De quoi souhaitez-vous une synthèse&nbsp;?
      </FieldDescription>
      <RadioGroup
        value={value}
        aria-label="Objet de la synthèse"
        aria-labelledby={`${baseId}-label`}
        aria-describedby={`${baseId}-description`}
        onValueChange={(v: unknown) => {
          if (typeof v === 'string' && isValidAboutSubject(v)) onValueChange(v)
        }}
        className="grid-cols-2"
      >
        {ABOUT_SUBJECTS.map((subject) => {
          const id = `${baseId}-${subject}`
          const Icon = SUBJECT_ICONS[subject]
          return (
            <ChoiceTile
              key={subject}
              as="label"
              htmlFor={id}
              interactive
              selected={value === subject}
              icon={<Icon className="size-4" strokeWidth={1.5} />}
              title={ABOUT_SUBJECTS_CONFIG[subject].title}
              signal={<RadioGroupItem value={subject} id={id} />}
            />
          )
        })}
      </RadioGroup>
    </Field>
  )
}
