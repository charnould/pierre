import { describe, expect, it } from 'bun:test'

import { seedUiSettingsDocument } from './seed-ui-settings-defaults'

describe('seedUiSettingsDocument', () => {
  it('drops unknown keys', () => {
    const seeded = seedUiSettingsDocument({
      sidebar: { collapsed: true },
      tickets: { table: { columnOrder: ['motif'] } }
    })

    expect(seeded['sidebar']).toBeUndefined()
    expect(seeded['tickets']).toEqual({ table: { columnOrder: ['motif'] } })
  })

  it('seeds window bounds when missing', () => {
    const seeded = seedUiSettingsDocument({}, { width: 1280, height: 900, x: 12, y: 24 })

    expect(seeded['window']).toEqual({
      width: 1280,
      height: 900,
      x: 12,
      y: 24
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
