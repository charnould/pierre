import { describe, expect, test } from 'bun:test'

import { DEFAULT_INSURANCE_UI_SETTINGS } from '@pierre/shared/insurance'

import { parseInsuranceSettings, resolveInsuranceSettings } from './insurance'
import { mergeUiSettings, parseUiSettings } from './schema'

describe('ui-settings/insurance', () => {
  test('returns factory defaults when absent or invalid', () => {
    expect(resolveInsuranceSettings(undefined)).toEqual(DEFAULT_INSURANCE_UI_SETTINGS)
    expect(
      parseInsuranceSettings({
        timelineDateFormat: 'invalid',
        expiryThresholds: { warning: 15, critical: 15 }
      })
    ).toBeUndefined()
    expect(
      parseInsuranceSettings({
        expiryThresholds: { warning: 20, critical: 10 }
      })
    ).toBeUndefined()
    expect(
      parseInsuranceSettings({
        expiryThresholds: { warning: 1.5, critical: 10 }
      })
    ).toBeUndefined()
  })

  test('accepts timelineDateFormat and signed integer thresholds and integrates with UiSettings', () => {
    const custom = {
      timelineDateFormat: 'dd/mm/yy' as const,
      expiryThresholds: { warning: -7, critical: 0 }
    }
    expect(parseInsuranceSettings(custom)).toEqual(custom)
    expect(resolveInsuranceSettings(custom)).toEqual(custom)

    const parsed = parseUiSettings({ insurance: custom })
    expect(parsed['insurance']).toEqual(custom)
    const merged = mergeUiSettings({ insurance: custom })
    expect(merged.insurance).toEqual(custom)
  })
})
