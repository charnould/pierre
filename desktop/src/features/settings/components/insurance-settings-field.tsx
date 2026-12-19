import type { InsuranceThresholdPair, InsuranceUiSettings } from '@pierre/shared/insurance'
import { useId, useState } from 'react'

import { Card, CardContent, CardHeader, CardTitle } from '@/shared/components/ui/card'
import {
  Field,
  FieldContent,
  FieldDescription,
  FieldGroup,
  FieldLabel
} from '@/shared/components/ui/field'
import {
  InputGroup,
  InputGroupAddon,
  InputGroupInput,
  InputGroupText
} from '@/shared/components/ui/input-group'

import { TimelineDateFormatFields } from './timeline-date-format-fields'

type InsuranceSettingsFieldProps = {
  value: InsuranceUiSettings
  disabled?: boolean
  onPersist: (next: InsuranceUiSettings) => Promise<void>
}

type DraftKey = 'warning' | 'critical'

function parseSignedInt(text: string): number | undefined {
  if (!/^-?\d+$/.test(text.trim())) return undefined
  const n = Number(text.trim())
  return Number.isSafeInteger(n) && n >= -365 && n <= 365 ? n : undefined
}

export function InsuranceSettingsField({
  value,
  disabled = false,
  onPersist
}: InsuranceSettingsFieldProps) {
  const headingId = useId()
  const [editing, setEditing] = useState<{ key: DraftKey; text: string } | null>(null)

  const updateThreshold = (bound: DraftKey, text: string) => {
    setEditing({ key: bound, text })
    const parsed = parseSignedInt(text)
    if (parsed === undefined) return
    const current: InsuranceThresholdPair = value.expiryThresholds
    const nextPair: InsuranceThresholdPair = { ...current, [bound]: parsed }
    if (nextPair.warning >= nextPair.critical) return
    if (nextPair.warning === current.warning && nextPair.critical === current.critical) return
    void onPersist({ ...value, expiryThresholds: nextPair })
  }

  const fieldValue = (bound: DraftKey): string =>
    editing?.key === bound ? editing.text : String(value.expiryThresholds[bound])

  return (
    <Card>
      <CardHeader>
        <CardTitle id={headingId}>Assurances</CardTitle>
      </CardHeader>
      <CardContent>
        <div className="flex flex-col gap-4">
          <FieldDescription>
            Affichage des dates dans la frise de relances et seuils personnels de colorisation pour
            l’écart d’expiration des attestations (exp/j : négatif avant échéance, positif après
            expiration).
          </FieldDescription>
          <FieldGroup variant="rows">
            <TimelineDateFormatFields
              idPrefix={headingId}
              value={value.timelineDateFormat}
              description="Affiche la date sur les étapes de la frise workflow (EMAIL, RCS, COURRIER, LRAR)."
              disabled={disabled}
              onChange={(timelineDateFormat) => void onPersist({ ...value, timelineDateFormat })}
            />
            <Field orientation="horizontal">
              <FieldContent>
                <FieldLabel htmlFor={`${headingId}-exp-warning`}>Seuils exp/j</FieldLabel>
                <FieldDescription>
                  Vigilance (ambre) puis critique (rouge) en jours par rapport à l’échéance.
                </FieldDescription>
              </FieldContent>
              <div className="grid grid-cols-2 gap-2">
                <InputGroup>
                  <InputGroupInput
                    id={`${headingId}-exp-warning`}
                    type="number"
                    min={-365}
                    max={364}
                    step={1}
                    aria-label="exp/j — Alerte dès"
                    placeholder="Alerte dès"
                    value={fieldValue('warning')}
                    disabled={disabled}
                    onFocus={() =>
                      setEditing({
                        key: 'warning',
                        text: String(value.expiryThresholds.warning)
                      })
                    }
                    onChange={(event) => updateThreshold('warning', event.target.value)}
                    onBlur={() => setEditing(null)}
                  />
                  <InputGroupAddon align="inline-end">
                    <InputGroupText>j</InputGroupText>
                  </InputGroupAddon>
                </InputGroup>
                <InputGroup>
                  <InputGroupInput
                    id={`${headingId}-exp-critical`}
                    type="number"
                    min={-364}
                    max={365}
                    step={1}
                    aria-label="exp/j — Critique dès"
                    placeholder="Critique dès"
                    value={fieldValue('critical')}
                    disabled={disabled}
                    onFocus={() =>
                      setEditing({
                        key: 'critical',
                        text: String(value.expiryThresholds.critical)
                      })
                    }
                    onChange={(event) => updateThreshold('critical', event.target.value)}
                    onBlur={() => setEditing(null)}
                  />
                  <InputGroupAddon align="inline-end">
                    <InputGroupText>j</InputGroupText>
                  </InputGroupAddon>
                </InputGroup>
              </div>
            </Field>
          </FieldGroup>
        </div>
      </CardContent>
    </Card>
  )
}
