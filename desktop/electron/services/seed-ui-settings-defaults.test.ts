import { describe, expect, it } from 'bun:test'

import { WORKFLOW_SPLIT_DEFAULT_CONTEXTE } from '../../src/shared/lib/ui-settings/workflow-output'
import { seedUiSettingsDocument } from './seed-ui-settings-defaults'

describe('seedUiSettingsDocument', () => {
  it('drops unknown keys and fills missing splits', () => {
    const seeded = seedUiSettingsDocument({
      sidebar: { collapsed: true },
      tickets: { table: { columnOrder: ['motif'] } }
    })

    expect(seeded['sidebar']).toBeUndefined()
    expect(seeded['tickets']).toEqual({ table: { columnOrder: ['motif'] } })
    expect(seeded['workflow']).toEqual({
      ticketsOutputSplit: { contextePercent: WORKFLOW_SPLIT_DEFAULT_CONTEXTE },
      aboutOutputSplit: { contextePercent: WORKFLOW_SPLIT_DEFAULT_CONTEXTE }
    })
  })

  it('keeps existing splits and seeds window bounds when missing', () => {
    const seeded = seedUiSettingsDocument(
      {
        workflow: { ticketsOutputSplit: { contextePercent: 40 } }
      },
      { width: 1280, height: 900, x: 12, y: 24 }
    )

    expect(seeded['window']).toEqual({
      width: 1280,
      height: 900,
      x: 12,
      y: 24
    })
    expect(seeded['workflow']).toEqual({
      ticketsOutputSplit: { contextePercent: 40 },
      aboutOutputSplit: { contextePercent: WORKFLOW_SPLIT_DEFAULT_CONTEXTE }
    })
  })

  it('does not overwrite a persisted window', () => {
    const seeded = seedUiSettingsDocument(
      { window: { width: 1400, height: 950, x: 5, y: 6 } },
      { width: 1280, height: 900 }
    )

    expect(seeded['window']).toEqual({ width: 1400, height: 950, x: 5, y: 6 })
  })
})
