import {
  DEFAULT_INSURANCE_UI_SETTINGS,
  type InsuranceThresholdPair,
  type InsuranceUiSettings
} from '@pierre/shared/insurance'
import {
  parseTimelineDateFormat,
  type TimelineDateFormat
} from '@pierre/shared/timeline-date-format'

export type InsuranceUiSettingsInput = {
  timelineDateFormat?: TimelineDateFormat
  expiryThresholds?: InsuranceThresholdPair
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value)

function parseThresholdPair(value: unknown): InsuranceThresholdPair | undefined {
  if (!isRecord(value)) return undefined
  const warning = value['warning']
  const critical = value['critical']
  if (
    typeof warning !== 'number' ||
    typeof critical !== 'number' ||
    !Number.isInteger(warning) ||
    !Number.isInteger(critical) ||
    warning < -365 ||
    critical > 365 ||
    warning >= critical
  ) {
    return undefined
  }
  return { warning, critical }
}

export function parseInsuranceSettings(value: unknown): InsuranceUiSettingsInput | undefined {
  if (!isRecord(value)) return undefined
  const result: InsuranceUiSettingsInput = {}

  if ('timelineDateFormat' in value) {
    const parsed = parseTimelineDateFormat(value['timelineDateFormat'])
    if (parsed !== undefined) result.timelineDateFormat = parsed
  }

  if ('expiryThresholds' in value) {
    const parsed = parseThresholdPair(value['expiryThresholds'])
    if (parsed) result.expiryThresholds = parsed
  }

  return Object.keys(result).length > 0 ? result : undefined
}

export function resolveInsuranceSettings(
  input?: InsuranceUiSettingsInput | null
): InsuranceUiSettings {
  const parsed = parseInsuranceSettings(input)
  return {
    timelineDateFormat:
      parsed?.timelineDateFormat ?? DEFAULT_INSURANCE_UI_SETTINGS.timelineDateFormat,
    expiryThresholds: parsed?.expiryThresholds ?? {
      ...DEFAULT_INSURANCE_UI_SETTINGS.expiryThresholds
    }
  }
}
