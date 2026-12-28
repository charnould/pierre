// Script mainteneur : télécharge les 6 sources officielles ouvertes (INSEE COG, DGCL EPCI,
// zonages ABC / 1-2-3 / TLV / FRR) en mémoire, valide le jeu complet, puis remplace
// atomiquement `communes.csv` et `former-cog.csv`. Non importé par `cli.ts`.
// Usage : bun run --cwd etl communes

import { rename, unlink } from 'node:fs/promises'
import { dirname, join } from 'node:path'

import * as XLSX from 'xlsx'

import { CONTRACT_BY_TABLE } from '../shared/core-data'
import { parseCsvStream, toCsv } from '../shared/csv'
import { type CommuneRecord } from './communes'
import { readZip, type ZipArchive } from './zip'

const COMMUNES_PATH = join(import.meta.dir, 'communes.csv')
const FORMER_COG_PATH = join(import.meta.dir, 'former-cog.csv')

const COMMUNES_COLUMNS = CONTRACT_BY_TABLE.get('communes')!.columns.map((column) => column.name)
const FORMER_COG_COLUMNS = ['ancien_code', 'code_commune_insee'] as const

const REQUEST_TIMEOUT_MS = 30_000
const MIN_COMMUNES = 30_000

const COG_CATALOG_URL = 'https://www.insee.fr/fr/information/2560452'
const ZONE123_URL =
  'https://gitlab.com/pidila/sp-simulateurs-data/-/raw/master/donnees-de-reference/Zone123.json'
const ABC_DATASET_URL =
  'https://www.data.gouv.fr/api/1/datasets/liste-des-communes-selon-le-zonage-abc/'
const TLV_DATASET_URL =
  'https://www.data.gouv.fr/api/1/datasets/liste-des-communes-selon-le-zonage-tlv-1/'

const INSEE_CODE = /^(?:\d{5}|2[AB]\d{3})$/
const DEPARTMENT_CODE = /^(?:\d{2,3}|2[AB])$/
const METRO_OR_DOM = /^(?:\d{2}|2[AB]|97[1-4]|976)$/
const ISOLATED_COMMUNES = new Set(['22016', '29083', '29155', '85113'])
const EXPECTED_ACCENTS = ["Île-d'Aix", 'Île-de-France', "Provence-Alpes-Côte d'Azur"] as const

const ABC_ZONES = ['A bis', 'A', 'B1', 'B2', 'C'] as const
type AbcZone = (typeof ABC_ZONES)[number]
const ABC_ZONE_SET: ReadonlySet<string> = new Set(ABC_ZONES)

const NUMERIC_ZONES = ['1', '1 bis', '2', '3'] as const
type NumericZone = (typeof NUMERIC_ZONES)[number]
const NUMERIC_ZONE_SET: ReadonlySet<string> = new Set(NUMERIC_ZONES)

const TYPE_RANK: Record<string, number> = { COM: 2, ARM: 2, COMD: 1, COMA: 1 }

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
  departments: Map<string, string>
  regions: Map<string, string>
  movements: Map<string, Movement[]>
}

export type FormerCogRow = {
  ancien_code: string
  code_commune_insee: string
}

type DatasetResource = {
  format: string
  title: string
  url: string
  lastModified: string
}

// ── Utilitaires communs ──────────────────────────────────────────────────────

function compareAsc(left: string, right: string): number {
  return left < right ? -1 : left > right ? 1 : 0
}

function nfc(value: string): string {
  return value.normalize('NFC').trim()
}

function unique(codes: string[]): string[] {
  const seen = new Set<string>()
  const result: string[] = []
  for (const code of codes) {
    if (!code || seen.has(code)) continue
    seen.add(code)
    result.push(code)
  }
  return result
}

function put<T>(map: Map<string, T>, code: string, value: T, source: string): void {
  const previous = map.get(code)
  if (previous === undefined) {
    map.set(code, value)
    return
  }
  if (previous !== value) throw new Error(`${source}: conflicting values for ${code}`)
}

function cell(row: string[], index: number): string {
  return row[index] ?? ''
}

function columnIndex(header: string[], name: string): number {
  const index = header.indexOf(name)
  if (index < 0) throw new Error(`missing column ${name} in [${header.join(' | ')}]`)
  return index
}

function matchingColumns(header: string[], pattern: RegExp): number[] {
  return header.flatMap((name, index) => (pattern.test(name) ? [index] : []))
}

