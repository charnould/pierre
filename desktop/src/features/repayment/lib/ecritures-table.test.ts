import { describe, expect, test } from 'bun:test'

import { ECRITURES_TABLE, isEcrituresMissing } from './ecritures-table'

describe('isEcrituresMissing', () => {
  test('returns false when tables are unknown (null/undefined)', () => {
    expect(isEcrituresMissing(null)).toBe(false)
    expect(isEcrituresMissing(undefined)).toBe(false)
  })

  test('returns false when the table is not listed', () => {
    expect(isEcrituresMissing([])).toBe(false)
    expect(isEcrituresMissing([{ name: 'reclamations', exists: false }])).toBe(false)
  })

  test('returns false when ecritures_locataires exists', () => {
    expect(isEcrituresMissing([{ name: ECRITURES_TABLE, exists: true }])).toBe(false)
  })

  test('returns true when ecritures_locataires is explicitly absent', () => {
    expect(
      isEcrituresMissing([
        { name: 'reclamations', exists: true },
        { name: ECRITURES_TABLE, exists: false }
      ])
    ).toBe(true)
  })
})
