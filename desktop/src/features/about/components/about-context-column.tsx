import { ATTACHMENT_SUPPORTED_EXTENSIONS } from '@pierre/shared/attachment-extensions'
import { type ReactNode, useId } from 'react'

import { AboutSubjectCards } from '@/features/about/components/about-subject-cards'
import {
  ABOUT_SUBJECTS_CONFIG,
  ABOUT_YEAR_END,
  ABOUT_YEAR_START,
  type AboutSubject,
  normalizeAboutYears
} from '@/features/about/lib/about-form'
import { AttachmentItems } from '@/shared/components/attachment-items'
import { FileDrop } from '@/shared/components/file-drop'
import {
  Field,
  FieldDescription,
  FieldError,
  FieldGroup,
  FieldLabel
} from '@/shared/components/ui/field'
import { Input } from '@/shared/components/ui/input'
import { Slider } from '@/shared/components/ui/slider'
import { Textarea } from '@/shared/components/ui/textarea'
import { formatNumericRangeLabel } from '@/shared/lib/range-slider'

const ACCEPT = [...ATTACHMENT_SUPPORTED_EXTENSIONS].map((ext) => `.${ext}`).join(',')

export type AboutFormState = {
  subject: AboutSubject
  entityId: string
  years: [number, number]
  context: string
}

export function AboutContextColumn({
  agentName,
  form,
  onPatch,
  files,
  fileErrors,
  onAddFiles,
  onRemoveFile,
  isStreaming,
  primaryAction,
  errMsg
}: {
  agentName: string
  form: AboutFormState
  onPatch: (patch: Partial<AboutFormState>) => void
  files: File[]
  fileErrors: string[]
  onAddFiles: (files: File[]) => void
  onRemoveFile: (index: number) => void
  isStreaming: boolean
  primaryAction: ReactNode
  errMsg: string | null
}) {
  const baseId = useId()
  const { entityLabel, placeholder } = ABOUT_SUBJECTS_CONFIG[form.subject]
  const [rangeFrom, rangeTo] = form.years

  return (
    <div className="bg-background flex h-full min-h-0 min-w-0 flex-1 flex-col overflow-hidden">
      <div className="flex min-h-0 flex-1 flex-col overflow-y-auto px-4 py-4">
        <FieldGroup>
          <AboutSubjectCards
            value={form.subject}
            onValueChange={(subject) => onPatch({ subject })}
          />

          <Field>
            <FieldLabel htmlFor={`${baseId}-id`}>{entityLabel}</FieldLabel>
            <FieldDescription>Identifiant interne</FieldDescription>
            <Input
              id={`${baseId}-id`}
              aria-label={entityLabel}
              type="text"
              inputMode="numeric"
              value={form.entityId}
              onChange={(e) => onPatch({ entityId: e.target.value })}
              placeholder={placeholder}
            />
          </Field>

          <Field>
            <FieldLabel htmlFor={`${baseId}-year`}>Quelle période inclure&nbsp;?</FieldLabel>
            <FieldDescription>Bornes incluses</FieldDescription>
            <div className="flex flex-col gap-2">
              <Slider
                id={`${baseId}-year`}
                min={ABOUT_YEAR_START}
                max={ABOUT_YEAR_END}
                step={1}
                value={[rangeFrom, rangeTo]}
                onValueChange={(values) =>
                  onPatch({
                    years: normalizeAboutYears(Array.isArray(values) ? values : [values])
                  })
                }
                aria-label="Période incluse dans la synthèse"
              />
              <div className="flex items-center justify-between">
                <span className="text-muted-foreground text-xs tabular-nums">
                  {ABOUT_YEAR_START}
                </span>
                <span className="text-xs tabular-nums">
                  {formatNumericRangeLabel(rangeFrom, rangeTo)}
                </span>
                <span className="text-muted-foreground text-xs tabular-nums">{ABOUT_YEAR_END}</span>
              </div>
            </div>
          </Field>

          <Field>
            <FieldLabel htmlFor={`${baseId}-ctx`}>Contexte additionnel</FieldLabel>
            <FieldDescription>
              Optionnel · Précisions utiles pour permettre à {agentName} de générer une synthèse
              pertinente
            </FieldDescription>
            <Textarea
              id={`${baseId}-ctx`}
              aria-label="Contexte additionnel"
              value={form.context}
              onChange={(e) => onPatch({ context: e.target.value })}
              className="resize-y"
            />
          </Field>

          <Field>
            <FieldLabel htmlFor={`${baseId}-files`}>Pièces jointes</FieldLabel>
            <FieldDescription>
              Optionnel · PDF, Office, images ou fichiers texte, jusqu’à 5 fichiers
            </FieldDescription>
            {files.length > 0 ? (
              <AttachmentItems attachments={files} onRemove={onRemoveFile} />
            ) : null}
            <FileDrop
              id={`${baseId}-files`}
              accept={ACCEPT}
              placeholder="Déposez des fichiers ici"
              multiple
              disabled={isStreaming}
              onFiles={onAddFiles}
            />
            <FieldError
              id={`${baseId}-files-errors`}
              errors={fileErrors.map((message) => ({ message }))}
            />
          </Field>

          {errMsg ? <FieldError className="shrink-0">{errMsg}</FieldError> : null}
        </FieldGroup>
      </div>

      <div className="shrink-0 border-t px-4 py-2">{primaryAction}</div>
    </div>
  )
}
