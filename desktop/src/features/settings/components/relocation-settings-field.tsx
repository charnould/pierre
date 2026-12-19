import type {
  RelocationHideableMilestone,
  RelocationThresholdPair,
  RelocationUiSettings
} from '@pierre/shared/relocation'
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
import { Switch } from '@/shared/components/ui/switch'

import { TimelineDateFormatFields } from './timeline-date-format-fields'

type RelocationSettingsFieldProps = {
  value: RelocationUiSettings
  disabled?: boolean
  onPersist: (next: RelocationUiSettings) => Promise<void>
}

type DraftKey = 'days.warning' | 'days.critical' | 'lossEuros.warning' | 'lossEuros.critical'

function parsePositiveInt(text: string): number | undefined {
  if (!/^[1-9]\d*$/.test(text.trim())) return undefined
  const n = Number(text.trim())
  return Number.isSafeInteger(n) && n > 0 ? n : undefined
}

export function RelocationSettingsField({
  value,
  disabled = false,
  onPersist
}: RelocationSettingsFieldProps) {
  const headingId = useId()
  const [editing, setEditing] = useState<{ key: DraftKey; text: string } | null>(null)

  const toggleMilestone = (code: RelocationHideableMilestone, visible: boolean) => {
    const nextHidden = visible
      ? value.hiddenMilestones.filter((item) => item !== code)
      : value.hiddenMilestones.includes(code)
        ? value.hiddenMilestones
        : [...value.hiddenMilestones, code]
    void onPersist({ ...value, hiddenMilestones: nextHidden })
  }

  const updateThreshold = (
    metric: 'days' | 'lossEuros',
    bound: 'warning' | 'critical',
    text: string
  ) => {
    const key: DraftKey = `${metric}.${bound}`
    setEditing({ key, text })
    const parsed = parsePositiveInt(text)
    if (parsed === undefined) return
    const current: RelocationThresholdPair = value.vacancyThresholds[metric]
    const nextPair: RelocationThresholdPair = { ...current, [bound]: parsed }
    if (nextPair.warning <= 0 || nextPair.warning >= nextPair.critical) return
    if (nextPair.warning === current.warning && nextPair.critical === current.critical) return
    void onPersist({
      ...value,
      vacancyThresholds: {
        ...value.vacancyThresholds,
        [metric]: nextPair
      }
    })
  }

  const fieldValue = (metric: 'days' | 'lossEuros', bound: 'warning' | 'critical'): string => {
    const key: DraftKey = `${metric}.${bound}`
    return editing?.key === key ? editing.text : String(value.vacancyThresholds[metric][bound])
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle id={headingId}>Relocation</CardTitle>
      </CardHeader>
      <CardContent>
        <div className="flex flex-col gap-4">
          <FieldDescription>
            Jalons affichés dans le tableau et seuils d’alerte personnels pour la vacance.
          </FieldDescription>
          <FieldGroup variant="rows">
            <Field orientation="horizontal">
              <FieldContent>
                <FieldLabel htmlFor={`${headingId}-vco`}>Visite-conseil</FieldLabel>
                <FieldDescription>
                  Affiche l’étape visite-conseil dans la colonne travaux.
                </FieldDescription>
              </FieldContent>
              <Switch
                id={`${headingId}-vco`}
                checked={!value.hiddenMilestones.includes('VCO')}
                disabled={disabled}
                onCheckedChange={(checked) => toggleMilestone('VCO', checked)}
              />
            </Field>

            <TimelineDateFormatFields
              idPrefix={headingId}
              value={value.timelineDateFormat}
              description="Affiche la date sur les étapes datées des frises (VC, EDLS, DISPO, CAL, BAIL)."
              disabled={disabled}
              onChange={(timelineDateFormat) => void onPersist({ ...value, timelineDateFormat })}
            />

            <Field orientation="horizontal">
              <FieldContent>
                <FieldLabel htmlFor={`${headingId}-days-warning`}>Seuils vac/j</FieldLabel>
                <FieldDescription>Alerte puis critique en jours de vacance.</FieldDescription>
              </FieldContent>
              <div className="grid grid-cols-2 gap-2">
                <InputGroup>
                  <InputGroupInput
                    id={`${headingId}-days-warning`}
                    type="number"
                    min={1}
                    step={1}
                    aria-label="vac/j — Alerte dès"
                    placeholder="Alerte dès"
                    value={fieldValue('days', 'warning')}
                    disabled={disabled}
                    onFocus={() =>
                      setEditing({
                        key: 'days.warning',
                        text: String(value.vacancyThresholds.days.warning)
                      })
                    }
                    onChange={(event) => updateThreshold('days', 'warning', event.target.value)}
                    onBlur={() => setEditing(null)}
                  />
                  <InputGroupAddon align="inline-end">
                    <InputGroupText>j</InputGroupText>
                  </InputGroupAddon>
                </InputGroup>
                <InputGroup>
                  <InputGroupInput
                    id={`${headingId}-days-critical`}
                    type="number"
                    min={2}
                    step={1}
                    aria-label="vac/j — Critique dès"
                    placeholder="Critique dès"
                    value={fieldValue('days', 'critical')}
                    disabled={disabled}
                    onFocus={() =>
                      setEditing({
                        key: 'days.critical',
                        text: String(value.vacancyThresholds.days.critical)
                      })
                    }
                    onChange={(event) => updateThreshold('days', 'critical', event.target.value)}
                    onBlur={() => setEditing(null)}
                  />
                  <InputGroupAddon align="inline-end">
                    <InputGroupText>j</InputGroupText>
                  </InputGroupAddon>
                </InputGroup>
              </div>
            </Field>

            <Field orientation="horizontal">
              <FieldContent>
                <FieldLabel htmlFor={`${headingId}-loss-warning`}>Seuils vac/e</FieldLabel>
                <FieldDescription>
                  Alerte puis critique en euros de perte de vacance.
                </FieldDescription>
              </FieldContent>
              <div className="grid grid-cols-2 gap-2">
                <InputGroup>
                  <InputGroupInput
                    id={`${headingId}-loss-warning`}
                    type="number"
                    min={1}
                    step={1}
                    aria-label="vac/e — Alerte dès"
                    placeholder="Alerte dès"
                    value={fieldValue('lossEuros', 'warning')}
                    disabled={disabled}
                    onFocus={() =>
                      setEditing({
                        key: 'lossEuros.warning',
                        text: String(value.vacancyThresholds.lossEuros.warning)
                      })
                    }
                    onChange={(event) =>
                      updateThreshold('lossEuros', 'warning', event.target.value)
                    }
                    onBlur={() => setEditing(null)}
                  />
                  <InputGroupAddon align="inline-end">
                    <InputGroupText>€</InputGroupText>
                  </InputGroupAddon>
                </InputGroup>
                <InputGroup>
                  <InputGroupInput
                    id={`${headingId}-loss-critical`}
                    type="number"
                    min={2}
                    step={1}
                    aria-label="vac/e — Critique dès"
                    placeholder="Critique dès"
                    value={fieldValue('lossEuros', 'critical')}
                    disabled={disabled}
                    onFocus={() =>
                      setEditing({
                        key: 'lossEuros.critical',
                        text: String(value.vacancyThresholds.lossEuros.critical)
                      })
                    }
                    onChange={(event) =>
                      updateThreshold('lossEuros', 'critical', event.target.value)
                    }
                    onBlur={() => setEditing(null)}
                  />
                  <InputGroupAddon align="inline-end">
                    <InputGroupText>€</InputGroupText>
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