async function parseCsvTable(
  text: string,
  delimiter: string
): Promise<{ header: string[]; rows: string[][] }> {
  let header: string[] | null = null
  const rows: string[][] = []
  await parseCsvStream(
    text,
    (record) => {
      if (record.blank) return
      if (header === null) {
        header = record.fields.map((value) => value.trim())
        if (header[0]?.startsWith('#')) header[0] = header[0].replace(/^#+/u, '')
        return
      }
      rows.push(record.fields)
    },
    delimiter
  )
  if (!header) throw new Error('CSV is empty')
  return { header, rows }
}

// ── Normaliseurs ─────────────────────────────────────────────────────────────

export function canonicalInsee(value: string, source: string): string {
  const code = value.trim()
  if (/^\d{1,5}$/.test(code)) return code.padStart(5, '0')
  if (/^2[AB]\d{3}$/.test(code)) return code
  throw new Error(`${source}: invalid INSEE code "${value}"`)
}

export function normalizeAbc(value: string, code: string): AbcZone {
  const zone = nfc(value).replaceAll(/\s+/gu, ' ')
  if (/^abis$/iu.test(zone)) return 'A bis'
  if (ABC_ZONE_SET.has(zone)) return zone as AbcZone
  throw new Error(`zonage ABC: unexpected value "${value}" for ${code}`)
}

export function normalizeZone123(value: string, code: string): NumericZone {
  const zone = nfc(value).replaceAll(/\s+/gu, ' ')
  if (zone === '1bis') return '1 bis'
  if (NUMERIC_ZONE_SET.has(zone)) return zone as NumericZone
  throw new Error(`zonage 123: unexpected value "${value}" for ${code}`)
}

export function normalizeTlv(value: string, code: string): boolean {
  const zone = value.trim()
  if (zone.startsWith('1.') || zone.startsWith('2.')) return true
  if (zone.startsWith('3.')) return false
  throw new Error(`zonage TLV: unexpected value "${value}" for ${code}`)
}

// ── Découverte et téléchargement en mémoire ──────────────────────────────────

function fetchRaw(url: string, init?: RequestInit): Promise<Response> {
  return fetch(url, {
    redirect: 'follow',
    signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    ...init
  })
}

async function fetchChecked(url: string): Promise<Response> {
  const response = await fetchRaw(url)
  if (!response.ok) throw new Error(`${response.status} ${url}`)
  return response
}

async function fetchBytes(url: string): Promise<Uint8Array> {
  return new Uint8Array(await (await fetchChecked(url)).arrayBuffer())
}

async function fetchText(url: string): Promise<string> {
  return (await fetchChecked(url)).text()
}

function epciUrl(year: number): string {
  return `https://www.collectivites-locales.gouv.fr/files/files/Etudes-et-statistiques/DESL/${year}/EPCI/epcicom${year}.xlsx`
}

function frrUrl(year: number): string {
  return `https://www.observatoire-des-territoires.gouv.fr/outils/cartographie-interactive/api/v1/functions/GC_API_download.php?lang=fr&type=stat&dataset=frr&indic=codefrr&nivgeo=com${year}&format=csv`
}

function probeYears(): number[] {
  const currentYear = new Date().getFullYear()
  return [currentYear + 1, currentYear, currentYear - 1, currentYear - 2]
}

function readResource(value: unknown): DatasetResource | undefined {
  if (!value || typeof value !== 'object') return undefined
  const format = 'format' in value && typeof value.format === 'string' ? value.format : ''
  const title = 'title' in value && typeof value.title === 'string' ? value.title : ''
  const url = 'url' in value && typeof value.url === 'string' ? value.url : ''
  const lastModified =
    'last_modified' in value && typeof value.last_modified === 'string' ? value.last_modified : ''
  return url ? { format, title, url, lastModified } : undefined
}

async function discoverCog(): Promise<{ year: string; url: string }> {
  const cogPage = await fetchText(COG_CATALOG_URL)
  const vintages: Array<{ year: string; href: string }> = []
  for (const match of cogPage.matchAll(
    /Millésime (20\d{2})[\s\S]{0,500}?href="(\/fr\/information\/\d+)/gu
  )) {
    const year = match[1]
    const href = match[2]
    if (year && href) vintages.push({ year, href })
  }
  const latest = vintages.reduce<{ year: string; href: string } | undefined>(
    (best, candidate) => (!best || candidate.year > best.year ? candidate : best),
    undefined
  )
  if (!latest) throw new Error(`no COG millésime on ${COG_CATALOG_URL}`)
  const detailUrl = new URL(latest.href, 'https://www.insee.fr').href
  const detailHtml = await fetchText(detailUrl)
  const zipHrefs = [...detailHtml.matchAll(/href="([^"]*cog_ensemble_\d{4}_csv\.zip)"/gu)]
    .map((match) => match[1])
    .filter((href): href is string => Boolean(href))
  const zipHref = zipHrefs[0]
  if (zipHrefs.length !== 1 || !zipHref) {
    throw new Error(`expected one cog_ensemble CSV zip on ${detailUrl}, found ${zipHrefs.length}`)
  }
  return { year: latest.year, url: new URL(zipHref, detailUrl).href }
}

async function discoverEpci(): Promise<{ year: number; url: string }> {
  const probes = await Promise.all(
    probeYears().map(async (year) => {
      const url = epciUrl(year)
      try {
        const response = await fetchRaw(url, { method: 'HEAD' })
        return response.ok ? { year, url } : undefined
      } catch {
        return undefined
      }
    })
  )
  const found = probes.find((probe) => probe !== undefined)
  if (!found) throw new Error('no DGCL epcicom workbook responded 200')
  return found
}

async function discoverDataGouvCsv(
  datasetUrl: string,
  accept: (resource: DatasetResource) => boolean,
  label: string
): Promise<DatasetResource> {
  const payload: unknown = await (await fetchChecked(datasetUrl)).json()
  if (
    !payload ||
    typeof payload !== 'object' ||
    !('resources' in payload) ||
    !Array.isArray(payload.resources)
  ) {
    throw new Error(`invalid ${label} dataset payload from ${datasetUrl}`)
  }
  const matches = payload.resources
    .map(readResource)
    .filter((resource): resource is DatasetResource => resource !== undefined)
    .filter((resource) => resource.format === 'csv' && accept(resource))
    .toSorted((left, right) => {
      const byDate = compareAsc(right.lastModified, left.lastModified)
      return byDate === 0 ? compareAsc(left.url, right.url) : byDate
    })
  const selected = matches[0]
  if (!selected) throw new Error(`${label}: no CSV resource matched`)
  return selected
}

function isValidFrrCsv(text: string): boolean {
  const source = text.charCodeAt(0) === 0xfeff ? text.slice(1) : text
  const lines = source.split(/\r?\n/u).filter((line) => line.length > 0)
  return lines.length > MIN_COMMUNES && lines[0] === 'codgeo;libgeo;codefrr'
}

async function discoverFrr(): Promise<{ year: number; body: string }> {
  for (const year of probeYears()) {
    try {
      const response = await fetchRaw(frrUrl(year))
      if (!response.ok) continue
      const body = await response.text()
      if (isValidFrrCsv(body)) return { year, body }
    } catch {
      continue
    }
  }
  throw new Error('no FRR communal CSV with header codgeo;libgeo;codefrr and > 30000 lines')
}

// ── Parseurs ─────────────────────────────────────────────────────────────────

function oneZipEntry(zip: ZipArchive, pattern: RegExp, label: string): string {
  const matches = zip.entries
    .filter((entry) => !entry.dir && pattern.test(entry.name.split('/').at(-1) ?? entry.name))
    .map((entry) => entry.name)
  const match = matches[0]
  if (matches.length !== 1 || !match) {
    throw new Error(`${label}: expected one ${pattern}, found ${matches.join(', ') || 'none'}`)
  }
  return match
}

function readZipUtf8(zip: ZipArchive, entry: string): string {
  const file = zip.get(entry)
  if (!file) throw new Error(`missing zip entry ${entry}`)
  return file.text()
}

async function parseCogMap(
  csv: string,
  codeColumn: string,
  labelColumn: string,
  label: string
): Promise<Map<string, string>> {
  const map = new Map<string, string>()
  const table = await parseCsvTable(csv, ',')
  const codeIndex = columnIndex(table.header, codeColumn)
  const labelIndex = columnIndex(table.header, labelColumn)
  for (const row of table.rows) {
    put(map, cell(row, codeIndex).trim(), nfc(cell(row, labelIndex)), label)
  }
  return map
}

async function parseInseeCsvMap<T>(
  text: string,
  label: string,
  selectColumns: (header: string[]) => {
    codeIndex: number
    valueIndex: number
  },
  parseValue: (raw: string, code: string) => T
): Promise<Map<string, T>> {
  const table = await parseCsvTable(text, ';')
  const { codeIndex, valueIndex } = selectColumns(table.header)
  const map = new Map<string, T>()
  for (const row of table.rows) {
    const code = canonicalInsee(cell(row, codeIndex), label)
    put(map, code, parseValue(cell(row, valueIndex), code), label)
  }
  if (map.size < MIN_COMMUNES) throw new Error(`${label} has only ${map.size} communes`)
  return map
}

async function parseCog(bytes: Uint8Array): Promise<CogData> {
  const zip = readZip(bytes)
  const communeEntry = oneZipEntry(zip, /^v_commune_\d{4}\.csv$/u, 'COG')
  const departmentEntry = oneZipEntry(zip, /^v_departement_\d{4}\.csv$/u, 'COG')
  const regionEntry = oneZipEntry(zip, /^v_region_\d{4}\.csv$/u, 'COG')
  const comerCommuneEntry = oneZipEntry(zip, /^v_commune_comer_\d{4}\.csv$/u, 'COG')
  const movementEntry = oneZipEntry(zip, /^v_mvt_commune_\d{4}\.csv$/u, 'COG')
  console.log(
    `cog files ${[communeEntry, departmentEntry, regionEntry, comerCommuneEntry, movementEntry].join(', ')}`
  )

  const [communeTable, comerCommuneTable, departments, regions, movementTable] = await Promise.all([
    parseCsvTable(readZipUtf8(zip, communeEntry), ','),
    parseCsvTable(readZipUtf8(zip, comerCommuneEntry), ','),
    parseCogMap(readZipUtf8(zip, departmentEntry), 'DEP', 'LIBELLE', 'COG department'),
    parseCogMap(readZipUtf8(zip, regionEntry), 'REG', 'LIBELLE', 'COG region'),
    parseCsvTable(readZipUtf8(zip, movementEntry), ',')
  ])

  const communes = new Map<string, Commune>()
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

  const movements = new Map<string, Movement[]>()
  const beforeIndex = columnIndex(movementTable.header, 'COM_AV')
  const afterIndex = columnIndex(movementTable.header, 'COM_AP')
  const afterTypeIndex = columnIndex(movementTable.header, 'TYPECOM_AP')
  const dateIndex = columnIndex(movementTable.header, 'DATE_EFF')
  for (const row of movementTable.rows) {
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
  return { communes, comerCommunes, departments, regions, movements }
}

function parseEpci(bytes: Uint8Array): Map<string, string> {
  const workbook = XLSX.read(bytes, { type: 'array' })
  const sheetName = workbook.SheetNames[0]
  const sheet = sheetName ? workbook.Sheets[sheetName] : undefined
  if (!sheet) throw new Error('EPCI workbook has no worksheet')

  const rows = XLSX.utils.sheet_to_json<string[]>(sheet, {
    header: 1,
    raw: false,
    defval: ''
  })
  const header = (rows[0] ?? []).map((value) => value.trim())
  const inseeIndex = columnIndex(header, 'insee')
  const nameIndex = columnIndex(header, 'raison_sociale')

  const epci = new Map<string, string>()
  for (const [offset, row] of rows.slice(1).entries()) {
    const rawCode = (row[inseeIndex] ?? '').trim()
    if (!rawCode) continue
    const name = nfc(row[nameIndex] ?? '')
    if (!name) throw new Error(`EPCI row ${offset + 2} has no raison_sociale`)
    put(epci, canonicalInsee(rawCode, 'EPCI'), name, 'EPCI')
  }
  if (epci.size < MIN_COMMUNES) throw new Error(`EPCI has only ${epci.size} communes`)
  return epci
}

function parseAbc(text: string): Promise<Map<string, AbcZone>> {
  return parseInseeCsvMap(
    text,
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
}

function parseZone123(text: string): Map<string, NumericZone> {
  const payload: unknown = JSON.parse(text)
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
    const record = item as Record<string, unknown>
    const codeInsee = record['codeInsee']
    const zone = record['zone']
    if (typeof codeInsee !== 'string' || !codeInsee || typeof zone !== 'string') {
      throw new Error('Zone123.json item is missing codeInsee or zone')
    }
    const code = canonicalInsee(codeInsee, 'zonage 123')
    put(zones, code, normalizeZone123(zone, code), 'zonage 123')
  }
  if (zones.size < MIN_COMMUNES) throw new Error(`zonage 123 has only ${zones.size} communes`)
  return zones
}

function parseTlv(text: string): Promise<Map<string, boolean>> {
  return parseInseeCsvMap(
    text,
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
}

function parseFrr(text: string): Promise<Map<string, boolean>> {
  return parseInseeCsvMap(
    text,
    'FRR',
    (header) => ({
      codeIndex: columnIndex(header, 'codgeo'),
      valueIndex: columnIndex(header, 'codefrr')
    }),
    (raw, code) => {
      const classification = raw.trim()
      if (!classification) throw new Error(`FRR: empty codefrr for ${code}`)
      return classification !== '-9999'
    }
  )
}

// ── Résolution COG et assemblage ─────────────────────────────────────────────

// On the latest day, the absorbing commune is the COM/ARM target with another code.
// A same-day commune déléguée is not a successor. A rétablissement can point at several communes.
export function absorbingCommunes(moves: Movement[], code: string): string[] {
  let latest = ''
  for (const move of moves) if (move.date > latest) latest = move.date
  return unique(
    moves
      .filter(
        (move) =>
          move.date === latest && move.next !== code && (move.type === 'COM' || move.type === 'ARM')
      )
      .map((move) => move.next)
  )
}

function buildFormers(movements: Map<string, Movement[]>): Map<string, string[]> {
  const formers = new Map<string, string[]>()
  for (const [code, moves] of movements) {
    for (const target of absorbingCommunes(moves, code)) {
      const list = formers.get(target)
      if (list) list.push(code)
      else formers.set(target, [code])
    }
  }
  for (const list of formers.values()) list.sort(compareAsc)
  return formers
}

export function activeFromMovements(
  movements: Map<string, Movement[]>,
  communes: Map<string, Commune>,
  code: string
): string | undefined {
  const seen = new Set<string>()
  let current = code
  while (!communes.has(current)) {
    if (seen.has(current)) throw new Error(`movement cycle involving ${code}`)
    seen.add(current)
    const moves = movements.get(current)
    if (!moves) return undefined
    const targets = absorbingCommunes(moves, current)
    const alive = targets.filter((target) => communes.has(target))
    const singleTarget = targets[0]
    const singleAlive = alive[0]
    if (targets.length === 1 && singleTarget) current = singleTarget
    else if (alive.length === 1 && singleAlive) current = singleAlive
    else if (targets.length === 0) return undefined
    else throw new Error(`ambiguous movement for ${code}: ${targets.join(', ')}`)
  }
  return current
}

function firstHit<T>(map: Map<string, T>, codes: string[]): T | undefined {
  for (const code of codes) {
    if (map.has(code)) return map.get(code)
  }
  return undefined
}

// A merged commune missing from an older source inherits true when any former commune is true.
export function boolHit(
  map: Map<string, boolean>,
  primary: string[],
  formers: string[]
): boolean | undefined {
  const direct = firstHit(map, primary)
  if (direct !== undefined) return direct
  let seen = false
  let matched = false
  for (const code of formers) {
    const value = map.get(code)
    if (value === undefined) continue
    seen = true
    if (value) matched = true
  }
  return seen ? matched : undefined
}

export function buildCoreCommuneRows(
  cog: CogData,
  epci: Map<string, string>,
  abc: Map<string, string>,
  zone123: Map<string, string>,
  tendue: Map<string, boolean>,
  frr: Map<string, boolean>
): CommuneRecord[] {
  const formersByActive = buildFormers(cog.movements)
  const rows: CommuneRecord[] = []

  for (const [code, commune] of cog.communes) {
    if (commune.typecom !== 'COM' && commune.typecom !== 'ARM') continue
    const department = cog.departments.get(commune.dep)
    const region = cog.regions.get(commune.reg)
    if (!commune.libelle || !department || !region) {
      throw new Error(`COG commune ${code} has no label, department or region`)
    }
    const primary = unique([code, commune.comparent])
    const formers = (formersByActive.get(code) ?? []).filter((former) => !primary.includes(former))
    const candidates = [...primary, ...formers]

    rows.push({
      code_commune_insee: code,
      nom_commune: commune.libelle,
      nom_epci: firstHit(epci, candidates) ?? '',
      code_departement: commune.dep,
      nom_departement: department,
      nom_region: region,
      zonage_abc: firstHit(abc, candidates) ?? 'C',
      zonage_123: firstHit(zone123, candidates) ?? '',
      est_zone_tendue: (boolHit(tendue, primary, formers) ?? false) ? 'true' : 'false',
      est_frr_zrr: (boolHit(frr, primary, formers) ?? false) ? 'true' : 'false'
    })
  }

  for (const [code, comer] of cog.comerCommunes) {
    if (!comer.libelle || !comer.comer || !comer.comerLibelle) {
      throw new Error(`COG COM ${code} is incomplete`)
    }
    rows.push({
      code_commune_insee: code,
      nom_commune: comer.libelle,
      nom_epci: '',
      code_departement: comer.comer,
      nom_departement: comer.comerLibelle,
      nom_region: comer.comerLibelle,
      zonage_abc: '',
      zonage_123: '',
      est_zone_tendue: '',
      est_frr_zrr: ''
    })
  }

  rows.sort((left, right) => compareAsc(left.code_commune_insee, right.code_commune_insee))
  return rows
}

export function buildFormerCogRows(cog: CogData): FormerCogRow[] {
  const active = new Map<string, Commune>()
  for (const [code, commune] of cog.communes) {
    if (commune.typecom === 'COM' || commune.typecom === 'ARM') active.set(code, commune)
  }

  const mapping = new Map<string, string>()

  for (const [code, commune] of cog.communes) {
    if (active.has(code)) continue
    if (commune.comparent && active.has(commune.comparent) && commune.comparent !== code) {
      mapping.set(code, commune.comparent)
    }
  }

  for (const code of cog.movements.keys()) {
    if (active.has(code) || mapping.has(code)) continue
    try {
      const target = activeFromMovements(cog.movements, active, code)
      if (target && target !== code && active.has(target)) {
        mapping.set(code, target)
      }
    } catch {
      // Un rétablissement (scission en plusieurs communes actives) est ambigu et ne peut pas être migré automatiquement.
    }
  }

  return [...mapping.entries()]
    .map(([formerCode, inseeCode]) => ({
      ancien_code: formerCode,
      code_commune_insee: inseeCode
    }))
    .toSorted((left, right) => compareAsc(left.ancien_code, right.ancien_code))
}

export function encodeCommunesCsv(rows: readonly CommuneRecord[]): string {
  return toCsv(COMMUNES_COLUMNS, rows)
}

export function encodeFormerCogCsv(rows: readonly FormerCogRow[]): string {
  return toCsv(FORMER_COG_COLUMNS, rows)
}

// ── Validation ───────────────────────────────────────────────────────────────

function isOptionalBoolText(value: string): boolean {
  return value === '' || value === 'true' || value === 'false'
}

function formatCommune(row: CommuneRecord): string {
  return COMMUNES_COLUMNS.map((column) => row[column as keyof CommuneRecord]).join(',')
}

export function validateCommuneFields(rows: readonly CommuneRecord[]): Set<string> {
  const seen = new Set<string>()

  for (const [offset, row] of rows.entries()) {
    const line = offset + 2
    for (const column of COMMUNES_COLUMNS) {
      const value = row[column as keyof CommuneRecord]
      if (value !== value.normalize('NFC')) {
        throw new Error(`communes line ${line}: ${column} is not Unicode NFC`)
      }
      if (value.includes('\r')) throw new Error(`communes line ${line}: ${column} contains CR`)
    }
    if (!INSEE_CODE.test(row.code_commune_insee)) {
      throw new Error(`communes line ${line}: invalid code_commune_insee`)
    }
    if (!DEPARTMENT_CODE.test(row.code_departement)) {
      throw new Error(`communes line ${line}: invalid code_departement`)
    }
    if (!row.nom_commune || !row.nom_departement || !row.nom_region) {
      throw new Error(`communes line ${line}: missing required locality name`)
    }
    if (row.zonage_abc !== '' && !ABC_ZONE_SET.has(row.zonage_abc)) {
      throw new Error(`communes line ${line}: invalid zonage_abc`)
    }
    if (row.zonage_123 !== '' && !NUMERIC_ZONE_SET.has(row.zonage_123)) {
      throw new Error(`communes line ${line}: invalid zonage_123`)
    }
    if (!isOptionalBoolText(row.est_zone_tendue)) {
      throw new Error(`communes line ${line}: invalid est_zone_tendue`)
    }
    if (!isOptionalBoolText(row.est_frr_zrr)) {
      throw new Error(`communes line ${line}: invalid est_frr_zrr`)
    }
    if (seen.has(row.code_commune_insee)) {
      throw new Error(`communes line ${line}: duplicate ${row.code_commune_insee}`)
    }
    seen.add(row.code_commune_insee)

    const previous = offset > 0 ? rows[offset - 1] : undefined
    if (previous && compareAsc(previous.code_commune_insee, row.code_commune_insee) > 0) {
      throw new Error(`communes line ${line}: row is out of order`)
    }
  }

  return seen
}

export function validateFormerCogFields(
  rows: readonly FormerCogRow[],
  activeCodes: ReadonlySet<string>
): void {
  const seen = new Set<string>()
  for (const [offset, row] of rows.entries()) {
    const line = offset + 2
    if (!INSEE_CODE.test(row.ancien_code) || !INSEE_CODE.test(row.code_commune_insee)) {
      throw new Error(`former-cog line ${line}: invalid INSEE code`)
    }
    if (row.ancien_code === row.code_commune_insee) {
      throw new Error(`former-cog line ${line}: self-mapping ${row.ancien_code}`)
    }
    if (activeCodes.has(row.ancien_code)) {
      throw new Error(`former-cog line ${line}: active commune ${row.ancien_code} in former-cog`)
    }
    if (!activeCodes.has(row.code_commune_insee)) {
      throw new Error(`former-cog line ${line}: unknown target ${row.code_commune_insee}`)
    }
    if (seen.has(row.ancien_code)) {
      throw new Error(`former-cog line ${line}: duplicate ${row.ancien_code}`)
    }
    seen.add(row.ancien_code)

    const previous = offset > 0 ? rows[offset - 1] : undefined
    if (previous && compareAsc(previous.ancien_code, row.ancien_code) > 0) {
      throw new Error(`former-cog line ${line}: row is out of order`)
    }
  }
}

function assertRowMatches(
  row: CommuneRecord | undefined,
  label: string,
  expected: Partial<CommuneRecord>
): CommuneRecord {
  if (!row) throw new Error(`missing ${label}`)
  for (const [key, value] of Object.entries(expected)) {
    if (row[key as keyof CommuneRecord] !== value) {
      throw new Error(`${label} mismatch (${key}): ${formatCommune(row)}`)
    }
  }
  return row
}

export function validateDatasets(
  communes: readonly CommuneRecord[],
  formerCog: readonly FormerCogRow[]
): void {
  const activeCodes = validateCommuneFields(communes)
  if (communes.length <= 34_000) throw new Error(`only ${communes.length} communes`)
  validateFormerCogFields(formerCog, activeCodes)
  if (formerCog.length <= 1000) throw new Error(`only ${formerCog.length} former COG codes`)

  const byCode = new Map<string, CommuneRecord>()
  const foundAccents = new Set<string>()
  const emptyEpci = new Set<string>()
  let tendueCount = 0
  let frrCount = 0
  let creuse = false
  let lozere = false

  for (const row of communes) {
    byCode.set(row.code_commune_insee, row)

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
          `COM ${row.code_commune_insee} should have empty EPCI and zonages: ${formatCommune(row)}`
        )
      }
      continue
    }

    if (!row.zonage_abc) {
      throw new Error(`metro/DOM ${row.code_commune_insee} has empty zonage_abc`)
    }
    if (!row.est_zone_tendue) {
      throw new Error(`metro/DOM ${row.code_commune_insee} has empty est_zone_tendue`)
    }
    if (!row.est_frr_zrr) {
      throw new Error(`metro/DOM ${row.code_commune_insee} has empty est_frr_zrr`)
    }
    if (ISOLATED_COMMUNES.has(row.code_commune_insee) && row.nom_epci) {
      throw new Error(`isolated commune ${row.code_commune_insee} has an EPCI`)
    }
    if (!row.nom_epci) emptyEpci.add(row.code_commune_insee)
    if (row.est_zone_tendue === 'true') tendueCount++
    if (row.est_frr_zrr === 'true') {
      frrCount++
      if (row.code_departement === '23') creuse = true
      if (row.code_departement === '48') lozere = true
    }
  }

  const avignon = assertRowMatches(byCode.get('84007'), '84007', {
    nom_commune: 'Avignon',
    code_departement: '84',
    nom_departement: 'Vaucluse',
    nom_region: "Provence-Alpes-Côte d'Azur"
  })
  if (!avignon.zonage_abc || !avignon.zonage_123) {
    throw new Error(`84007 zonage mismatch: ${formatCommune(avignon)}`)
  }

  assertRowMatches(byCode.get('75056'), '75056', {
    nom_commune: 'Paris',
    nom_epci: 'Métropole du Grand Paris',
    zonage_abc: 'A bis',
    zonage_123: '1 bis',
    est_zone_tendue: 'true',
    est_frr_zrr: 'false'
  })
  assertRowMatches(byCode.get('75101'), '75101', {
    nom_commune: 'Paris 1er Arrondissement',
    nom_epci: 'Métropole du Grand Paris',
    zonage_abc: 'A bis',
    zonage_123: '1 bis',
    est_zone_tendue: 'true',
    est_frr_zrr: 'false'
  })
  assertRowMatches(byCode.get('69123'), '69123', { nom_commune: 'Lyon' })
  assertRowMatches(byCode.get('13055'), '13055', { nom_commune: 'Marseille' })
  assertRowMatches(byCode.get('01001'), '01001', { est_zone_tendue: 'false' })
  assertRowMatches(byCode.get('97701'), '97701', {
    est_zone_tendue: '',
    est_frr_zrr: ''
  })

  for (const expected of EXPECTED_ACCENTS) {
    if (!foundAccents.has(expected)) throw new Error(`missing accented label ${expected}`)
  }
  for (const code of ISOLATED_COMMUNES) {
    if (!emptyEpci.has(code)) throw new Error(`isolated commune ${code} is missing or has an EPCI`)
  }
  for (const code of emptyEpci) {
    if (!ISOLATED_COMMUNES.has(code)) throw new Error(`unexpected empty nom_epci for ${code}`)
  }
  if (tendueCount <= 3000) throw new Error(`est_zone_tendue true covers ${tendueCount} communes`)
  if (frrCount <= 15_000 || !creuse || !lozere) {
    throw new Error(
      `est_frr_zrr true covers ${frrCount} communes (Creuse ${creuse}, Lozère ${lozere})`
    )
  }
}

