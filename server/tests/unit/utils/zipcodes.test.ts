import { Database } from 'bun:sqlite'
import { afterAll, describe, expect, it } from 'bun:test'

import { parseCsvLine } from '../../../../shared/csv'
import { ZIPCODES_COLUMNS } from '../../../../shared/zipcodes'
import { import_rows } from '../../../utils/knowledge/sqlite-table-import'
import {
  COMMUNES_TABLE,
  import_communes_table,
  is_code_postal_column,
  is_keep_as_text_column,
  normalize_code_postal,
  parse_zipcodes_csv,
  ZIPCODES_CSV_PATH
} from '../../../utils/knowledge/zipcodes'

const TEST_CSV = 'datastores/_test_zipcodes.csv'

afterAll(async () => {
  await Bun.file(TEST_CSV)
    .delete()
    .catch(() => {})
})

const csv = (...rows: string[]): string =>
  [`\uFEFF${ZIPCODES_COLUMNS.join(';')}`, ...rows].join('\n')

describe('normalize_code_postal', () => {
  it('pads Excel numbers and digit-only strings to five digits', () => {
    expect(normalize_code_postal(1000)).toBe('01000')
    expect(normalize_code_postal('1000')).toBe('01000')
    expect(normalize_code_postal('01000')).toBe('01000')
    expect(normalize_code_postal('75001')).toBe('75001')
  })

  it('rejects empty, fractional, signed, contaminated, and overlong values', () => {
    for (const value of [null, undefined, '', '   ', 'abc', '75-001', 1000.5, -1000, '123456']) {
      expect(normalize_code_postal(value)).toBeNull()
    }
  })
})

describe('identifier text columns', () => {
  it('recognizes postal, INSEE, department, id_*, SIREN, CAF, and SNE headers', () => {
    expect(is_code_postal_column('Code Postal')).toBe(true)
    expect(is_code_postal_column('code_insee')).toBe(false)
    expect(is_keep_as_text_column('code_postal')).toBe(true)
    expect(is_keep_as_text_column('Code Insee')).toBe(true)
    expect(is_keep_as_text_column('code_departement')).toBe(true)
    expect(is_keep_as_text_column('id_lot')).toBe(true)
    expect(is_keep_as_text_column('ids_lots_candidats')).toBe(true)
    expect(is_keep_as_text_column('siren_prestataire')).toBe(true)
    expect(is_keep_as_text_column('numero_allocataire_caf')).toBe(true)
    expect(is_keep_as_text_column('numero_demande_sne')).toBe(true)
    expect(is_keep_as_text_column('loyer_mensuel_hors_charges_en_euros')).toBe(false)
  })

  it('keeps identifiers as TEXT and imports communes when code_insee is present', async () => {
    const db = new Database(':memory:')
    await import_rows(db, 'patrimoine', [
      {
        id_lot: '00123',
        code_postal: 1000,
        code_insee: '01053',
        code_departement: '01',
        siren_prestataire: '012345678',
        numero_allocataire_caf: '0004567',
        numero_demande_sne: '012345678901234567'
      }
    ])

    const types = Object.fromEntries(
      db
        .query<{ name: string; type: string }, []>('PRAGMA table_info("patrimoine")')
        .all()
        .map(({ name, type }) => [name, type])
    )
    const row = db
      .query<Record<string, unknown>, []>(
        'SELECT id_lot, code_postal, code_insee, code_departement, siren_prestataire, numero_allocataire_caf, numero_demande_sne FROM patrimoine'
      )
      .get()
    const reference_count = db
      .query<{ n: number }, []>(`SELECT COUNT(*) AS n FROM ${COMMUNES_TABLE}`)
      .get()!.n
    db.close()

    expect(types).toMatchObject({
      id_lot: 'TEXT',
      code_postal: 'TEXT',
      code_insee: 'TEXT',
      code_departement: 'TEXT',
      siren_prestataire: 'TEXT',
      numero_allocataire_caf: 'TEXT',
      numero_demande_sne: 'TEXT'
    })
    expect(row).toEqual({
      id_lot: '00123',
      code_postal: '01000',
      code_insee: '01053',
      code_departement: '01',
      siren_prestataire: '012345678',
      numero_allocataire_caf: '0004567',
      numero_demande_sne: '012345678901234567'
    })
    expect(reference_count).toBe(35_009)
  })
})

