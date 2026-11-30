import { describe, expect, it } from 'bun:test'

import { normalize_sheet_value, parse_numeric_string } from '../../../utils/knowledge/ingest-files'

describe('parse_numeric_string', () => {
  it.each<[string, string, number | null]>([
    ['european format with space thousands separator', '1 234,56', 1234.56],
    ['european format with dot thousands and comma decimal', '1.234,56', 1234.56],
    ['standard format with period decimal', '1234,56', 1234.56],
    ['standard format with comma thousands and period decimal', '1,234.56', 1234.56],
    ['plain integer', '1234', 1234],
    ['negative number with comma decimal', '-3,5', -3.5],
    ['percentage to decimal', '25%', 0.25],
    ['percentage with space before symbol', '25 %', 0.25],
    ['euro symbol', '50 €', 50],
    ['euro symbol with european thousands format', '1 234,56 €', 1234.56],
    ['non-numeric string', 'abc', null],
    ['empty string', '', null],
    ['lone dash', '-', null],
    ['dollar symbol', '99$', 99],
    ['pound symbol', '£1,234.56', 1234.56],
    ['yen symbol', '¥500', 500],
    ['rupee symbol', '₹1 000', 1000],
    ['non-breaking space as thousands separator', '1\u00A0234,56', 1234.56]
  ])('parses %s', (_label, input, expected) => {
    expect(parse_numeric_string(input)).toBe(expected)
  })
})

describe('normalize_sheet_value', () => {
  it.each<[string, unknown, string | undefined, unknown]>([
    [
      'Date as YYYY-MM-DD in Europe/Paris timezone',
      new Date('2026-05-20T00:00:00.000Z'),
      undefined,
      '2026-05-20'
    ],
    [
      'Date at UTC midnight when Paris is UTC+1',
      new Date('2026-01-15T23:00:00.000Z'),
      undefined,
      '2026-01-16'
    ],
    ['DD/MM/YYYY string', '20/05/2026', undefined, '2026-05-20'],
    ['DD/MM/YYYY string with leading zeros', '01/01/2024', undefined, '2024-01-01'],
    ['plain string unchanged', 'hello world', undefined, 'hello world'],
    ['numeric string to number', '1 234,56', undefined, 1234.56],
    ['FR mobile in telephone_locataire', '06 11 56 39 59', 'telephone_locataire', '+33611563959'],
    ['E.164 phone in telephone_locataire', '+33611563959', 'telephone_locataire', '+33611563959'],
    ['Excel 9-digit mobile in telephone_candidat', 611563959, 'telephone_candidat', '+33611563959'],
    [
      'Excel 9-digit landline in telephone_locataire',
      142000000,
      'telephone_locataire',
      '+33142000000'
    ],
    ['empty phone column', '', 'telephone_locataire', null],
    ['malformed phone column', '06abc11563959', 'telephone_locataire', '06abc11563959'],
    ['five-digit string code_postal', '01000', 'code_postal', '01000'],
    ['numeric Excel code_postal padded', 1000, 'code_postal', '01000'],
    ['string code_postal padded with spaced header', '1000', 'Code Postal', '01000'],
    ['empty code_postal', '', 'code_postal', null],
    ['null code_postal', null, 'code_postal', null],
    ['invalid code_postal', '75-001', 'code_postal', null],
    ['leading-zero code_insee', '01053', 'code_insee', '01053'],
    ['numeric code_insee', 1053, 'code_insee', '1053'],
    ['leading-zero code_departement', '01', 'code_departement', '01'],
    ['Corsican code_departement', '2A', 'code_departement', '2A'],
    ['numeric code_departement', 1, 'code_departement', '1'],
    ['empty string', '', undefined, null],
    ['null as-is', null, undefined, null],
    ['boolean true as-is', true, undefined, true],
    ['boolean false as-is', false, undefined, false],
    ['integer as-is', 42, undefined, 42],
    ['float as-is', 3.14, undefined, 3.14],
    ['lowercases string values', 'HELLO WORLD', undefined, 'hello world'],
    ['collapses multiple spaces', 'foo   bar', undefined, 'foo bar'],
    ['trims leading and trailing whitespace', '  bonjour  ', undefined, 'bonjour']
  ])('normalizes %s', (_label, input, column, expected) => {
    const result = normalize_sheet_value(input, column)
    expect(result).toBe(expected)
    if (column === 'code_postal' && expected !== null) expect(typeof result).toBe('string')
    if (column === 'code_insee') expect(typeof result).toBe('string')
  })
})
