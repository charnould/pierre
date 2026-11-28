import { validateZipcodeRow, type ZipcodeCsvRow, ZIPCODES_COLUMNS } from '../../shared/zipcodes'

const METRO_OR_DOM = /^(?:\d{2}|2[AB]|97[1-4]|976)$/
const ISOLATED_COMMUNES = new Set(['22016', '29083', '29155', '85113'])
const EXPECTED_ACCENTS = ["Île-d'Aix", 'Île-de-France', "Provence-Alpes-Côte d'Azur"] as const

const SPOT_KEYS = new Set(['84000/84007', '75001/75101'])
const SPOT_POSTALS = new Set(['84110', '01000'])

const compareCode = (left: string, right: string): number =>
  left < right ? -1 : left > right ? 1 : 0

const formatRow = (row: ZipcodeCsvRow): string =>
  ZIPCODES_COLUMNS.map((column) => row[column]).join(';')

export const validateRowFields = (rows: readonly ZipcodeCsvRow[]): { postalCodes: Set<string> } => {
  const seen = new Set<string>()
  const postalCodes = new Set<string>()

  for (const [offset, row] of rows.entries()) {
    const line = offset + 2
    for (const column of ZIPCODES_COLUMNS) {
      const value = row[column]
      if (value !== value.normalize('NFC')) {
        throw new Error(`line ${line}: ${column} is not Unicode NFC`)
      }
      if (value.includes('\r')) throw new Error(`line ${line}: ${column} contains CR`)
    }
    validateZipcodeRow(row, `line ${line}`)
    if (row.code_postal.startsWith('980') || row.code_insee === '99138') {
      throw new Error(`line ${line}: Monaco row`)
    }

    const key = `${row.code_postal}\0${row.code_insee}`
    if (seen.has(key)) {
      throw new Error(`line ${line}: duplicate ${row.code_postal}/${row.code_insee}`)
    }
    seen.add(key)
    postalCodes.add(row.code_postal)

    const previous = offset > 0 ? rows[offset - 1] : undefined
    if (
      previous &&
      (compareCode(previous.code_postal, row.code_postal) > 0 ||
        (previous.code_postal === row.code_postal &&
          compareCode(previous.code_insee, row.code_insee) > 0))
    ) {
      throw new Error(`line ${line}: row is out of order`)
    }
  }

  return { postalCodes }
}

const assertRowMatches = (
  row: ZipcodeCsvRow | undefined,
  label: string,
  expected: Partial<ZipcodeCsvRow>
): ZipcodeCsvRow => {
  if (!row) throw new Error(`missing ${label}`)
  for (const [key, value] of Object.entries(expected)) {
    if (row[key as keyof ZipcodeCsvRow] !== value) {
      throw new Error(`${label} mismatch (${key}): ${formatRow(row)}`)
    }
  }
  return row
}

