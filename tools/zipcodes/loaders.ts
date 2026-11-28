import PizZip from 'pizzip'
import * as XLSX from 'xlsx'

import { parseCsv } from '../../shared/csv'
import {
  type AbcZone,
  isAbcZone,
  isNumericZone,
  type NumericZone,
  POSTAL_CODE,
  type YesNo
} from '../../shared/zipcodes'
import {
  ABC_PATH,
  COG_PATH,
  EPCI_PATH,
  FRR_PATH,
  HEXASMAL_PATH,
  TLV_PATH,
  ZONE123_PATH
} from './sources'

export type Commune = {
  typecom: string
  reg: string
  dep: string
  libelle: string
  comparent: string
}

type ComerCommune = {
  libelle: string
  comer: string
  comerLibelle: string
}

export type Movement = { date: string; next: string; type: string }

export type CogData = {
  communes: Map<string, Commune>
  comerCommunes: Map<string, ComerCommune>
  comer: Map<string, string>
  departments: Map<string, string>
  regions: Map<string, string>
  movements: Map<string, Movement[]>
}

const TYPE_RANK: Record<string, number> = { COM: 2, ARM: 2, COMD: 1, COMA: 1 }
const MIN_COMMUNES = 30_000

const nfc = (value: string): string => value.normalize('NFC').trim()

export const canonicalInsee = (value: string, source: string): string => {
  const code = value.trim()
  if (/^\d{1,5}$/.test(code)) return code.padStart(5, '0')
  if (/^2[AB]\d{3}$/.test(code)) return code
  throw new Error(`${source}: invalid INSEE code "${value}"`)
}

export const normalizeAbc = (value: string, code: string): AbcZone => {
  const zone = nfc(value).replaceAll(/\s+/gu, ' ')
  if (/^abis$/iu.test(zone)) return 'A bis'
  if (isAbcZone(zone)) return zone
  throw new Error(`zonage ABC: unexpected value "${value}" for ${code}`)
}

export const normalizeZone123 = (value: string, code: string): NumericZone => {
  const zone = nfc(value).replaceAll(/\s+/gu, ' ')
  if (zone === '1bis') return '1 bis'
  if (isNumericZone(zone)) return zone
  throw new Error(`zonage 123: unexpected value "${value}" for ${code}`)
}

export const normalizeTlv = (value: string, code: string): YesNo => {
  const zone = value.trim()
  if (zone.startsWith('1.') || zone.startsWith('2.')) return 'oui'
  if (zone.startsWith('3.')) return 'non'
  throw new Error(`zonage TLV: unexpected value "${value}" for ${code}`)
}

const put = <T>(map: Map<string, T>, code: string, value: T, source: string): void => {
  const previous = map.get(code)
  if (previous === undefined) {
    map.set(code, value)
    return
  }
  if (previous !== value) throw new Error(`${source}: conflicting values for ${code}`)
}

const columnIndex = (header: string[], name: string): number => {
  const index = header.indexOf(name)
  if (index < 0) throw new Error(`missing column ${name} in [${header.join(' | ')}]`)
  return index
}

const matchingColumns = (header: string[], pattern: RegExp): number[] =>
  header.flatMap((name, index) => (pattern.test(name) ? [index] : []))

