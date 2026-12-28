import {
  type Capability,
  isAiWritableModule,
  normalizeCapabilities,
  type StaticCapability
} from '@pierre/shared/access'
import { ACTIVITY_MODULES, type ActivityModule } from '@pierre/shared/activities'
import { isKnowledgeSourceConfigured, type KnowledgeSource } from '@pierre/shared/knowledge'
import {
  businessModuleForActivityModule,
  type BusinessModuleId,
  LEASE_WRITER_MODULES
} from '@pierre/shared/modules'
import { useId } from 'react'

import { Checkbox } from '@/shared/components/ui/checkbox'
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

type StaticCapabilityMeta = {
  id: StaticCapability
  label: string
  description: string
}

const PUBLIC_CAPABILITY_ITEMS: readonly StaticCapabilityMeta[] = [
  {
    id: 'knowledge:reference',
    label: 'Base de référence HLM',
    description: 'Base documentaire générale HLM embarquée dans PIERRE.'
  },
  {
    id: 'knowledge:public',
    label: 'Sources publiques de l’Encyclopédie',
    description: 'Tous les documents et tableaux classés « Public » dans l’Encyclopédie.'
  }
]

const INTERNAL_CAPABILITY_ITEMS: readonly StaticCapabilityMeta[] = [
  {
    id: 'records',
    label: 'Données métier (sans PII)',
    description:
      'Tables Core Data HLM (dont écritures comptables), activités des dossiers autorisés et chronologie.'
  },
  {
    id: 'activities:write',
    label: 'Publication d’activités (@agent)',
    description:
      'Autorise l’assistant à consigner des notes et des tâches sur les dossiers des modules habilités.'
  },
  {
    id: 'knowledge:reference',
    label: 'Base de référence HLM',
    description: 'Base documentaire générale HLM embarquée dans PIERRE.'
  },
  {
    id: 'knowledge:public',
    label: 'Sources publiques',
    description: 'Toutes les sources de l’Encyclopédie classées « Public ».'
  },
  {
    id: 'knowledge:internal',
    label: 'Sources internes',
    description:
      'Toutes les sources de l’Encyclopédie classées « Interne ». Décochez pour cibler uniquement des sources restreintes.'
  }
]

export type OwnerCapabilityBounds = {
  canUseRecords: boolean
  canWriteActivities: boolean
  writableModules: ActivityModule[]
}

export function ownerCapabilityBounds(
  moduleIds: readonly BusinessModuleId[]
): OwnerCapabilityBounds {
  const canUseRecords = moduleIds.length > 0
  const writableModules = ACTIVITY_MODULES.filter((module) => {
    if (!isAiWritableModule(module)) return false
    if (module === 'bail') {
      return LEASE_WRITER_MODULES.some((id) => moduleIds.includes(id))
    }
    const businessModule = businessModuleForActivityModule(module)
    return businessModule !== null && moduleIds.includes(businessModule)
  })
  return {
    canUseRecords,
    canWriteActivities: canUseRecords && writableModules.length > 0,
    writableModules
  }
}

export function clampCapabilitiesForOwner(
  capabilities: readonly Capability[],
  bounds: OwnerCapabilityBounds
): Capability[] {
  return normalizeCapabilities(
    capabilities.filter((cap) => {
      if (cap === 'records' && !bounds.canUseRecords) return false
      if (cap === 'activities:write' && !bounds.canWriteActivities) return false
      return true
    }),
    'internal'
  )
}

export type CapabilitiesEditorProps = {
  scope: 'public' | 'internal'
  value: readonly Capability[]
  sources?: readonly KnowledgeSource[]
  allowRecords?: boolean
  allowActivitiesWrite?: boolean
  recordsDisabledReason?: string
  activitiesWriteDisabledReason?: string
  description?: string
  error?: string
  embedded?: boolean
  legend?: string
  onChange: (next: Capability[]) => void
}

