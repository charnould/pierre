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

export type RelocationUiSettingsInput = {
  hiddenMilestones?: RelocationHideableMilestone[]
  timelineDateFormat?: TimelineDateFormat
  vacancyThresholds?: {
    days?: RelocationThresholdPair
    lossEuros?: RelocationThresholdPair
  }
}

const HIDEABLE_SET = new Set<string>(RELOCATION_HIDEABLE_MILESTONES)

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value)

function parseThresholdPair(value: unknown): RelocationThresholdPair | undefined {
  if (!isRecord(value)) return undefined
  const warning = value['warning']
  const critical = value['critical']
  if (
    typeof warning !== 'number' ||
    typeof critical !== 'number' ||
    !Number.isInteger(warning) ||
    !Number.isInteger(critical) ||
    warning <= 0 ||
    warning >= critical
  ) {
    return undefined
  }
  return { warning, critical }
}

function parseHiddenMilestones(value: unknown): RelocationHideableMilestone[] | undefined {
  if (!Array.isArray(value)) return undefined
  const out: RelocationHideableMilestone[] = []
  for (const item of value) {
    if (typeof item !== 'string' || !HIDEABLE_SET.has(item)) return undefined
    if (!out.includes(item as RelocationHideableMilestone)) {
      out.push(item as RelocationHideableMilestone)
    }
  }
  return out
}

export function parseRelocationSettings(value: unknown): RelocationUiSettingsInput | undefined {
  if (!isRecord(value)) return undefined
  const result: RelocationUiSettingsInput = {}

  if ('hiddenMilestones' in value) {
    const parsed = parseHiddenMilestones(value['hiddenMilestones'])
    if (parsed !== undefined) result.hiddenMilestones = parsed
  }

  if ('timelineDateFormat' in value) {
    const parsed = parseTimelineDateFormat(value['timelineDateFormat'])
    if (parsed !== undefined) result.timelineDateFormat = parsed
  }

  if ('vacancyThresholds' in value && isRecord(value['vacancyThresholds'])) {
    const thresholds: NonNullable<RelocationUiSettingsInput['vacancyThresholds']> = {}
    const days = parseThresholdPair(value['vacancyThresholds']['days'])
    const lossEuros = parseThresholdPair(value['vacancyThresholds']['lossEuros'])
    if (days) thresholds.days = days
    if (lossEuros) thresholds.lossEuros = lossEuros
    if (Object.keys(thresholds).length > 0) result.vacancyThresholds = thresholds
  }

  return Object.keys(result).length > 0 ? result : undefined
}

export function resolveRelocationSettings(
  input?: RelocationUiSettingsInput | null
): RelocationUiSettings {
  const parsed = parseRelocationSettings(input)
  return {
    hiddenMilestones: parsed?.hiddenMilestones ?? [
      ...DEFAULT_RELOCATION_UI_SETTINGS.hiddenMilestones
    ],
    timelineDateFormat:
      parsed?.timelineDateFormat ?? DEFAULT_RELOCATION_UI_SETTINGS.timelineDateFormat,
    vacancyThresholds: {
      days: parsed?.vacancyThresholds?.days ?? {
        ...DEFAULT_RELOCATION_UI_SETTINGS.vacancyThresholds.days
      },
      lossEuros: parsed?.vacancyThresholds?.lossEuros ?? {
        ...DEFAULT_RELOCATION_UI_SETTINGS.vacancyThresholds.lossEuros
      }
    }
  }
}
