import {
  INTAKE_LONG_TEXT_MAX,
  INTAKE_MAX_FILE_BYTES,
  INTAKE_MIME_LABELS,
  INTAKE_SHORT_TEXT_MAX,
  type IntakeField,
  intakeFieldColumnName,
  type IntakeInputField
} from '@pierre/shared/intakes'
import { type ComponentProps, Fragment, type ReactNode } from 'react'

import { Checkbox } from '@/shared/components/ui/checkbox'
import {
  Combobox,
  ComboboxContent,
  ComboboxEmpty,
  ComboboxInput,
  ComboboxItem,
  ComboboxList
} from '@/shared/components/ui/combobox'
import {
  Field,
  FieldContent,
  FieldDescription,
  FieldError,
  FieldGroup,
  FieldLabel,
  FieldLegend,
  FieldSet
} from '@/shared/components/ui/field'
import { Input } from '@/shared/components/ui/input'
import { RadioGroup, RadioGroupItem } from '@/shared/components/ui/radio-group'
import { Textarea } from '@/shared/components/ui/textarea'
import { formatAttachmentBytes } from '@/shared/lib/attachment-files'

export type IntakeFormLayout = 'rows' | 'stacked'
export type IntakeSectionGroup = {
  title?: string
  description?: string
  fields: Array<{ field: IntakeInputField; index: number }>
}

const SIMPLE_INPUT_PROPS: Record<
  'short_text' | 'number' | 'date' | 'datetime' | 'email' | 'phone',
  Partial<ComponentProps<typeof Input>>
> = {
  short_text: { type: 'text', maxLength: INTAKE_SHORT_TEXT_MAX },
  number: { type: 'number', step: 'any' },
  date: { type: 'date' },
  datetime: { type: 'datetime-local' },
  email: {
    type: 'email',
    autoComplete: 'email',
    placeholder: 'nom@exemple.fr'
  },
  phone: {
    type: 'tel',
    inputMode: 'tel',
    autoComplete: 'tel',
    placeholder: '06 12 34 56 78'
  }
}

export function groupIntakeFieldsBySection(fields: readonly IntakeField[]): IntakeSectionGroup[] {
  const groups: IntakeSectionGroup[] = []
  let current: IntakeSectionGroup | null = null
  fields.forEach((field, index) => {
    if (field.type === 'section') {
      groups.push(
        (current = {
          title: field.label,
          description: field.description,
          fields: []
        })
      )
      return
    }
    if (!current) groups.push((current = { fields: [] }))
    current.fields.push({ field, index })
  })
  return groups
}

export function IntakeNoticeCard({ notice }: { notice: string }) {
  return (
    <FieldDescription className="[font-size:12px] leading-4 whitespace-pre-wrap">
      {notice}
    </FieldDescription>
  )
}

function renderControl(
  field: Exclude<IntakeInputField, { type: 'checkbox' }>,
  fieldId: string,
  col: string,
  disabled: boolean,
  invalid: boolean,
  onClear?: () => void
): ReactNode {
  const name = disabled ? undefined : col
  const required = !disabled && Boolean(field.required)
  const ariaInvalid = invalid || undefined
  const base = {
    id: fieldId,
    name,
    disabled,
    required,
    'aria-invalid': ariaInvalid
  }

  if (field.type === 'long_text') {
    return <Textarea {...base} rows={4} maxLength={INTAKE_LONG_TEXT_MAX} onChange={onClear} />
  }
  if (field.type === 'file') {
    const maxFiles = field.maxFiles ?? 1
    const maxSize = formatAttachmentBytes(
      Math.min(field.maxFileBytes ?? INTAKE_MAX_FILE_BYTES, INTAKE_MAX_FILE_BYTES)
    )
    return (
      <div className="flex flex-col gap-1.5">
        <Input
          {...base}
          type="file"
          accept={field.accept.join(',')}
          multiple={maxFiles > 1}
          onChange={onClear}
        />
        <FieldDescription>
          {`${field.accept.map((m) => INTAKE_MIME_LABELS[m]).join(', ')} · ${maxFiles > 1 ? `jusqu’à ${maxFiles} fichiers` : '1 fichier'} · ${maxSize} max par fichier`}
        </FieldDescription>
      </div>
    )
  }
  if (field.type === 'single_choice' || field.type === 'multiple_choice') {
    const clean = field.options.map((o) => o.trim()).filter(Boolean)
    const isRadio = field.type === 'single_choice' && field.display === 'radio'
    if (field.type === 'multiple_choice' || isRadio) {
      const options = isRadio ? [...new Set(clean)] : clean
      const items = options.map((opt, i) => (
        <div key={`${opt}-${i}`} className="flex items-center gap-2">
          {isRadio ? (
            <RadioGroupItem
              id={`${fieldId}-${i}`}
              value={opt}
              disabled={disabled}
              aria-invalid={ariaInvalid}
            />
          ) : (
            <Checkbox
              id={`${fieldId}-${i}`}
              name={name}
              value={opt}
              disabled={disabled}
              aria-invalid={ariaInvalid}
              onCheckedChange={onClear}
            />
          )}
          <FieldLabel htmlFor={`${fieldId}-${i}`}>{opt}</FieldLabel>
        </div>
      ))
      return isRadio ? (
        <RadioGroup name={name} disabled={disabled} required={required} onValueChange={onClear}>
          {items}
        </RadioGroup>
      ) : (
        <div className="flex flex-col gap-2">{items}</div>
      )
    }
    return (
      <Combobox
        items={[...new Set(clean)]}
        autoHighlight
        name={name}
        disabled={disabled}
        required={required}
        onValueChange={onClear}
      >
        <ComboboxInput
          id={fieldId}
          className="w-full"
          placeholder="Rechercher ou sélectionner…"
          showClear
          disabled={disabled}
          aria-invalid={ariaInvalid}
        />
        <ComboboxContent>
          <ComboboxEmpty>Aucun résultat.</ComboboxEmpty>
          <ComboboxList>
            {(opt: string) => (
              <ComboboxItem key={opt} value={opt}>
                {opt}
              </ComboboxItem>
            )}
          </ComboboxList>
        </ComboboxContent>
      </Combobox>
    )
  }
  return <Input {...base} {...SIMPLE_INPUT_PROPS[field.type]} onChange={onClear} />
}

