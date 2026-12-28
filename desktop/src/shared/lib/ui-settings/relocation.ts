import {
  DEFAULT_RELOCATION_UI_SETTINGS,
  RELOCATION_HIDEABLE_MILESTONES,
  type RelocationHideableMilestone,
  type RelocationThresholdPair,
  type RelocationUiSettings
} from '@pierre/shared/relocation'
import {
  parseTimelineDateFormat,
  type TimelineDateFormat
} from '@pierre/shared/timeline-date-format'

import { isUiSettingsRecord, parseIntThresholdPair } from './insurance'

export type RelocationUiSettingsInput = {
  hiddenMilestones?: RelocationHideableMilestone[]
  timelineDateFormat?: TimelineDateFormat
  vacancyThresholds?: {
    days?: RelocationThresholdPair
    lossEuros?: RelocationThresholdPair
  }
}

const HIDEABLE_SET = new Set<string>(RELOCATION_HIDEABLE_MILESTONES)

export function parseRelocationSettings(value: unknown): RelocationUiSettingsInput | undefined {
  if (!isUiSettingsRecord(value)) return undefined
  const rawHidden = value['hiddenMilestones']
  const hiddenMilestones =
    Array.isArray(rawHidden) && rawHidden.every((i) => typeof i === 'string' && HIDEABLE_SET.has(i))
      ? [...new Set(rawHidden as RelocationHideableMilestone[])]
      : undefined
  const timelineDateFormat = parseTimelineDateFormat(value['timelineDateFormat'])
  const rawT = isUiSettingsRecord(value['vacancyThresholds'])
    ? value['vacancyThresholds']
    : undefined
  const days = rawT ? parseIntThresholdPair(rawT['days'], 1) : undefined
  const lossEuros = rawT ? parseIntThresholdPair(rawT['lossEuros'], 1) : undefined
  const vacancyThresholds =
    days || lossEuros ? { ...(days && { days }), ...(lossEuros && { lossEuros }) } : undefined
  const out: RelocationUiSettingsInput = {
    ...(hiddenMilestones !== undefined && { hiddenMilestones }),
    ...(timelineDateFormat !== undefined && { timelineDateFormat }),
    ...(vacancyThresholds && { vacancyThresholds })
  }
  return Object.keys(out).length > 0 ? out : undefined
}

export function resolveRelocationSettings(
  input?: RelocationUiSettingsInput | null
): RelocationUiSettings {
  const parsed = parseRelocationSettings(input)
  const d = DEFAULT_RELOCATION_UI_SETTINGS
  return {
    hiddenMilestones: parsed?.hiddenMilestones ?? [...d.hiddenMilestones],
    timelineDateFormat: parsed?.timelineDateFormat ?? d.timelineDateFormat,
    vacancyThresholds: {
      days: parsed?.vacancyThresholds?.days ?? { ...d.vacancyThresholds.days },
      lossEuros: parsed?.vacancyThresholds?.lossEuros ?? {
        ...d.vacancyThresholds.lossEuros
      }
    }
  }
}
