import { describe, expect, test } from 'bun:test'

import { COMPTES_TABLE, isComptesMissing } from './comptes-table'

describe('isComptesMissing', () => {
  test('returns false when tables are unknown (null/undefined)', () => {
    expect(isComptesMissing(null)).toBe(false)
    expect(isComptesMissing(undefined)).toBe(false)
  })

  test('returns false when the table is not listed', () => {
    expect(isComptesMissing([])).toBe(false)
    expect(isComptesMissing([{ name: 'reclamations', exists: false }])).toBe(false)
  })

  test('returns false when comptes exists', () => {
    expect(isComptesMissing([{ name: COMPTES_TABLE, exists: true }])).toBe(false)
  })

  test('returns true when comptes is explicitly absent', () => {
    expect(
      isComptesMissing([
        { name: 'reclamations', exists: true },
        { name: COMPTES_TABLE, exists: false }
      ])
    ).toBe(true)
  })
})