// ── Point d’entrée ───────────────────────────────────────────────────────────

async function writeAtomic(path: string, data: string): Promise<void> {
  const temp = join(dirname(path), `.tmp-${Bun.randomUUIDv7()}`)
  try {
    await Bun.write(temp, data)
    await rename(temp, path)
  } catch (error) {
    await unlink(temp).catch(() => {})
    throw error
  }
}

async function main(): Promise<void> {
  const unexpected = Bun.argv.slice(2)
  if (unexpected.length > 0) throw new Error(`unknown argument ${unexpected.join(' ')}`)

  const [cogSource, epciSource, abcSource, tlvSource, frrSource] = await Promise.all([
    discoverCog(),
    discoverEpci(),
    discoverDataGouvCsv(
      ABC_DATASET_URL,
      (resource) => /ensemble.*communes/iu.test(resource.title),
      'zonage ABC'
    ),
    discoverDataGouvCsv(TLV_DATASET_URL, () => true, 'zonage TLV'),
    discoverFrr()
  ])

  console.log(`cog       ${cogSource.year}  ${cogSource.url}`)
  console.log(`epci      ${epciSource.year}  ${epciSource.url}`)
  console.log(`abc       ${abcSource.lastModified}  ${abcSource.title}  ${abcSource.url}`)
  console.log(`zone123   ${ZONE123_URL}`)
  console.log(`tlv       ${tlvSource.lastModified}  ${tlvSource.title}  ${tlvSource.url}`)
  console.log(`frr       ${frrSource.year}  ${frrUrl(frrSource.year)}`)

  const [cogBytes, epciBytes, abcText, zone123Text, tlvText] = await Promise.all([
    fetchBytes(cogSource.url),
    fetchBytes(epciSource.url),
    fetchText(abcSource.url),
    fetchText(ZONE123_URL),
    fetchText(tlvSource.url)
  ])

  const [cog, abc, tendue, frr] = await Promise.all([
    parseCog(cogBytes),
    parseAbc(abcText),
    parseTlv(tlvText),
    parseFrr(frrSource.body)
  ])
  const epci = parseEpci(epciBytes)
  const zone123 = parseZone123(zone123Text)

  const communes = buildCoreCommuneRows(cog, epci, abc, zone123, tendue, frr)
  const formerCog = buildFormerCogRows(cog)
  validateDatasets(communes, formerCog)

  await Promise.all([
    writeAtomic(COMMUNES_PATH, encodeCommunesCsv(communes)),
    writeAtomic(FORMER_COG_PATH, encodeFormerCogCsv(formerCog))
  ])
  console.log(`installed ${communes.length} communes → ${COMMUNES_PATH}`)
  console.log(`installed ${formerCog.length} former COG codes → ${FORMER_COG_PATH}`)
}

if (import.meta.main) {
  try {
    await main()
  } catch (error) {
    console.error(error instanceof Error ? error.message : error)
    process.exitCode = 1
  }
}
