import {
  INTAKE_ALLOWED_MIMES,
  INTAKE_FIELD_TYPE_LABELS,
  INTAKE_FIELD_TYPES,
  INTAKE_MAX_FIELDS,
  INTAKE_MAX_FILE_BYTES,
  INTAKE_MAX_FILES_PER_FIELD,
  INTAKE_MIME_LABELS,
  type IntakeField,
  intakeFieldColumnName,
  type IntakeFieldType,
  isIntakeInputField
} from '@pierre/shared/intakes'
import { Copy, Lock, Plus } from 'lucide-react'
import { type ReactNode, useState } from 'react'

import {
  createDefaultField,
  createDraftIntakeField,
  type DraftIntakeField,
  duplicateDraftIntakeField
} from '@/features/intakes/lib/intake-ui'
import {
  CheckboxGroupField,
  IconTooltipButton,
  ReorderButtons,
  SelectField
} from '@/shared/components/form-fields'
import { Badge } from '@/shared/components/ui/badge'
import { Button } from '@/shared/components/ui/button'
import { Checkbox } from '@/shared/components/ui/checkbox'
import { Field, FieldDescription, FieldLabel } from '@/shared/components/ui/field'
import { Input } from '@/shared/components/ui/input'
import { Textarea } from '@/shared/components/ui/textarea'

const ONE_MIB = 1024 * 1024
const MAX_FILE_MB = Math.floor(INTAKE_MAX_FILE_BYTES / ONE_MIB)
const TYPE_ITEMS = INTAKE_FIELD_TYPES.map((value) => ({
  value,
  label: INTAKE_FIELD_TYPE_LABELS[value]
}))
const DISPLAY_ITEMS = [
  { value: 'select', label: 'Liste déroulante' },
  { value: 'radio', label: 'Boutons radio' }
] as const
const MIME_OPTIONS = INTAKE_ALLOWED_MIMES.map((value) => ({
  value,
  label: INTAKE_MIME_LABELS[value]
}))

type LabeledProps = {
  id?: string
  label: ReactNode
  desc?: string
  className?: string
  children: ReactNode
}
function Labeled({ id, label, desc, className, children }: LabeledProps) {
  return (
    <Field className={className}>
      <FieldLabel htmlFor={id}>{label}</FieldLabel>
      {children}
      {desc ? <FieldDescription>{desc}</FieldDescription> : null}
    </Field>
  )
}

type NumProps = {
  id: string
  label: string
  hint: string
  value: number
  max: number
  disabled: boolean
  onChange: (n: number) => void
}
function NumberInput({ id, label, hint, value, max, disabled, onChange }: NumProps) {
  return (
    <Labeled id={id} label={label} desc={hint}>
      <Input
        id={id}
        type="number"
        min={1}
        max={max}
        disabled={disabled}
        value={value}
        onChange={(e) => {
          const n = Number.parseInt(e.target.value, 10)
          if (Number.isFinite(n)) onChange(n)
        }}
        onBlur={(e) => {
          const n = Number.parseInt(e.target.value, 10)
          onChange(Number.isFinite(n) ? Math.min(max, Math.max(1, n)) : value)
        }}
      />
    </Labeled>
  )
}

