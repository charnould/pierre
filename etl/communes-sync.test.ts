import { describe, expect, it } from 'bun:test'
import { join } from 'node:path'

import { parseCsvText } from '../shared/csv'
import { type CommuneRecord } from './communes'
import {
  absorbingCommunes,
  activeFromMovements,
  boolHit,
  buildCoreCommuneRows,
  buildFormerCogRows,
  canonicalInsee,
  type CogData,
  encodeCommunesCsv,
  encodeFormerCogCsv,
  type FormerCogRow,
  normalizeAbc,
  normalizeTlv,
  normalizeZone123,
  validateCommuneFields,
  validateDatasets,
  validateFormerCogFields
} from './communes-sync'

function sampleCommune(overrides: Partial<CommuneRecord> = {}): CommuneRecord {
  return {
    code_commune_insee: '75101',
    nom_commune: 'Paris 1er Arrondissement',
    nom_epci: 'Métropole du Grand Paris',
    code_departement: '75',
    nom_departement: 'Paris',
    nom_region: 'Île-de-France',
    zonage_abc: 'A bis',
    zonage_123: '1 bis',
    est_zone_tendue: 'true',
    est_frr_zrr: 'false',
    ...overrides
  }
}

describe('normalizers', () => {
  it('normalizes INSEE codes and rejects malformed values', () => {
    expect(canonicalInsee('1001', 'test')).toBe('01001')
    expect(canonicalInsee('2A004', 'test')).toBe('2A004')
    expect(() => canonicalInsee('999999', 'test')).toThrow(/invalid INSEE/)
    expect(() => canonicalInsee('2C001', 'test')).toThrow(/invalid INSEE/)
  })

  it('normalizes ABC, 123, and TLV zonage values', () => {
    expect(normalizeAbc('Abis', '75056')).toBe('A bis')
    expect(normalizeAbc('B1', '01053')).toBe('B1')
    expect(() => normalizeAbc('Z', '01053')).toThrow(/zonage ABC/)

    expect(normalizeZone123('1bis', '75056')).toBe('1 bis')
    expect(normalizeZone123('3', '01053')).toBe('3')
    expect(() => normalizeZone123('4', '01053')).toThrow(/zonage 123/)

    expect(normalizeTlv('1. Zone très tendue', '75056')).toBe(true)
    expect(normalizeTlv('2. Zone tendue', '69123')).toBe(true)
    expect(normalizeTlv('3. Non tendue', '01001')).toBe(false)
    expect(() => normalizeTlv('4. Autre', '01001')).toThrow(/zonage TLV/)
  })
})

