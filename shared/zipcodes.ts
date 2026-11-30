export const ZIPCODES_COLUMNS = [
  'code_postal',
  'code_insee',
  'nom_commune',
  'nom_epci',
  'nom_departement',
  'code_departement',
  'nom_region',
  'zonage_abc',
  'zonage_123',
  'est_zone_tendue',
  'est_frr_zrr'
] as const

export type ZipcodeColumn = (typeof ZIPCODES_COLUMNS)[number]

export const COMMUNES_COLUMNS = [
  'code_insee',
  'nom_commune',
  'nom_epci',
  'code_departement',
  'nom_departement',
  'nom_region',
  'zonage_abc',
  'zonage_123',
  'est_zone_tendue',
  'est_frr_zrr'
] as const

export type CommuneColumn = (typeof COMMUNES_COLUMNS)[number]

export const POSTAL_CODE = /^\d{5}$/
const INSEE_CODE = /^(?:\d{5}|2[AB]\d{3})$/
const DEPARTMENT_CODE = /^(?:\d{2,3}|2[AB])$/

const ABC_ZONES = ['A bis', 'A', 'B1', 'B2', 'C'] as const
export type AbcZone = (typeof ABC_ZONES)[number]
const ABC_ZONE_SET: ReadonlySet<string> = new Set(ABC_ZONES)

const NUMERIC_ZONES = ['1', '1 bis', '2', '3'] as const
export type NumericZone = (typeof NUMERIC_ZONES)[number]
const NUMERIC_ZONE_SET: ReadonlySet<string> = new Set(NUMERIC_ZONES)

export type YesNo = 'oui' | 'non'

export type ZipcodeCsvRow = {
  code_postal: string
  code_insee: string
  nom_commune: string
  nom_epci: string
  nom_departement: string
  code_departement: string
  nom_region: string
  zonage_abc: AbcZone | ''
  zonage_123: NumericZone | ''
  est_zone_tendue: YesNo | ''
  est_frr_zrr: YesNo | ''
}

export const isAbcZone = (value: string): value is AbcZone => ABC_ZONE_SET.has(value)
export const isNumericZone = (value: string): value is NumericZone => NUMERIC_ZONE_SET.has(value)
const isYesNo = (value: string): value is YesNo => value === 'oui' || value === 'non'

export const validateZipcodeRow = (
  row: Record<ZipcodeColumn, string>,
  context: string
): ZipcodeCsvRow => {
  if (!POSTAL_CODE.test(row.code_postal)) throw new Error(`${context}: invalid code_postal`)
  if (!INSEE_CODE.test(row.code_insee)) throw new Error(`${context}: invalid code_insee`)
  if (!DEPARTMENT_CODE.test(row.code_departement)) {
    throw new Error(`${context}: invalid code_departement`)
  }
  if (!row.nom_commune || !row.nom_departement || !row.nom_region) {
    throw new Error(`${context}: missing required locality name`)
  }

  const zonage_abc =
    row.zonage_abc === '' ? '' : isAbcZone(row.zonage_abc) ? row.zonage_abc : undefined
  if (zonage_abc === undefined) throw new Error(`${context}: invalid zonage_abc`)

  const zonage_123 =
    row.zonage_123 === '' ? '' : isNumericZone(row.zonage_123) ? row.zonage_123 : undefined
  if (zonage_123 === undefined) throw new Error(`${context}: invalid zonage_123`)

  const est_zone_tendue =
    row.est_zone_tendue === '' ? '' : isYesNo(row.est_zone_tendue) ? row.est_zone_tendue : undefined
  if (est_zone_tendue === undefined) throw new Error(`${context}: invalid est_zone_tendue`)

  const est_frr_zrr =
    row.est_frr_zrr === '' ? '' : isYesNo(row.est_frr_zrr) ? row.est_frr_zrr : undefined
  if (est_frr_zrr === undefined) throw new Error(`${context}: invalid est_frr_zrr`)

  return {
    code_postal: row.code_postal,
    code_insee: row.code_insee,
    nom_commune: row.nom_commune,
    nom_epci: row.nom_epci,
    nom_departement: row.nom_departement,
    code_departement: row.code_departement,
    nom_region: row.nom_region,
    zonage_abc,
    zonage_123,
    est_zone_tendue,
    est_frr_zrr
  }
}