function IntakeFieldRow({
  field,
  index,
  layout,
  disabled,
  error,
  onClearError
}: {
  field: IntakeInputField
  index: number
  layout: IntakeFormLayout
  disabled: boolean
  error?: string
  onClearError?: (key: string) => void
}) {
  const col = intakeFieldColumnName(field.label)
  const fieldId = `${disabled ? 'intake-preview' : 'field'}-${index}-${col || index}`
  const invalid = Boolean(error)
  const isCheckbox = field.type === 'checkbox'
  const isChoiceList =
    field.type === 'multiple_choice' ||
    (field.type === 'single_choice' && field.display === 'radio')
  const multiline = isChoiceList || field.type === 'long_text' || field.type === 'file'
  const onClear = disabled ? undefined : () => onClearError?.(col)
  const content = (
    <FieldContent>
      <FieldLabel htmlFor={isChoiceList ? undefined : fieldId}>
        {field.label || (isCheckbox ? 'Case à cocher' : 'Champ sans libellé')}
        {field.required ? (
          <span className="text-destructive" aria-hidden="true">
            *
          </span>
        ) : null}
      </FieldLabel>
      {field.description ? <FieldDescription>{field.description}</FieldDescription> : null}
      {isCheckbox ? <FieldError>{error}</FieldError> : null}
    </FieldContent>
  )

  return (
    <Field
      orientation={isCheckbox || layout !== 'stacked' ? 'horizontal' : 'vertical'}
      data-field-key={col}
      data-invalid={invalid || undefined}
      className={!isCheckbox && layout !== 'stacked' && multiline ? 'md:items-start' : undefined}
    >
      {isCheckbox ? (
        <>
          <Checkbox
            id={fieldId}
            name={disabled ? undefined : col}
            value="1"
            disabled={disabled}
            required={!disabled && Boolean(field.required)}
            aria-invalid={invalid || undefined}
            onCheckedChange={onClear}
          />
          {content}
        </>
      ) : (
        <>
          {content}
          <div className="flex min-w-0 flex-col gap-1.5">
            {renderControl(field, fieldId, col, disabled, invalid, onClear)}
            <FieldError>{error}</FieldError>
          </div>
        </>
      )}
    </Field>
  )
}

export function IntakeSectionCards({
  sections,
  layout = 'rows',
  disabled = false,
  fieldErrors,
  onClearError
}: {
  sections: readonly IntakeSectionGroup[]
  layout?: IntakeFormLayout
  disabled?: boolean
  fieldErrors?: Readonly<Record<string, string>>
  onClearError?: (key: string) => void
}) {
  return (
    <>
      {sections.map((section, idx) => {
        const fields =
          section.fields.length > 0 ? (
            <FieldGroup variant={layout === 'stacked' ? undefined : 'rows'}>
              {section.fields.map(({ field, index }) => {
                const col = intakeFieldColumnName(field.label)
                return (
                  <IntakeFieldRow
                    key={`${index}-${col}`}
                    field={field}
                    index={index}
                    layout={layout}
                    disabled={disabled}
                    error={fieldErrors?.[col]}
                    onClearError={onClearError}
                  />
                )
              })}
            </FieldGroup>
          ) : null
        if (!section.title && !section.description) return <Fragment key={idx}>{fields}</Fragment>
        return (
          <FieldSet key={idx}>
            {section.title ? <FieldLegend>{section.title}</FieldLegend> : null}
            {section.description ? (
              <FieldDescription>{section.description}</FieldDescription>
            ) : null}
            {fields}
          </FieldSet>
        )
      })}
    </>
  )
}

function IntakeLogo({ src }: { src: string | null }) {
  return src ? (
    <img
      src={src}
      alt=""
      decoding="async"
      className="h-10 w-auto max-w-full self-start object-contain"
    />
  ) : null
}

export function IntakeFormHeader({
  logoSrc,
  description,
  as: Wrapper = 'header'
}: {
  logoSrc: string | null
  description?: string | null
  as?: 'header' | 'div'
}) {
  const trimmed = description?.trim() || ''
  if (!logoSrc && !trimmed) return null
  return (
    <Wrapper className="flex flex-col gap-4">
      <IntakeLogo src={logoSrc} />
      {trimmed ? (
        <p className="text-muted-foreground font-serif text-base leading-6 text-pretty whitespace-pre-wrap">
          {trimmed}
        </p>
      ) : null}
    </Wrapper>
  )
}