describe('COG movement resolution and lookups', () => {
  it('follows fusion chains and rejects cycles or ambiguity', () => {
    const communes = new Map([
      [
        '01003',
        {
          typecom: 'COM',
          reg: '84',
          dep: '01',
          libelle: 'Nouvelle',
          comparent: ''
        }
      ]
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

  it('inherits true for merged communes when any former commune is true', () => {
    const map = new Map([
      ['01001', false],
      ['01002', true]
    ])
    expect(boolHit(map, ['01999'], ['01001', '01002'])).toBe(true)
    expect(boolHit(map, ['01999'], ['01001'])).toBe(false)
    expect(boolHit(map, ['01001'], ['01002'])).toBe(false)
    expect(boolHit(map, ['01999'], ['01888'])).toBeUndefined()
  })
})

describe('Core Data HLM communes & former-cog builders', () => {
  it('builds active communes (including PLM mother + COM) and former-cog table in RFC 4180 comma UTF-8 no-BOM LF', () => {
    const cog: CogData = {
      communes: new Map([
        [
          '75056',
          {
            typecom: 'COM',
            reg: '11',
            dep: '75',
            libelle: 'Paris',
            comparent: ''
          }
        ],
        [
          '75101',
          {
            typecom: 'ARM',
            reg: '11',
            dep: '75',
            libelle: 'Paris 1er Arrondissement',
            comparent: '75056'
          }
        ],
        [
          '01053',
          {
            typecom: 'COM',
            reg: '84',
            dep: '01',
            libelle: 'Bourg-en-Bresse',
            comparent: ''
          }
        ],
        [
          '01999',
          {
            typecom: 'COMD',
            reg: '84',
            dep: '01',
            libelle: 'Ancienne',
            comparent: '01053'
          }
        ]
      ]),
      comerCommunes: new Map([
        [
          '97701',
          {
            libelle: 'Saint-Barthélemy',
            comer: '977',
            comerLibelle: 'Saint-Barthélemy'
          }
        ]
      ]),
      departments: new Map([
        ['75', 'Paris'],
        ['01', 'Ain']
      ]),
      regions: new Map([
        ['11', 'Île-de-France'],
        ['84', 'Auvergne-Rhône-Alpes']
      ]),
      movements: new Map([['01888', [{ date: '2019-01-01', next: '01053', type: 'COM' }]]])
    }

    const communes = buildCoreCommuneRows(
      cog,
      new Map([['75056', 'Métropole du Grand Paris']]),
      new Map([
        ['75056', 'A bis'],
        ['01053', 'B2']
      ]),
      new Map([['75056', '1 bis']]),
      new Map([
        ['75056', true],
        ['01053', false]
      ]),
      new Map([['75056', false]])
    )
    expect(communes.map((row) => row.code_commune_insee)).toEqual([
      '01053',
      '75056',
      '75101',
      '97701'
    ])
    expect(communes.find((row) => row.code_commune_insee === '75101')).toMatchObject({
      nom_epci: 'Métropole du Grand Paris',
      zonage_abc: 'A bis',
      zonage_123: '1 bis',
      est_zone_tendue: 'true',
      est_frr_zrr: 'false'
    })
    expect(communes.find((row) => row.code_commune_insee === '97701')).toMatchObject({
      nom_epci: '',
      est_zone_tendue: '',
      est_frr_zrr: ''
    })

    const csv = encodeCommunesCsv(communes)
    expect(csv.charCodeAt(0)).not.toBe(0xfeff)
    expect(csv).not.toContain('\r')
    expect(csv.split('\n')[0]).toBe(
      'code_commune_insee,nom_commune,nom_epci,code_departement,nom_departement,nom_region,zonage_abc,zonage_123,est_zone_tendue,est_frr_zrr'
    )

    const formers = buildFormerCogRows(cog)
    expect(formers).toEqual([
      { ancien_code: '01888', code_commune_insee: '01053' },
      { ancien_code: '01999', code_commune_insee: '01053' }
    ])
    const formerCsv = encodeFormerCogCsv(formers)
    expect(formerCsv.charCodeAt(0)).not.toBe(0xfeff)
    expect(formerCsv).toBe('ancien_code,code_commune_insee\n01888,01053\n01999,01053\n')
  })
})

describe('dataset validation', () => {
  it('rejects duplicate, out-of-order, non-NFC, and invalid commune rows', () => {
    expect(() => validateCommuneFields([sampleCommune(), sampleCommune()])).toThrow(/duplicate/)
    expect(() =>
      validateCommuneFields([
        sampleCommune({ code_commune_insee: '75101' }),
        sampleCommune({ code_commune_insee: '01053' })
      ])
    ).toThrow(/out of order/)
    expect(() => validateCommuneFields([sampleCommune({ nom_commune: 'E\u0301pinal' })])).toThrow(
      /Unicode NFC/
    )
    expect(() => validateCommuneFields([sampleCommune({ est_zone_tendue: 'oui' })])).toThrow(
      /est_zone_tendue/
    )
    expect(() => validateCommuneFields([sampleCommune({ zonage_abc: 'Z' })])).toThrow(/zonage_abc/)
  })

  it('rejects invalid former-cog mappings', () => {
    const active = new Set(['01053', '75056'])
    expect(() =>
      validateFormerCogFields([{ ancien_code: '01053', code_commune_insee: '75056' }], active)
    ).toThrow(/active commune/)
    expect(() =>
      validateFormerCogFields([{ ancien_code: '01999', code_commune_insee: '99999' }], active)
    ).toThrow(/unknown target/)
    expect(() =>
      validateFormerCogFields(
        [
          { ancien_code: '02000', code_commune_insee: '01053' },
          { ancien_code: '01999', code_commune_insee: '01053' }
        ],
        active
      )
    ).toThrow(/out of order/)
  })

  it('validates the committed communes.csv and former-cog.csv reference files', async () => {
    const [communesText, formerText] = await Promise.all([
      Bun.file(join(import.meta.dir, 'communes.csv')).text(),
      Bun.file(join(import.meta.dir, 'former-cog.csv')).text()
    ])
    const [communesParsed, formerParsed] = await Promise.all([
      parseCsvText(communesText),
      parseCsvText(formerText)
    ])
    expect(communesParsed.hasBom).toBe(false)
    expect(formerParsed.hasBom).toBe(false)
    validateDatasets(communesParsed.rows as CommuneRecord[], formerParsed.rows as FormerCogRow[])
  })
})
