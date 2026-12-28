import { describe, expect, it } from 'bun:test'

import { DEFAULT_RELOCATION_UI_SETTINGS } from '@pierre/shared/relocation'

import { parseRelocationSettings, resolveRelocationSettings } from './relocation'
import { mergeUiSettings, parseUiSettings } from './schema'

describe('ui-settings/relocation', () => {
  it('returns factory defaults when absent or invalid', () => {
    expect(resolveRelocationSettings(undefined)).toEqual(DEFAULT_RELOCATION_UI_SETTINGS)
    expect(
      resolveRelocationSettings({
        hiddenMilestones: ['INS' as never],
        vacancyThresholds: {
          days: { warning: 30, critical: 15 },
          lossEuros: { warning: 0, critical: 500 }
        }
      })
    ).toEqual(DEFAULT_RELOCATION_UI_SETTINGS)
  })

  it('validates hiddenMilestones subset (VCO), timelineDateFormat and strict integer thresholds', () => {
    const valid = parseRelocationSettings({
      hiddenMilestones: ['VCO', 'VCO'],
      timelineDateFormat: 'dd/mm/yy',
      vacancyThresholds: {
        days: { warning: 10, critical: 25 },
        lossEuros: { warning: 300, critical: 900 }
      }
    })
    expect(valid).toEqual({
      hiddenMilestones: ['VCO'],
      timelineDateFormat: 'dd/mm/yy',
      vacancyThresholds: {
        days: { warning: 10, critical: 25 },
        lossEuros: { warning: 300, critical: 900 }
      }
    })

    // Invalid timelineDateFormat rejected
    expect(
      parseRelocationSettings({
        timelineDateFormat: 'yyyy-mm-dd' as never
      })
    ).toBeUndefined()

    // Retired / non-hideable milestones rejected
    expect(
      parseRelocationSettings({
        hiddenMilestones: ['ELE' as never]
      })
    ).toBeUndefined()

    // Non-integers rejected
    expect(
      parseRelocationSettings({
        vacancyThresholds: { days: { warning: 10.5, critical: 25 } }
      })
    ).toBeUndefined()
  })

  it('integrates with parseUiSettings and mergeUiSettings', () => {
    const parsed = parseUiSettings({
      relocation: {
        hiddenMilestones: ['VCO'],
        timelineDateFormat: 'none',
        vacancyThresholds: { days: { warning: 7, critical: 21 } }
      }
    })
    expect(parsed['relocation']).toEqual({
      hiddenMilestones: ['VCO'],
      timelineDateFormat: 'none',
      vacancyThresholds: { days: { warning: 7, critical: 21 } }
    })

    const merged = mergeUiSettings(parsed)
    expect(merged.relocation).toEqual({
      hiddenMilestones: ['VCO'],
      timelineDateFormat: 'none',
      vacancyThresholds: {
        days: { warning: 7, critical: 21 },
        lossEuros: { warning: 400, critical: 1000 }
      }
    })
  })
})
