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

export function isUiSettingsRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v)
}

export function parseIntThresholdPair(
  value: unknown,
  minWarning: number,
  maxCritical = Number.POSITIVE_INFINITY
): { warning: number; critical: number } | undefined {
  if (!isUiSettingsRecord(value)) return undefined
  const { warning: w, critical: c } = value
  return typeof w === 'number' &&
    typeof c === 'number' &&
    Number.isInteger(w) &&
    Number.isInteger(c) &&
    w >= minWarning &&
    c <= maxCritical &&
    w < c
    ? { warning: w, critical: c }
    : undefined
}

export function parseInsuranceSettings(value: unknown): InsuranceUiSettingsInput | undefined {
  if (!isUiSettingsRecord(value)) return undefined
  const timelineDateFormat = parseTimelineDateFormat(value['timelineDateFormat'])
  const expiryThresholds = parseIntThresholdPair(value['expiryThresholds'], -365, 365)
  const out: InsuranceUiSettingsInput = {
    ...(timelineDateFormat !== undefined && { timelineDateFormat }),
    ...(expiryThresholds && { expiryThresholds })
  }
  return Object.keys(out).length > 0 ? out : undefined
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
