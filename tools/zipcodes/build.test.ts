import { describe, expect, it } from 'bun:test'

import { csvField, parseCsv } from '../../shared/csv'
import { type ZipcodeCsvRow, ZIPCODES_COLUMNS } from '../../shared/zipcodes'
import { encodeRows } from './build'
import {
  canonicalInsee,
  type CogData,
  normalizeAbc,
  normalizeTlv,
  normalizeZone123
} from './loaders'
import { absorbingCommunes, activeFromMovements, locate, yesNoHit } from './resolve'
import { validateRowFields } from './validate'

const sampleRow = (overrides: Partial<ZipcodeCsvRow> = {}): ZipcodeCsvRow => ({
  code_postal: '75001',
  code_insee: '75101',
  nom_commune: 'Paris 1er Arrondissement',
  nom_epci: 'Métropole du Grand Paris',
  nom_departement: 'Paris',
  code_departement: '75',
  nom_region: 'Île-de-France',
  zonage_abc: 'A bis',
  zonage_123: '1 bis',
  est_zone_tendue: 'oui',
  est_frr_zrr: 'non',
  ...overrides
})

describe('CSV and identifier helpers', () => {
  it('normalizes INSEE codes and rejects malformed values', () => {
    expect(canonicalInsee('1001', 'test')).toBe('01001')
    expect(canonicalInsee('2A004', 'test')).toBe('2A004')
    expect(() => canonicalInsee('999999', 'test')).toThrow(/invalid INSEE/)
    expect(() => canonicalInsee('2C001', 'test')).toThrow(/invalid INSEE/)
  })

  it('round-trips rows through encodeRows and parseCsv with BOM and quoting', () => {
    const rows = [
      sampleRow({
        code_postal: '04120',
        code_insee: '04039',
        nom_commune: 'Castellane',
        nom_epci: 'CC Alpes; Provence "Sources"'
      }),
      sampleRow()
    ]
    const bytes = encodeRows(rows)
    expect(Array.from(bytes.subarray(0, 3))).toEqual([0xef, 0xbb, 0xbf])
    const text = new TextDecoder('utf-8', { fatal: true }).decode(bytes)
    expect(text).not.toContain('\r')
    const table = parseCsv(text, ';')
    expect(table[0]).toEqual([...ZIPCODES_COLUMNS])
    expect(table[1]?.[3]).toBe('CC Alpes; Provence "Sources"')
    expect(csvField('plain')).toBe('plain')
    expect(csvField('a;b')).toBe('"a;b"')
  })

  it('rejects malformed CSV quoting and empty inputs', () => {
    expect(() => parseCsv('"unterminated', ';')).toThrow(/unterminated quoted field/)
    expect(() => parseCsv('"closed"trailing;b', ';')).toThrow(/after closing quote/)
    expect(() => parseCsv('mid"quote;b', ';')).toThrow(/quote inside an unquoted field/)
    expect(() => parseCsv('', ';')).toThrow(/empty/)
  })
})

describe('source normalizers', () => {
  it('normalizes ABC, 123, and TLV zonage values', () => {
    expect(normalizeAbc('Abis', '75056')).toBe('A bis')
    expect(normalizeAbc('B1', '01053')).toBe('B1')
    expect(() => normalizeAbc('Z', '01053')).toThrow(/zonage ABC/)

    expect(normalizeZone123('1bis', '75056')).toBe('1 bis')
    expect(normalizeZone123('3', '01053')).toBe('3')
    expect(() => normalizeZone123('4', '01053')).toThrow(/zonage 123/)

    expect(normalizeTlv('1. Zone très tendue', '75056')).toBe('oui')
    expect(normalizeTlv('2. Zone tendue', '69123')).toBe('oui')
    expect(normalizeTlv('3. Non tendue', '01001')).toBe('non')
    expect(() => normalizeTlv('4. Autre', '01001')).toThrow(/zonage TLV/)
  })
})

