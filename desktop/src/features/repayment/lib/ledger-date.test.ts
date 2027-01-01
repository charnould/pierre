import { describe, expect, test } from 'bun:test'

import { compareLedgerDatesAsc, compareLedgerDatesDesc, parseLedgerDate } from './ledger-date'

/** Repère lisible `YYYY-MM-DD` en heure locale, sans repasser par un fuseau. */
function localIsoDay(date: Date | null): string | null {
  if (!date) return null
  const year = date.getFullYear()
  const month = String(date.getMonth() + 1).padStart(2, '0')
  const day = String(date.getDate()).padStart(2, '0')
  return `${year}-${month}-${day}`
}

describe('parseLedgerDate', () => {
  test('lit une date civile ISO dans le fuseau local', () => {
    const parsed = parseLedgerDate('2024-01-05')
    expect(localIsoDay(parsed)).toBe('2024-01-05')
    expect(parsed?.getHours()).toBe(0)
    expect(parsed?.getMinutes()).toBe(0)
  })

  test('lit un horodatage UTC canonique YYYY-MM-DDTHH:MM:SSZ', () => {
    const parsed = parseLedgerDate('2026-06-15T14:30:00Z')
    expect(parsed?.toISOString()).toBe('2026-06-15T14:30:00.000Z')
  })

  test('lit un horodatage ISO complet en conservant l’heure', () => {
    const parsed = parseLedgerDate('2026-06-05T09:00:00')
    expect(localIsoDay(parsed)).toBe('2026-06-05')
    expect(parsed?.getHours()).toBe(9)
  })

  test('rejette les dates à barres obliques, le t minuscule et le texte libre', () => {
    expect(parseLedgerDate('01/02/2026')).toBeNull()
    expect(parseLedgerDate('28/02/2024')).toBeNull()
    expect(parseLedgerDate('2026-06-05t09:00:00Z')).toBeNull()
    expect(parseLedgerDate('June 15, 2026')).toBeNull()
    expect(parseLedgerDate('texte')).toBeNull()
  })

  test('rejette les dates impossibles plutôt que de les décaler', () => {
    expect(parseLedgerDate('2024-02-30')).toBeNull()
    expect(parseLedgerDate('2024-02-30T10:00:00Z')).toBeNull()
    expect(parseLedgerDate('2023-02-29')).toBeNull()
  })

  test('accepte le 29 février d’une année bissextile', () => {
    expect(localIsoDay(parseLedgerDate('2024-02-29'))).toBe('2024-02-29')
  })

  test('renvoie null sur une entrée vide, absente ou illisible', () => {
    expect(parseLedgerDate('')).toBeNull()
    expect(parseLedgerDate('   ')).toBeNull()
    expect(parseLedgerDate(null)).toBeNull()
    expect(parseLedgerDate(undefined)).toBeNull()
    expect(parseLedgerDate(42)).toBeNull()
    expect(parseLedgerDate('invalid')).toBeNull()
  })
})

describe('compareLedgerDatesAsc', () => {
  test('ordonne les dates et horodatages ISO chronologiquement', () => {
    const dates = ['2024-03-10', '2024-01-05T12:00:00Z', '2024-02-28']
    expect([...dates].toSorted(compareLedgerDatesAsc)).toEqual([
      '2024-01-05T12:00:00Z',
      '2024-02-28',
      '2024-03-10'
    ])
  })

  test('renvoie les dates illisibles en fin de liste', () => {
    expect(['', '2024-02-28', 'invalid', '2024-01-05'].toSorted(compareLedgerDatesAsc)).toEqual([
      '2024-01-05',
      '2024-02-28',
      '',
      'invalid'
    ])
    expect(compareLedgerDatesAsc('invalid', 'autre')).toBe(0)
  })
})

describe('compareLedgerDatesDesc', () => {
  test('ordonne du plus récent au plus ancien', () => {
    const dates = ['2024-01-05', '2024-03-10T09:00:00Z', '2024-02-28']
    expect([...dates].toSorted(compareLedgerDatesDesc)).toEqual([
      '2024-03-10T09:00:00Z',
      '2024-02-28',
      '2024-01-05'
    ])
  })

  test('garde les dates illisibles en fin de liste', () => {
    expect(['invalid', '2024-03-10', '2024-01-05'].toSorted(compareLedgerDatesDesc)).toEqual([
      '2024-03-10',
      '2024-01-05',
      'invalid'
    ])
  })
})
