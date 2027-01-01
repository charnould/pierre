import type { RelocationHideableMilestone, RelocationUiSettings } from '@pierre/shared/relocation'

import { ModuleSettingsSection, SwitchRow, ThresholdPairRow } from './module-settings-fields'

const METRICS = [
  ['days', 'Seuils vac/j', 'Alerte puis critique en jours de vacance.', 'vac/j', 'j'],
  ['lossEuros', 'Seuils vac/e', 'Alerte puis critique en euros de perte de vacance.', 'vac/e', '€']
] as const

export function RelocationSettingsField(p: {
  value: RelocationUiSettings
  disabled?: boolean
  onPersist: (next: RelocationUiSettings) => Promise<void>
}) {
  function toggle(code: RelocationHideableMilestone, visible: boolean) {
    return void p.onPersist({
      ...p.value,
      hiddenMilestones: visible
        ? p.value.hiddenMilestones.filter((m) => m !== code)
        : [...new Set([...p.value.hiddenMilestones, code])]
    })
  }

  return (
    <ModuleSettingsSection
      title="Relocation"
      description="Jalons affichés dans le tableau et seuils d’alerte personnels pour la vacance."
      fmt={p.value.timelineDateFormat}
      timelineDesc="Affiche la date sur les étapes datées des frises (VC, EDLS, DISPO, CAL, BAIL)."
      disabled={p.disabled}
      onFmt={(timelineDateFormat) => void p.onPersist({ ...p.value, timelineDateFormat })}
      before={(id) => (
        <SwitchRow
          id={`${id}-vco`}
          title="Visite-conseil"
          description="Affiche l’étape visite-conseil dans la colonne travaux."
          checked={!p.value.hiddenMilestones.includes('VCO')}
          disabled={p.disabled}
          onChange={(c) => toggle('VCO', c)}
        />
      )}
    >
      {(id) =>
        METRICS.map(([metric, title, description, ariaPrefix, unit]) => (
          <ThresholdPairRow
            key={metric}
            idPrefix={`${id}-${metric}`}
            title={title}
            description={description}
            ariaPrefix={ariaPrefix}
            unit={unit}
            value={p.value.vacancyThresholds[metric]}
            min={1}
            disabled={p.disabled}
            onChange={(next) =>
              void p.onPersist({
                ...p.value,
                vacancyThresholds: {
                  ...p.value.vacancyThresholds,
                  [metric]: next
                }
              })
            }
          />
        ))
      }
    </ModuleSettingsSection>
  )
}