describe('COG movement resolution and lookups', () => {
  it('follows fusion chains and rejects cycles or ambiguity', () => {
    const communes = new Map([
      ['01003', { typecom: 'COM', reg: '84', dep: '01', libelle: 'Nouvelle', comparent: '' }]
    ])
    const movements = new Map([
      [
        '01001',
        [
          { date: '2016-01-01', next: '01002', type: 'COM' },
          { date: '2016-01-01', next: '01001', type: 'COMD' }
        ]
      ],
      ['01002', [{ date: '2019-01-01', next: '01003', type: 'COM' }]]
    ])
    expect(absorbingCommunes(movements.get('01001')!, '01001')).toEqual(['01002'])
    expect(activeFromMovements(movements, communes, '01001')).toBe('01003')

    const cyclic = new Map([
      ['01010', [{ date: '2020-01-01', next: '01011', type: 'COM' }]],
      ['01011', [{ date: '2020-01-01', next: '01010', type: 'COM' }]]
    ])
    expect(() => activeFromMovements(cyclic, communes, '01010')).toThrow(/cycle/)

    const ambiguous = new Map([
      [
        '01020',
        [
          { date: '2020-01-01', next: '01021', type: 'COM' },
          { date: '2020-01-01', next: '01022', type: 'COM' }
        ]
      ]
    ])
    expect(() => activeFromMovements(ambiguous, communes, '01020')).toThrow(/ambiguous/)
  })

  it('inherits oui for merged communes when any former commune is oui', () => {
    const map = new Map([
      ['01001', 'non' as const],
      ['01002', 'oui' as const]
    ])
    expect(yesNoHit(map, ['01999'], ['01001', '01002'])).toBe('oui')
    expect(yesNoHit(map, ['01999'], ['01001'])).toBe('non')
    expect(yesNoHit(map, ['01001'], ['01002'])).toBe('non')
    expect(yesNoHit(map, ['01999'], ['01888'])).toBeUndefined()
  })

  it('locates active communes, COM communes, merged communes, and territory fallbacks', () => {
    const cog: CogData = {
      communes: new Map([
        ['01053', { typecom: 'COM', reg: '84', dep: '01', libelle: 'Bourg', comparent: '' }]
      ]),
      comerCommunes: new Map([
        ['97701', { libelle: 'Saint-Barthélemy', comer: '977', comerLibelle: 'Saint-Barthélemy' }]
      ]),
      comer: new Map([['986', 'Wallis-et-Futuna']]),
      departments: new Map([['01', 'Ain']]),
      regions: new Map([['84', 'Auvergne-Rhône-Alpes']]),
      movements: new Map([['01999', [{ date: '2020-01-01', next: '01053', type: 'COM' }]]])
    }

    expect(locate('01053', '01000', cog)).toMatchObject({
      kind: 'commune',
      nomCommune: 'Bourg',
      activeCode: '01053'
    })
    expect(locate('01999', '01000', cog)).toMatchObject({
      kind: 'commune',
      nomCommune: 'Bourg',
      activeCode: '01053'
    })
    expect(locate('97701', '97133', cog)).toMatchObject({
      kind: 'com',
      nomCommune: 'Saint-Barthélemy',
      codeDepartement: '977'
    })
    expect(locate('98611', '98600', cog)).toMatchObject({
      kind: 'com',
      nomCommune: 'Wallis-et-Futuna',
      codeDepartement: '986'
    })
    expect(() => locate('99999', '99999', cog)).toThrow(/no INSEE commune/)
  })
})

describe('validateRowFields', () => {
  it('accepts valid sorted rows and counts distinct postal codes', () => {
    const rows = [
      sampleRow({ code_postal: '01000', code_insee: '01053', nom_commune: 'Bourg-en-Bresse' }),
      sampleRow({
        code_postal: '01000',
        code_insee: '01344',
        nom_commune: 'Saint-Denis-lès-Bourg'
      }),
      sampleRow()
    ]
    const { postalCodes } = validateRowFields(rows)
    expect(postalCodes.size).toBe(2)
  })

  it('rejects duplicates, out-of-order rows, Monaco, non-NFC strings, and invalid enums', () => {
    expect(() => validateRowFields([sampleRow(), sampleRow()])).toThrow(/duplicate/)
    expect(() =>
      validateRowFields([
        sampleRow({ code_postal: '75001', code_insee: '75101' }),
        sampleRow({ code_postal: '01000', code_insee: '01053' })
      ])
    ).toThrow(/out of order/)
    expect(() =>
      validateRowFields([sampleRow({ code_postal: '98000', code_insee: '99138' })])
    ).toThrow(/Monaco/)
    expect(() => validateRowFields([sampleRow({ nom_commune: 'E\u0301pinal' })])).toThrow(
      /Unicode NFC/
    )
    expect(() =>
      validateRowFields([
        sampleRow({ est_zone_tendue: 'maybe' as ZipcodeCsvRow['est_zone_tendue'] })
      ])
    ).toThrow(/est_zone_tendue/)
  })
})