const assertBusinessRows = (rows: readonly ZipcodeCsvRow[]): void => {
  const byKey = new Map<string, ZipcodeCsvRow>()
  const byPostal = new Map<string, ZipcodeCsvRow[]>()
  const foundAccents = new Set<string>()
  const emptyEpci = new Set<string>()
  const tendueYes = new Set<string>()
  const frrYes = new Set<string>()
  const saintBarthelemy: ZipcodeCsvRow[] = []
  let creuse = false
  let lozere = false
  let ruralNotTense = false

  for (const row of rows) {
    const key = `${row.code_postal}/${row.code_insee}`
    if (SPOT_KEYS.has(key)) byKey.set(key, row)
    if (SPOT_POSTALS.has(row.code_postal)) {
      const group = byPostal.get(row.code_postal)
      if (group) group.push(row)
      else byPostal.set(row.code_postal, [row])
    }

    if (row.code_insee === '97701') saintBarthelemy.push(row)

    for (const label of EXPECTED_ACCENTS) {
      if (row.nom_commune === label || row.nom_departement === label || row.nom_region === label) {
        foundAccents.add(label)
      }
    }

    if (!METRO_OR_DOM.test(row.code_departement)) {
      if (
        row.nom_epci ||
        row.zonage_abc ||
        row.zonage_123 ||
        row.est_zone_tendue ||
        row.est_frr_zrr
      ) {
        throw new Error(
          `COM ${row.code_insee} should have empty EPCI and zonages: ${formatRow(row)}`
        )
      }
      continue
    }

    if (!row.zonage_abc) throw new Error(`metro/DOM ${row.code_insee} has empty zonage_abc`)
    if (!row.est_zone_tendue) {
      throw new Error(`metro/DOM ${row.code_insee} has empty est_zone_tendue`)
    }
    if (!row.est_frr_zrr) throw new Error(`metro/DOM ${row.code_insee} has empty est_frr_zrr`)
    if (ISOLATED_COMMUNES.has(row.code_insee) && row.nom_epci) {
      throw new Error(`isolated commune ${row.code_insee} has an EPCI`)
    }
    if (!row.nom_epci) emptyEpci.add(row.code_insee)
    if (row.est_zone_tendue === 'oui') tendueYes.add(row.code_insee)
    if (row.est_frr_zrr === 'oui') {
      frrYes.add(row.code_insee)
      if (row.code_departement === '23') creuse = true
      if (row.code_departement === '48') lozere = true
    }
    if (row.code_insee === '01001' && row.est_zone_tendue === 'non') ruralNotTense = true
  }

  const avignon = assertRowMatches(byKey.get('84000/84007'), '84000/84007', {
    nom_commune: 'Avignon',
    code_departement: '84',
    nom_departement: 'Vaucluse',
    nom_region: "Provence-Alpes-Côte d'Azur"
  })
  if (!avignon.zonage_abc || !avignon.zonage_123) {
    throw new Error(`84000/84007 zonage mismatch: ${formatRow(avignon)}`)
  }

  assertRowMatches(byKey.get('75001/75101'), '75001/75101', {
    nom_commune: 'Paris 1er Arrondissement',
    nom_epci: 'Métropole du Grand Paris',
    zonage_abc: 'A bis',
    zonage_123: '1 bis',
    est_zone_tendue: 'oui',
    est_frr_zrr: 'non'
  })

  for (const [postal, expectedCommunes] of [
    ['84110', ['Vaison-la-Romaine', 'Puyméras']],
    ['01000', ['Bourg-en-Bresse', 'Saint-Denis-lès-Bourg']]
  ] as const) {
    const group = byPostal.get(postal) ?? []
    for (const commune of expectedCommunes) {
      if (!group.some((row) => row.nom_commune === commune)) {
        throw new Error(`${postal} does not list ${commune}`)
      }
    }
  }

  for (const expected of EXPECTED_ACCENTS) {
    if (!foundAccents.has(expected)) throw new Error(`missing accented label ${expected}`)
  }
  for (const code of ISOLATED_COMMUNES) {
    if (!emptyEpci.has(code)) throw new Error(`isolated commune ${code} is missing or has an EPCI`)
  }
  for (const code of emptyEpci) {
    if (!ISOLATED_COMMUNES.has(code)) throw new Error(`unexpected empty nom_epci for ${code}`)
  }
  if (tendueYes.size <= 3000 || !tendueYes.has('75101')) {
    throw new Error(`est_zone_tendue oui covers ${tendueYes.size} communes`)
  }
  if (!ruralNotTense) throw new Error('01001 is not est_zone_tendue=non')
  if (
    saintBarthelemy.length === 0 ||
    saintBarthelemy.some((row) => row.est_zone_tendue !== '' || row.est_frr_zrr !== '')
  ) {
    throw new Error('97701 is missing or not blank for est_zone_tendue/est_frr_zrr')
  }
  if (frrYes.size <= 15_000 || !creuse || !lozere) {
    throw new Error(
      `est_frr_zrr oui covers ${frrYes.size} communes (Creuse ${creuse}, Lozère ${lozere})`
    )
  }
}

export const validateRows = (
  rows: readonly ZipcodeCsvRow[]
): { rowCount: number; postalCodeCount: number } => {
  const { postalCodes } = validateRowFields(rows)
  if (rows.length <= 34_000) throw new Error(`only ${rows.length} rows`)
  if (postalCodes.size < 6000 || postalCodes.size > 7500 || postalCodes.size >= rows.length) {
    throw new Error(
      `unexpected distinct code_postal count ${postalCodes.size} for ${rows.length} rows`
    )
  }
  assertBusinessRows(rows)
  return { rowCount: rows.length, postalCodeCount: postalCodes.size }
}