export function IntakeFieldEditor({
  entries,
  onChange,
  isPublished,
  disabled = false
}: {
  entries: DraftIntakeField[]
  onChange: (entries: DraftIntakeField[]) => void
  isPublished: boolean
  disabled?: boolean
}) {
  const [newType, setNewType] = useState<IntakeFieldType>('short_text')
  function update(i: number, field: IntakeField) {
    return onChange(entries.map((e, idx) => (idx === i ? { ...e, field } : e)))
  }

  function changeType(i: number, nextType: IntakeFieldType) {
    const entry = entries[i]
    if (!entry || entry.locked || entry.field.type === nextType) return
    const cur = entry.field
    const fresh = createDefaultField(nextType)
    fresh.label = cur.label
    fresh.description = cur.description
    if (isIntakeInputField(fresh) && isIntakeInputField(cur)) fresh.required = cur.required
    if (
      (fresh.type === 'single_choice' || fresh.type === 'multiple_choice') &&
      (cur.type === 'single_choice' || cur.type === 'multiple_choice')
    ) {
      fresh.options = [...cur.options]
    }
    update(i, fresh)
  }

  function move(i: number, delta: -1 | 1) {
    const target = i + delta
    if (target < 0 || target >= entries.length) return
    const next = [...entries]
    const [item] = next.splice(i, 1)
    if (item) {
      next.splice(target, 0, item)
      onChange(next)
    }
  }

  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-col gap-1">
        <p className="text-sm font-medium">
          Champs du formulaire{' '}
          <span className="text-muted-foreground font-normal tabular-nums">
            ({entries.length}/{INTAKE_MAX_FIELDS})
          </span>
        </p>
        {isPublished ? (
          <FieldDescription>
            Sur une collecte publiée, le libellé et le type des champs existants sont figés. Vous
            pouvez réordonner, retirer un champ ou en ajouter de nouveaux.
          </FieldDescription>
        ) : null}
      </div>

      {entries.length === 0 ? (
        <FieldDescription>Aucun champ. Ajoutez au moins un champ ci-dessous.</FieldDescription>
      ) : (
        <div className="divide-border/60 border-border/60 flex flex-col divide-y border-t border-b">
          {entries.map((entry, index) => {
            const { key, locked, field } = entry
            const colName = isIntakeInputField(field) ? intakeFieldColumnName(field.label) : ''
            const maxMb =
              field.type === 'file'
                ? Math.round((field.maxFileBytes ?? INTAKE_MAX_FILE_BYTES) / ONE_MIB)
                : 1
            return (
              <div key={key} className="flex flex-col gap-3 py-3">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex min-w-0 items-center gap-2">
                    <span className="text-muted-foreground text-xs font-medium tabular-nums">
                      #{index + 1}
                    </span>
                    {locked ? (
                      <Badge variant="outline">
                        <Lock data-icon="inline-start" aria-hidden />
                        Publié
                      </Badge>
                    ) : null}
                    {colName ? (
                      <code className="text-muted-foreground truncate text-xs">{colName}</code>
                    ) : null}
                  </div>
                  <div className="flex items-center gap-0.5">
                    <IconTooltipButton
                      label="Dupliquer le champ"
                      size="icon-xs"
                      disabled={disabled || entries.length >= INTAKE_MAX_FIELDS}
                      onClick={() =>
                        onChange(entries.toSpliced(index + 1, 0, duplicateDraftIntakeField(entry)))
                      }
                    >
                      <Copy />
                    </IconTooltipButton>
                    <ReorderButtons
                      index={index}
                      total={entries.length}
                      disabled={disabled}
                      onMoveUp={() => move(index, -1)}
                      onMoveDown={() => move(index, 1)}
                      onDelete={() => onChange(entries.filter((_, i) => i !== index))}
                      deleteLabel="Retirer le champ"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <Labeled id={`field-type-${key}`} label="Type">
                    <SelectField
                      id={`field-type-${key}`}
                      value={field.type}
                      items={TYPE_ITEMS}
                      disabled={disabled || locked}
                      onValueChange={(nextType) => changeType(index, nextType)}
                    />
                  </Labeled>
                  <Labeled id={`field-label-${key}`} label="Libellé">
                    <Input
                      id={`field-label-${key}`}
                      value={field.label}
                      disabled={disabled || locked}
                      placeholder={
                        field.type === 'section' ? 'Titre de section' : 'Ex. Numéro de contrat'
                      }
                      onChange={(e) => update(index, { ...field, label: e.target.value })}
                    />
                  </Labeled>
                </div>

                <div className="flex flex-col gap-3 sm:flex-row sm:items-end">
                  <Labeled
                    id={`field-desc-${key}`}
                    label="Texte d’aide (optionnel)"
                    className="min-w-0 flex-1"
                  >
                    <Input
                      id={`field-desc-${key}`}
                      value={field.description ?? ''}
                      disabled={disabled}
                      placeholder="Indication affichée sous le libellé"
                      onChange={(e) => update(index, { ...field, description: e.target.value })}
                    />
                  </Labeled>
                  {isIntakeInputField(field) ? (
                    <Field orientation="horizontal" className="mb-1.5 w-fit">
                      <Checkbox
                        id={`field-req-${key}`}
                        checked={Boolean(field.required)}
                        disabled={disabled}
                        onCheckedChange={(checked) =>
                          update(index, { ...field, required: checked })
                        }
                      />
                      <FieldLabel htmlFor={`field-req-${key}`}>Obligatoire</FieldLabel>
                    </Field>
                  ) : null}
                </div>

                {field.type === 'single_choice' ? (
                  <Labeled id={`field-display-${key}`} label="Affichage">
                    <SelectField
                      id={`field-display-${key}`}
                      value={field.display ?? 'select'}
                      items={DISPLAY_ITEMS}
                      disabled={disabled}
                      className="w-56"
                      onValueChange={(display) => update(index, { ...field, display })}
                    />
                  </Labeled>
                ) : null}

                {field.type === 'single_choice' || field.type === 'multiple_choice' ? (
                  <Labeled
                    id={`field-options-${key}`}
                    label={
                      <>
                        Options{' '}
                        <span className="text-muted-foreground font-normal tabular-nums">
                          ({field.options.filter((o) => o.trim().length > 0).length})
                        </span>
                      </>
                    }
                    desc="Une option par ligne. Les lignes vides sont ignorées."
                  >
                    <Textarea
                      id={`field-options-${key}`}
                      dictation={false}
                      rows={4}
                      disabled={disabled}
                      placeholder={'Option 1\nOption 2'}
                      className="max-h-60 overflow-y-auto"
                      value={field.options.join('\n')}
                      onChange={(e) =>
                        update(index, {
                          ...field,
                          options: e.target.value.split(/\r?\n/)
                        })
                      }
                    />
                  </Labeled>
                ) : null}

                {field.type === 'file' ? (
                  <div className="flex flex-col gap-3">
                    <Labeled label="Formats acceptés">
                      <CheckboxGroupField
                        options={MIME_OPTIONS}
                        selected={field.accept}
                        disabled={disabled}
                        columnsClass="grid-cols-2 sm:grid-cols-3"
                        onChange={(accept) => update(index, { ...field, accept })}
                      />
                    </Labeled>
                    <div className="grid grid-cols-2 gap-3">
                      <NumberInput
                        id={`field-maxfiles-${key}`}
                        label="Nombre max de fichiers"
                        hint={`1 à ${INTAKE_MAX_FILES_PER_FIELD}`}
                        value={field.maxFiles ?? 1}
                        max={INTAKE_MAX_FILES_PER_FIELD}
                        disabled={disabled}
                        onChange={(maxFiles) => update(index, { ...field, maxFiles })}
                      />
                      <NumberInput
                        id={`field-maxsize-${key}`}
                        label="Taille max par fichier (Mo)"
                        hint={`1 à ${MAX_FILE_MB} Mo`}
                        value={maxMb}
                        max={MAX_FILE_MB}
                        disabled={disabled}
                        onChange={(mb) =>
                          update(index, {
                            ...field,
                            maxFileBytes: mb * ONE_MIB
                          })
                        }
                      />
                    </div>
                  </div>
                ) : null}
              </div>
            )
          })}
        </div>
      )}

      {!disabled ? (
        <div className="flex flex-wrap items-center gap-2 pt-1">
          <SelectField
            value={newType}
            items={TYPE_ITEMS}
            className="w-56"
            onValueChange={setNewType}
          />
          <Button
            type="button"
            variant="outline"
            disabled={entries.length >= INTAKE_MAX_FIELDS}
            onClick={() => onChange([...entries, createDraftIntakeField(newType)])}
          >
            <Plus data-icon="inline-start" />
            Ajouter un champ
          </Button>
        </div>
      ) : null}
    </div>
  )
}