describe('zipcodes CSV parsing', () => {
  it('supports BOM, accents, empty cells, quoted delimiters, newlines, and doubled quotes', () => {
    const content = csv(
      '04120;04039;Castellane;"CC Alpes; Provence ""Sources\nde lumière""";Alpes-de-Haute-Provence;04;Provence-Alpes-Côte d\'Azur;C;3;non;oui',
      '97133;97123;Saint-Barthélemy;;Saint-Barthélemy;977;Saint-Barthélemy;;;;'
    )

    const rows = parse_zipcodes_csv(content)
    expect(rows).toHaveLength(2)
    expect(rows[0]).toMatchObject({
      code_postal: '04120',
      nom_commune: 'Castellane',
      nom_epci: 'CC Alpes; Provence "Sources\nde lumière"',
      zonage_abc: 'C',
      est_zone_tendue: 'non',
      est_frr_zrr: 'oui'
    })
    expect(rows[1]).toMatchObject({
      code_postal: '97133',
      nom_epci: null,
      zonage_abc: null,
      zonage_123: null,
      est_zone_tendue: null,
      est_frr_zrr: null
    })
  })

  it('parses one quoted line independently', () => {
    expect(parseCsvLine('a;"b;c";"d""e"')).toEqual(['a', 'b;c', 'd"e'])
  })

  it('rejects schema drift, invalid identifiers, duplicate localities, and malformed quoting', () => {
    expect(() => parse_zipcodes_csv('foo;bar\n1;2')).toThrow(/header mismatch/)
    expect(() =>
      parse_zipcodes_csv(
        csv('7500X;75056;Paris;Métropole du Grand Paris;Paris;75;Île-de-France;A bis;1 bis;oui;non')
      )
    ).toThrow(/invalid code_postal/)
    expect(() =>
      parse_zipcodes_csv(
        csv(
          '75001;75056;Paris;Métropole du Grand Paris;Paris;75;Île-de-France;A bis;1 bis;oui;non',
          '75001;75056;Paris;Métropole du Grand Paris;Paris;75;Île-de-France;A bis;1 bis;oui;non'
        )
      )
    ).toThrow(/duplicate/)
    expect(() => parse_zipcodes_csv(`${ZIPCODES_COLUMNS.join(';')}\n"unterminated`)).toThrow(
      /unterminated/
    )
  })
})

