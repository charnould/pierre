import { describe, expect, it } from 'bun:test'

import { normalize_sheet_value, parseKnowledgeCsv } from '../../../utils/knowledge/ingest-files'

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
    ['plain string preserved verbatim', 'HELLO WORLD', undefined, 'HELLO WORLD'],
    [
      'accents and ligatures preserved verbatim',
      'Saint-Denis-lès-Bourg · Cœur Æther',
      undefined,
      'Saint-Denis-lès-Bourg · Cœur Æther'
    ],
    ['leading-zero code_commune_insee as text', '01053', 'code_commune_insee', '01053'],
    ['numeric code_commune_insee as text', 1053, 'code_commune_insee', '1053'],
    ['leading-zero code_departement', '01', 'code_departement', '01'],
    ['Corsican code_departement', '2A', 'code_departement', '2A'],
    ['Corsican code_commune_insee case', '2A004', 'code_commune_insee', '2A004'],
    ['id_lot case', 'LOT-01A', 'id_lot', 'LOT-01A'],
    ['empty string to null', '', undefined, null],
    ['whitespace-only string to null', '   ', undefined, null],
    ['null as-is', null, undefined, null],
    ['boolean true as-is', true, undefined, true],
    ['integer as-is', 42, undefined, 42],
    ['float as-is', 3.14, undefined, 3.14]
  ])('handles %s', (_label, input, column, expected) => {
    const result = normalize_sheet_value(input, column)
    expect(result).toBe(expected)
    if (column === 'code_commune_insee') expect(typeof result).toBe('string')
  })
})

describe('parseKnowledgeCsv', () => {
  it('parses semicolon-delimited annex CSV and normalizes headers to snake_case', () => {
    const parsed = parseKnowledgeCsv('\uFEFFAgence;Taux d’occupation\nDijon Nord;97.5\n')
    expect(parsed.columns).toEqual(['agence', 'taux_d_occupation'])
    expect(parsed.rows).toEqual([{ agence: 'Dijon Nord', taux_d_occupation: '97.5' }])
  })
})