const records = (text: string, delimiter: string): { header: string[]; rows: string[][] } => {
  const table = parseCsv(text, delimiter)
  const firstRow = table[0]
  if (!firstRow) throw new Error('CSV is empty')
  const header = firstRow.map((value) => value.trim())
  if (header[0]?.startsWith('#')) header[0] = header[0].replace(/^#+/u, '')
  return { header, rows: table.slice(1) }
}

const cell = (row: string[], index: number): string => row[index] ?? ''

const readBytes = async (path: string): Promise<Uint8Array> =>
  new Uint8Array(await Bun.file(path).arrayBuffer())

const readText = async (path: string, encoding: string): Promise<string> =>
  new TextDecoder(encoding, { fatal: encoding === 'utf-8' }).decode(await readBytes(path))

const oneZipEntry = (zip: PizZip, pattern: RegExp, label: string): string => {
  const matches = Object.keys(zip.files).filter((entry) =>
    pattern.test(entry.split('/').at(-1) ?? entry)
  )
  const match = matches[0]
  if (matches.length !== 1 || !match) {
    throw new Error(`${label}: expected one ${pattern}, found ${matches.join(', ') || 'none'}`)
  }
  return match
}

const readZipUtf8 = (zip: PizZip, entry: string): string => {
  const file = zip.file(entry)
  if (!file) throw new Error(`missing zip entry ${entry}`)
  return new TextDecoder('utf-8', { fatal: true }).decode(file.asUint8Array())
}

const loadCogMap = (
  csv: string,
  codeColumn: string,
  labelColumn: string,
  label: string
): Map<string, string> => {
  const map = new Map<string, string>()
  const table = records(csv, ',')
  const codeIndex = columnIndex(table.header, codeColumn)
  const labelIndex = columnIndex(table.header, labelColumn)
  for (const row of table.rows) {
    put(map, cell(row, codeIndex).trim(), nfc(cell(row, labelIndex)), label)
  }
  return map
}

const loadInseeCsvMap = async <T>(
  path: string,
  label: string,
  selectColumns: (header: string[]) => { codeIndex: number; valueIndex: number },
  parseValue: (raw: string, code: string) => T
): Promise<Map<string, T>> => {
  const table = records(await readText(path, 'utf-8'), ';')
  const { codeIndex, valueIndex } = selectColumns(table.header)
  const map = new Map<string, T>()
  for (const row of table.rows) {
    const code = canonicalInsee(cell(row, codeIndex), label)
    put(map, code, parseValue(cell(row, valueIndex), code), label)
  }
  if (map.size < MIN_COMMUNES) throw new Error(`${label} has only ${map.size} communes`)
  return map
}

export const loadCog = async (): Promise<CogData> => {
  const zip = new PizZip(await readBytes(COG_PATH))
  const communeEntry = oneZipEntry(zip, /^v_commune_\d{4}\.csv$/u, 'COG')
  const departmentEntry = oneZipEntry(zip, /^v_departement_\d{4}\.csv$/u, 'COG')
  const regionEntry = oneZipEntry(zip, /^v_region_\d{4}\.csv$/u, 'COG')
  const comerCommuneEntry = oneZipEntry(zip, /^v_commune_comer_\d{4}\.csv$/u, 'COG')
  const comerEntry = oneZipEntry(zip, /^v_comer_\d{4}\.csv$/u, 'COG')
  const movementEntry = oneZipEntry(zip, /^v_mvt_commune_\d{4}\.csv$/u, 'COG')
  console.log(
    `cog files ${[communeEntry, departmentEntry, regionEntry, comerCommuneEntry, comerEntry, movementEntry].join(', ')}`
  )

  const communes = new Map<string, Commune>()
  const communeTable = records(readZipUtf8(zip, communeEntry), ',')
  const typeIndex = columnIndex(communeTable.header, 'TYPECOM')
  const comIndex = columnIndex(communeTable.header, 'COM')
  const regIndex = columnIndex(communeTable.header, 'REG')
  const depIndex = columnIndex(communeTable.header, 'DEP')
  const labelIndex = columnIndex(communeTable.header, 'LIBELLE')
  const parentIndex = columnIndex(communeTable.header, 'COMPARENT')
  for (const row of communeTable.rows) {
    const code = canonicalInsee(cell(row, comIndex), 'COG commune')
    const candidate: Commune = {
      typecom: cell(row, typeIndex).trim(),
      reg: cell(row, regIndex).trim(),
      dep: cell(row, depIndex).trim(),
      libelle: nfc(cell(row, labelIndex)),
      comparent: cell(row, parentIndex).trim()
    }
    const current = communes.get(code)
    if (!current || (TYPE_RANK[candidate.typecom] ?? 0) > (TYPE_RANK[current.typecom] ?? 0)) {
      communes.set(code, candidate)
    }
  }

  const comerCommunes = new Map<string, ComerCommune>()
  const comerCommuneTable = records(readZipUtf8(zip, comerCommuneEntry), ',')
  const comerCodeIndex = columnIndex(comerCommuneTable.header, 'COM_COMER')
  const comerLabelIndex = columnIndex(comerCommuneTable.header, 'LIBELLE')
  const comerParentIndex = columnIndex(comerCommuneTable.header, 'COMER')
  const comerParentLabelIndex = columnIndex(comerCommuneTable.header, 'LIBELLE_COMER')
  for (const row of comerCommuneTable.rows) {
    const code = canonicalInsee(cell(row, comerCodeIndex), 'COG COM')
    put(
      comerCommunes,
      code,
      {
        libelle: nfc(cell(row, comerLabelIndex)),
        comer: cell(row, comerParentIndex).trim(),
        comerLibelle: nfc(cell(row, comerParentLabelIndex))
      },
      'COG COM'
    )
  }

  const comer = loadCogMap(readZipUtf8(zip, comerEntry), 'COMER', 'LIBELLE', 'COG territory')
  const departments = loadCogMap(
    readZipUtf8(zip, departmentEntry),
    'DEP',
    'LIBELLE',
    'COG department'
  )
  const regions = loadCogMap(readZipUtf8(zip, regionEntry), 'REG', 'LIBELLE', 'COG region')

  const movements = new Map<string, Movement[]>()
  const movementTable = records(readZipUtf8(zip, movementEntry), ',')
  const beforeIndex = columnIndex(movementTable.header, 'COM_AV')
  const afterIndex = columnIndex(movementTable.header, 'COM_AP')
  const afterTypeIndex = columnIndex(movementTable.header, 'TYPECOM_AP')
  const dateIndex = columnIndex(movementTable.header, 'DATE_EFF')
  for (const row of movementTable.rows) {
    // Creations and suppressions have no commune on one side, so they are not a fusion chain.
    const beforeRaw = cell(row, beforeIndex).trim()
    const afterRaw = cell(row, afterIndex).trim()
    if (!beforeRaw || !afterRaw) continue
    const before = canonicalInsee(beforeRaw, 'COG movement')
    const after = canonicalInsee(afterRaw, 'COG movement')
    const move: Movement = {
      date: cell(row, dateIndex).trim(),
      next: after,
      type: cell(row, afterTypeIndex).trim()
    }
    const list = movements.get(before)
    if (list) list.push(move)
    else movements.set(before, [move])
  }

  if (communes.size < MIN_COMMUNES) throw new Error(`COG has only ${communes.size} communes`)
  if (departments.size === 0 || regions.size === 0) {
    throw new Error('COG departments or regions are empty')
  }
  return { communes, comerCommunes, comer, departments, regions, movements }
}

export const loadEpci = async (): Promise<Map<string, string>> => {
  const workbook = XLSX.read(await readBytes(EPCI_PATH), { type: 'array' })
  const sheetName = workbook.SheetNames[0]
  const sheet = sheetName ? workbook.Sheets[sheetName] : undefined
  if (!sheet) throw new Error('EPCI workbook has no worksheet')

  const rows = XLSX.utils.sheet_to_json<string[]>(sheet, { header: 1, raw: false, defval: '' })
  const header = (rows[0] ?? []).map((value) => String(value).trim())
  const inseeIndex = columnIndex(header, 'insee')
  const nameIndex = columnIndex(header, 'raison_sociale')

  const epci = new Map<string, string>()
  for (const [offset, row] of rows.slice(1).entries()) {
    const rawCode = String(row[inseeIndex] ?? '').trim()
    if (!rawCode) continue
    const name = nfc(String(row[nameIndex] ?? ''))
    if (!name) throw new Error(`EPCI row ${offset + 2} has no raison_sociale`)
    put(epci, canonicalInsee(rawCode, 'EPCI'), name, 'EPCI')
  }
  if (epci.size < MIN_COMMUNES) throw new Error(`EPCI has only ${epci.size} communes`)
  return epci
}

export const loadAbc = (): Promise<Map<string, AbcZone>> =>
  loadInseeCsvMap(
    ABC_PATH,
    'zonage ABC',
    (header) => {
      const codeIndex = columnIndex(header, 'CODGEO')
      const zoneIndexes = matchingColumns(header, /Zonage ABC/u)
      const valueIndex = zoneIndexes[0]
      if (zoneIndexes.length !== 1 || valueIndex === undefined) {
        throw new Error(`zonage ABC: expected one Zonage ABC column, found ${zoneIndexes.length}`)
      }
      return { codeIndex, valueIndex }
    },
    normalizeAbc
  )

export const loadZone123 = async (): Promise<Map<string, NumericZone>> => {
  const payload: unknown = JSON.parse(await readText(ZONE123_PATH, 'utf-8'))
  if (
    !payload ||
    typeof payload !== 'object' ||
    !('zone123' in payload) ||
    !Array.isArray(payload.zone123)
  ) {
    throw new Error('Zone123.json has no zone123 array')
  }
  const zones = new Map<string, NumericZone>()
  for (const item of payload.zone123) {
    if (!item || typeof item !== 'object') {
      throw new Error('Zone123.json item is missing codeInsee or zone')
    }
    const codeInsee = 'codeInsee' in item ? item.codeInsee : undefined
    const zone = 'zone' in item ? item.zone : undefined
    if (typeof codeInsee !== 'string' || !codeInsee || typeof zone !== 'string') {
      throw new Error('Zone123.json item is missing codeInsee or zone')
    }
    const code = canonicalInsee(codeInsee, 'zonage 123')
    put(zones, code, normalizeZone123(zone, code), 'zonage 123')
  }
  if (zones.size < MIN_COMMUNES) throw new Error(`zonage 123 has only ${zones.size} communes`)
  return zones
}

export const loadTlv = (): Promise<Map<string, YesNo>> =>
  loadInseeCsvMap(
    TLV_PATH,
    'zonage TLV',
    (header) => {
      const codeIndex = matchingColumns(header, /^CODGEO/u)[0]
      const valueIndex = matchingColumns(header, /Zonage TLV/u).at(-1)
      if (codeIndex === undefined || valueIndex === undefined) {
        throw new Error(
          `zonage TLV header has no CODGEO*/Zonage TLV* column: ${header.join(' | ')}`
        )
      }
      return { codeIndex, valueIndex }
    },
    normalizeTlv
  )

export const loadFrr = (): Promise<Map<string, YesNo>> =>
  loadInseeCsvMap(
    FRR_PATH,
    'FRR',
    (header) => ({
      codeIndex: columnIndex(header, 'codgeo'),
      valueIndex: columnIndex(header, 'codefrr')
    }),
    (raw, code) => {
      const classification = raw.trim()
      if (!classification) throw new Error(`FRR: empty codefrr for ${code}`)
      return classification === '-9999' ? 'non' : 'oui'
    }
  )

export const loadPairs = async (): Promise<Array<{ codePostal: string; codeInsee: string }>> => {
  const table = records(await readText(HEXASMAL_PATH, 'windows-1252'), ';')
  const inseeIndex = columnIndex(table.header, 'Code_commune_INSEE')
  const postalIndex = columnIndex(table.header, 'Code_postal')
  const pairs = new Map<string, { codePostal: string; codeInsee: string }>()
  for (const row of table.rows) {
    const codePostal = cell(row, postalIndex).trim()
    const codeInsee = canonicalInsee(cell(row, inseeIndex), 'HEXASMAL')
    if (codePostal.startsWith('980') || codeInsee === '99138') continue
    if (!POSTAL_CODE.test(codePostal)) {
      throw new Error(`HEXASMAL: invalid code_postal "${codePostal}"`)
    }
    pairs.set(`${codePostal}\0${codeInsee}`, { codePostal, codeInsee })
  }
  if (pairs.size < MIN_COMMUNES) throw new Error(`HEXASMAL has only ${pairs.size} postal pairs`)
  return [...pairs.values()]
}