describe('communes import', () => {
  it('streams the versioned source with unique code_insee, accents, Corsica, overseas, and PLM mother communes', async () => {
    const db = new Database(':memory:')
    const imported = await import_communes_table(db)
    const bourg = db
      .query<{ nom_commune: string }, []>(
        `SELECT nom_commune FROM ${COMMUNES_TABLE} WHERE code_insee = '01053'`
      )
      .get()
    const edge_rows = db
      .query<{ n: number }, []>(
        `SELECT COUNT(*) AS n FROM ${COMMUNES_TABLE}
         WHERE nom_commune = 'Saint-Denis-lès-Bourg'
            OR code_insee = '2A004'
            OR code_insee = '97701'`
      )
      .get()!.n
    const paris_1er = db
      .query<{ nom_commune: string; est_zone_tendue: string; est_frr_zrr: string }, []>(
        `SELECT nom_commune, est_zone_tendue, est_frr_zrr FROM ${COMMUNES_TABLE}
         WHERE code_insee = '75101'`
      )
      .get()
    const plm_mothers = db
      .query<{ code_insee: string; nom_commune: string; code_departement: string }, []>(
        `SELECT code_insee, nom_commune, code_departement FROM ${COMMUNES_TABLE}
         WHERE code_insee IN ('75056', '69123', '13055') ORDER BY code_insee`
      )
      .all()
    const saint_barthelemy = db
      .query<{ est_zone_tendue: string | null; est_frr_zrr: string | null }, []>(
        `SELECT est_zone_tendue, est_frr_zrr FROM ${COMMUNES_TABLE}
         WHERE code_insee = '97701'`
      )
      .get()
    db.close()

    expect(Bun.file(ZIPCODES_CSV_PATH).size).toBe(3_257_602)
    expect(imported).toBe(35_009)
    expect(bourg).toEqual({ nom_commune: 'Bourg-en-Bresse' })
    expect(edge_rows).toBe(3)
    expect(paris_1er).toMatchObject({ est_zone_tendue: 'oui', est_frr_zrr: 'non' })
    expect(plm_mothers).toEqual([
      { code_insee: '13055', nom_commune: 'Marseille', code_departement: '13' },
      { code_insee: '69123', nom_commune: 'Lyon', code_departement: '69' },
      { code_insee: '75056', nom_commune: 'Paris', code_departement: '75' }
    ])
    expect(saint_barthelemy).toEqual({ est_zone_tendue: null, est_frr_zrr: null })
  })

  it('is idempotent and enforces PRIMARY KEY uniqueness on code_insee', async () => {
    const db = new Database(':memory:')
    await import_communes_table(db)
    await import_communes_table(db)

    const counts = db
      .query<{ total: number; distinct_keys: number }, []>(
        `SELECT COUNT(*) AS total, COUNT(DISTINCT code_insee) AS distinct_keys
         FROM ${COMMUNES_TABLE}`
      )
      .get()!
    const pk_col = db
      .query<{ name: string; pk: number }, []>(`PRAGMA table_info("${COMMUNES_TABLE}")`)
      .all()
      .find((col) => col.pk === 1)?.name
    db.close()

    expect(counts).toEqual({ total: 35_009, distinct_keys: 35_009 })
    expect(pk_col).toBe('code_insee')
  })

  it('serializes concurrent imports on one connection and converges without staging tables', async () => {
    const db = new Database(':memory:')
    const counts = await Promise.all([
      import_communes_table(db),
      import_communes_table(db),
      import_communes_table(db)
    ])

    const published = db
      .query<{ total: number; distinct_keys: number }, []>(
        `SELECT COUNT(*) AS total, COUNT(DISTINCT code_insee) AS distinct_keys
         FROM ${COMMUNES_TABLE}`
      )
      .get()!
    const staging_tables = db
      .query<{ n: number }, []>(
        `SELECT COUNT(*) AS n FROM sqlite_master
         WHERE type = 'table' AND name LIKE '${COMMUNES_TABLE}__import_%'`
      )
      .get()!.n
    db.close()

    expect(counts).toEqual([35_009, 35_009, 35_009])
    expect(published).toEqual({ total: 35_009, distinct_keys: 35_009 })
    expect(staging_tables).toBe(0)
  })

  it('keeps the published table unchanged when strict streaming validation fails', async () => {
    const db = new Database(':memory:')
    await Bun.write(
      TEST_CSV,
      csv('01000;01053;Bourg-en-Bresse;CA du Bassin;Ain;01;Auvergne-Rhône-Alpes;B2;3;non;non')
    )
    await import_communes_table(db, TEST_CSV)

    await Bun.write(
      TEST_CSV,
      csv(
        '01000;01053;Bourg-en-Bresse;CA du Bassin;Ain;01;Auvergne-Rhône-Alpes;B2;3;non;non',
        '01000;01053;Doublon;CA du Bassin;Ain;01;Auvergne-Rhône-Alpes;B2;3;non;non'
      )
    )
    await expect(import_communes_table(db, TEST_CSV)).rejects.toThrow(/duplicate/)

    expect(
      db.query<{ nom_commune: string }, []>(`SELECT nom_commune FROM ${COMMUNES_TABLE}`).get()
    ).toEqual({ nom_commune: 'Bourg-en-Bresse' })
    expect(
      db
        .query<{ n: number }, []>(
          `SELECT COUNT(*) AS n FROM sqlite_master
           WHERE type = 'table' AND name LIKE '${COMMUNES_TABLE}__import_%'`
        )
        .get()!.n
    ).toBe(0)
    db.close()
  })
})
