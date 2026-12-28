import type { InsuranceUiSettings } from '@pierre/shared/insurance'
import type { TimelineDateFormat } from '@pierre/shared/timeline-date-format'
import { type ReactNode, useId, useState } from 'react'

import { SettingsRow, SettingsRows, SettingsSection } from '@/shared/components/document-layout'
import { Button } from '@/shared/components/ui/button'
import { FieldDescription } from '@/shared/components/ui/field'
import {
  InputGroup,
  InputGroupAddon,
  InputGroupInput,
  InputGroupText
} from '@/shared/components/ui/input-group'
import { Spinner } from '@/shared/components/ui/spinner'
import { Switch } from '@/shared/components/ui/switch'

type Pair = { warning: number; critical: number }
type Bound = keyof Pair
const BOUNDS = [
  ['warning', 'Alerte dès'],
  ['critical', 'Critique dès']
] as const

export function SwitchRow(p: {
  id: string
  title: string
  description: string
  checked: boolean
  disabled?: boolean
  onChange: (checked: boolean) => void
}) {
  return (
    <SettingsRow title={p.title} description={p.description} htmlFor={p.id}>
      <Switch
        id={p.id}
        className="justify-self-end"
        checked={p.checked}
        disabled={p.disabled}
        onCheckedChange={p.onChange}
      />
    </SettingsRow>
  )
}

export function ActionRow(p: {
  title: string
  description?: string
  label?: ReactNode
  ariaLabel?: string
  disabled?: boolean
  loading?: boolean
  onClick: () => void
}) {
  return (
    <SettingsRow title={p.title} description={p.description}>
      <Button
        type="button"
        variant="outline"
        className="justify-self-end"
        disabled={p.disabled}
        aria-label={p.ariaLabel}
        onClick={p.onClick}
      >
        {p.loading ? <Spinner data-icon="inline-start" aria-hidden /> : null}
        {p.label ?? p.title}
      </Button>
    </SettingsRow>
  )
}

export function ModuleSettingsSection(p: {
  title: string
  description: string
  fmt: TimelineDateFormat
  timelineDesc: string
  disabled?: boolean
  onFmt: (next: TimelineDateFormat) => void
  before?: (id: string) => ReactNode
  children: (id: string) => ReactNode
}) {
  const id = useId()
  return (
    <SettingsSection id={id} title={p.title} spaced>
      <FieldDescription>{p.description}</FieldDescription>
      <SettingsRows>
        {p.before?.(id)}
        <SwitchRow
          id={`${id}-dates`}
          title="Dates dans les frises"
          description={p.timelineDesc}
          checked={p.fmt !== 'none'}
          disabled={p.disabled}
          onChange={(c) => p.onFmt(c ? 'dd/mm' : 'none')}
        />
        {p.fmt !== 'none' ? (
          <SwitchRow
            id={`${id}-year`}
            title="Afficher l’année (JJ/MM/AA)"
            description="Ajoute l’année sur deux chiffres aux dates des frises."
            checked={p.fmt === 'dd/mm/yy'}
            disabled={p.disabled}
            onChange={(c) => p.onFmt(c ? 'dd/mm/yy' : 'dd/mm')}
          />
        ) : null}
        {p.children(id)}
      </SettingsRows>
    </SettingsSection>
  )
}

export function ThresholdPairRow(p: {
  idPrefix: string
  title: string
  description: string
  ariaPrefix: string
  unit: string
  value: Pair
  min: number
  max?: number
  disabled?: boolean
  onChange: (next: Pair) => void
}) {
  const [editing, setEditing] = useState<{ bound: Bound; text: string } | null>(null)
  function update(bound: Bound, text: string) {
    setEditing({ bound, text })
    const n = /^-?\d+$/.test(text.trim()) ? Number(text.trim()) : Number.NaN
    if (!Number.isSafeInteger(n) || n < p.min || (p.max !== undefined && n > p.max)) return
    const next: Pair = { ...p.value, [bound]: n }
    if (
      next.warning < next.critical &&
      (next.warning !== p.value.warning || next.critical !== p.value.critical)
    )
      p.onChange(next)
  }
  return (
    <SettingsRow title={p.title} description={p.description} htmlFor={`${p.idPrefix}-warning`}>
      <div className="grid grid-cols-2 gap-2">
        {BOUNDS.map(([k, label]) => (
          <InputGroup key={k}>
            <InputGroupInput
              id={`${p.idPrefix}-${k}`}
              type="number"
              step={1}
              min={k === 'warning' ? p.min : p.min + 1}
              max={p.max === undefined ? undefined : k === 'warning' ? p.max - 1 : p.max}
              aria-label={`${p.ariaPrefix} — ${label}`}
              placeholder={label}
              value={editing?.bound === k ? editing.text : String(p.value[k])}
              disabled={p.disabled}
              onFocus={() => setEditing({ bound: k, text: String(p.value[k]) })}
              onChange={(e) => update(k, e.target.value)}
              onBlur={() => setEditing(null)}
            />
            <InputGroupAddon align="inline-end">
              <InputGroupText>{p.unit}</InputGroupText>
            </InputGroupAddon>
          </InputGroup>
        ))}
      </div>
    </SettingsRow>
  )
}

export function InsuranceSettingsField(p: {
  value: InsuranceUiSettings
  disabled?: boolean
  onPersist: (next: InsuranceUiSettings) => Promise<void>
}) {
  return (
    <ModuleSettingsSection
      title="Assurances"
      description="Affichage des dates dans la frise de relances et seuils personnels de colorisation pour l’écart d’expiration des attestations (exp/j : négatif avant échéance, positif après expiration)."
      fmt={p.value.timelineDateFormat}
      timelineDesc="Affiche la date sur les étapes de la frise workflow (EMAIL, RCS, COURRIER, LRAR)."
      disabled={p.disabled}
      onFmt={(timelineDateFormat) => void p.onPersist({ ...p.value, timelineDateFormat })}
    >
      {(id) => (
        <ThresholdPairRow
          idPrefix={`${id}-exp`}
          title="Seuils exp/j"
          description="Vigilance (ambre) puis critique (rouge) en jours par rapport à l’échéance."
          ariaPrefix="exp/j"
          unit="j"
          value={p.value.expiryThresholds}
          min={-365}
          max={365}
          disabled={p.disabled}
          onChange={(expiryThresholds) => void p.onPersist({ ...p.value, expiryThresholds })}
        />
      )}
    </ModuleSettingsSection>
  )
}
