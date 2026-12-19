import { coreDataContractForFilename } from '@pierre/shared/core-data'
import { isKnowledgeSourceConfigured } from '@pierre/shared/knowledge'
import { useId } from 'react'

import { Checkbox } from '@/shared/components/ui/checkbox'
import {
  Field,
  FieldDescription,
  FieldError,
  FieldGroup,
  FieldLabel,
  FieldLegend,
  FieldSet
} from '@/shared/components/ui/field'
import type { KnowledgeSource } from '@/shared/types/knowledge'

import { AdminSection } from './admin-document-layout'

type ModuleKnowledgeCardProps = {
  sources: readonly KnowledgeSource[]
  selectedIds: ReadonlySet<string>
  isPublicChatbot?: boolean
  embedded?: boolean
  disabled?: boolean
  error?: string
  onToggle: (sourceId: string, checked: boolean) => void
}

function sourceLabel(source: KnowledgeSource): string {
  const core = coreDataContractForFilename(source.originalName)
  if (core) return `${core.label} (${core.table})`
  return source.title
}

export function ModuleKnowledgeCard({
  sources,
  selectedIds,
  isPublicChatbot = false,
  embedded = false,
  disabled = false,
  error,
  onToggle
}: ModuleKnowledgeCardProps) {
  const idPrefix = useId()
  const coreData = isPublicChatbot ? [] : sources.filter((source) => source.coreDataTable !== null)
  const intakes = sources.filter((source) => source.fileType === 'intake')
  const other = sources.filter(
    (source) => source.coreDataTable === null && source.fileType !== 'intake'
  )

  const groups = [
    { key: 'core', legend: 'Core Data HLM', items: coreData },
    { key: 'intakes', legend: 'Collectes', items: intakes },
    { key: 'other', legend: 'Documents et tableurs', items: other }
  ].filter((group) => group.items.length > 0)

  const body = (
    <FieldGroup>
      <FieldDescription>
        Sources de l’Encyclopédie accessibles à l’assistant. Les fichiers et les imports Core Data
        se gèrent dans Administration → Encyclopédie.
      </FieldDescription>
      {groups.length === 0 ? (
        <FieldDescription>Aucune source disponible dans l’Encyclopédie.</FieldDescription>
      ) : (
        groups.map((group) => (
          <FieldSet key={group.key}>
            <FieldLegend variant="label">{group.legend}</FieldLegend>
            <div className="grid grid-cols-2 gap-2">
              {group.items.map((source) => {
                const configured = isKnowledgeSourceConfigured(source)
                const checked = selectedIds.has(source.id)
                return (
                  <Field
                    key={source.id}
                    orientation="horizontal"
                    data-disabled={disabled || !configured ? true : undefined}
                  >
                    <Checkbox
                      id={`${idPrefix}-${source.id}`}
                      checked={checked}
                      disabled={disabled || !configured}
                      onCheckedChange={(next) => onToggle(source.id, next === true)}
                    />
                    <FieldLabel htmlFor={`${idPrefix}-${source.id}`}>
                      {sourceLabel(source)}
                      {!configured ? ' (à configurer)' : ''}
                    </FieldLabel>
                  </Field>
                )
              })}
            </div>
          </FieldSet>
        ))
      )}
      {error ? <FieldError>{error}</FieldError> : null}
    </FieldGroup>
  )

  if (embedded) {
    return (
      <FieldSet>
        <FieldLegend>Connaissances</FieldLegend>
        {body}
      </FieldSet>
    )
  }

  return (
    <AdminSection id="setup-knowledge" title="Connaissances">
      {body}
    </AdminSection>
  )
}