export function CapabilitiesEditor({
  scope,
  value,
  sources,
  allowRecords = true,
  allowActivitiesWrite = true,
  recordsDisabledReason,
  activitiesWriteDisabledReason,
  description,
  error,
  embedded = false,
  legend = 'Capacités et connaissances',
  onChange
}: CapabilitiesEditorProps) {
  const prefix = useId()
  const normalized = normalizeCapabilities(value, scope)
  const selected = new Set<Capability>(normalized)
  const items = scope === 'public' ? PUBLIC_CAPABILITY_ITEMS : INTERNAL_CAPABILITY_ITEMS

  const targetedVisibility = scope === 'public' ? 'public' : 'restricted'
  const showTargetedSources =
    sources !== undefined && (scope === 'internal' || !selected.has('knowledge:public'))
  const targetedSources = showTargetedSources
    ? sources
        .filter((s) => s.coreDataTable === null && s.visibility === targetedVisibility)
        .toSorted((a, b) => a.title.localeCompare(b.title, 'fr'))
    : []

  const hiddenSourceCount =
    sources === undefined ? normalized.filter((cap) => cap.startsWith('source:')).length : 0

  function toggleCapability(cap: Capability, checked: boolean) {
    const next = new Set<Capability>(normalized)
    if (checked) next.add(cap)
    else next.delete(cap)
    onChange(normalizeCapabilities([...next], scope))
  }

  const body = (
    <FieldGroup>
      {description ? <FieldDescription>{description}</FieldDescription> : null}
      <FieldGroup>
        {items.map((item) => {
          const isDisabled =
            (item.id === 'records' && !allowRecords) ||
            (item.id === 'activities:write' && !allowActivitiesWrite)
          const disabledReason =
            item.id === 'records' && !allowRecords
              ? recordsDisabledReason
              : item.id === 'activities:write' && !allowActivitiesWrite
                ? activitiesWriteDisabledReason
                : undefined
          const checked = !isDisabled && selected.has(item.id)
          return (
            <Field
              key={item.id}
              orientation="horizontal"
              data-disabled={isDisabled ? true : undefined}
            >
              <Checkbox
                id={`${prefix}-${item.id}`}
                checked={checked}
                disabled={isDisabled}
                onCheckedChange={(nextChecked) => toggleCapability(item.id, nextChecked)}
              />
              <FieldContent>
                <FieldLabel htmlFor={`${prefix}-${item.id}`}>{item.label}</FieldLabel>
                <FieldDescription>{disabledReason ?? item.description}</FieldDescription>
              </FieldContent>
            </Field>
          )
        })}
      </FieldGroup>

      {showTargetedSources ? (
        <FieldSet>
          <FieldLegend variant="label">
            {scope === 'public' ? 'Sources publiques ciblées' : 'Sources restreintes ciblées'}
          </FieldLegend>
          {targetedSources.length === 0 ? (
            <FieldDescription>
              {scope === 'public'
                ? 'Aucune source classée « Public » dans l’Encyclopédie.'
                : 'Aucune source classée « Restreint » dans l’Encyclopédie.'}
            </FieldDescription>
          ) : (
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
              {targetedSources.map((source) => {
                const configured = isKnowledgeSourceConfigured(source)
                const cap: Capability = `source:${source.id}`
                return (
                  <Field
                    key={source.id}
                    orientation="horizontal"
                    data-disabled={!configured ? true : undefined}
                  >
                    <Checkbox
                      id={`${prefix}-source-${source.id}`}
                      checked={selected.has(cap)}
                      disabled={!configured}
                      onCheckedChange={(nextChecked) => toggleCapability(cap, nextChecked)}
                    />
                    <FieldLabel htmlFor={`${prefix}-source-${source.id}`}>
                      {source.title}
                      {!configured ? ' (à configurer)' : ''}
                    </FieldLabel>
                  </Field>
                )
              })}
            </div>
          )}
        </FieldSet>
      ) : hiddenSourceCount > 0 ? (
        <FieldDescription>
          {hiddenSourceCount}{' '}
          {hiddenSourceCount > 1
            ? 'sources restreintes ciblées conservées.'
            : 'source restreinte ciblée conservée.'}
        </FieldDescription>
      ) : null}

      {error ? <FieldError>{error}</FieldError> : null}
    </FieldGroup>
  )

  return embedded ? (
    <FieldSet>
      <FieldLegend>{legend}</FieldLegend>
      {body}
    </FieldSet>
  ) : (
    body
  )
}
