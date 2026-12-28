import { describe, expect, it } from 'bun:test'

import {
  CORE_DATA_CONTRACT,
  CORE_META_FILENAME,
  coreDataContractForFilename,
  DATASTORE_TABLES,
  firstListLine,
  isCompatibleCoreSpecVersion,
  parseCoreMeta,
  REQUIRED_CORE_FILENAMES,
  sqlFirstLine,
  sqlTypeForCoreColumn
} from './core-data'

describe('shared/core-data', () => {
  it('derives all 7 normative Core Data HLM v1.0 tables from core-data-hlm.json', () => {
    expect(CORE_META_FILENAME).toBe('core.meta.json')
    expect(DATASTORE_TABLES).toEqual([
      'patrimoine',
      'baux',
      'communes',
      'ecritures_locataires',
      'reclamations',
      'candidatures',
      'prestations_travaux'
    ])
    expect(REQUIRED_CORE_FILENAMES).toEqual([
      'core.patrimoine.csv',
      'core.baux.csv',
      'core.communes.csv'
    ])
    expect(coreDataContractForFilename('core.ecritures_locataires.csv')?.primaryKey).toBe(
      'id_ecriture'
    )
    expect(coreDataContractForFilename('core.prestations_travaux.csv')?.primaryKey).toBe(
      'id_prestation'
    )
    expect(coreDataContractForFilename('core.comptes.csv')).toBeNull()
    expect(coreDataContractForFilename('core.travaux.csv')).toBeNull()
  })

  it('maps Core Data column types to SQLite native affinities', () => {
    const patrimoine = CORE_DATA_CONTRACT.find((t) => t.table === 'patrimoine')!
    expect(sqlTypeForCoreColumn(patrimoine.columnByName.get('id_lot'))).toBe('TEXT')
    expect(sqlTypeForCoreColumn(patrimoine.columnByName.get('numero_etage'))).toBe('INTEGER')
    expect(sqlTypeForCoreColumn(patrimoine.columnByName.get('est_en_qpv'))).toBe('INTEGER')
    expect(sqlTypeForCoreColumn(patrimoine.columnByName.get('surface_en_m2'))).toBe('REAL')
    expect(sqlTypeForCoreColumn(patrimoine.columnByName.get('dpe_realise_le'))).toBe('TEXT')
  })

  it('validates core.meta.json strictly (version, IANA tz, 1:1 extractions, socle date)', () => {
    expect(isCompatibleCoreSpecVersion('1.0')).toBe(true)
    expect(isCompatibleCoreSpecVersion('1.2')).toBe(true)
    expect(isCompatibleCoreSpecVersion('2.0')).toBe(false)

    const valid = JSON.stringify({
      version_standard: '1.0',
      fuseau_horaire_iana: 'Europe/Paris',
      extractions: {
        'core.patrimoine.csv': '2026-12-02T06:00:00',
        'core.baux.csv': '2026-12-02T06:00:00',
        'core.communes.csv': '2026-12-02T06:00:00',
        'core.ecritures_locataires.csv': '2026-12-02T06:00:00'
      }
    })
    const ok = parseCoreMeta(
      valid,
      new Set([
        'core.patrimoine.csv',
        'core.baux.csv',
        'core.communes.csv',
        'core.ecritures_locataires.csv'
      ])
    )
    expect(ok.ok).toBe(true)

    const mismatch = parseCoreMeta(valid, new Set(['core.patrimoine.csv', 'core.baux.csv']))
    expect(mismatch.ok).toBe(false)

    const diffSocleDate = parseCoreMeta(
      JSON.stringify({
        version_standard: '1.0',
        fuseau_horaire_iana: 'Europe/Paris',
        extractions: {
          'core.patrimoine.csv': '2026-12-02T06:00:00',
          'core.baux.csv': '2026-12-01T06:00:00',
          'core.communes.csv': '2026-12-02T06:00:00'
        }
      })
    )
    expect(diffSocleDate.ok).toBe(false)

    const badTz = parseCoreMeta(
      JSON.stringify({
        version_standard: '1.0',
        fuseau_horaire_iana: 'Mars/Olympus',
        extractions: {
          'core.patrimoine.csv': '2026-12-02',
          'core.baux.csv': '2026-12-02',
          'core.communes.csv': '2026-12-02'
        }
      })
    )
    expect(badTz.ok).toBe(false)
  })

  it('extracts line 1 from multiline Core Data lists', () => {
    expect(firstListLine(null)).toBeNull()
    expect(firstListLine('')).toBeNull()
    expect(firstListLine('alice@example.fr')).toBe('alice@example.fr')
    expect(firstListLine('alice@example.fr\nbob@example.fr')).toBe('alice@example.fr')
    expect(sqlFirstLine('bx."emails_titulaires"')).toContain('char(10)')
  })
})
