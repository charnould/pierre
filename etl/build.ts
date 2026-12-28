// Moteur ETL « T » (+ gatekeeper atomique) pour `otto build`.
// Tolère les exports ERP bruts (Windows-1252, BOM, `;`, CRLF, DD/MM/YYYY, décimaux FR, anciens COG,
// faux contacts), normalise en 1 passe vers `string[][]` et auto-audite directement en mémoire sans
// sérialisation/re-parse CSV avant toute écriture.

import { readdir, stat } from 'node:fs/promises'
import { join } from 'node:path'

import {
  CONTRACT_BY_TABLE,
  CORE_DATA_CONTRACT,
  CORE_DATA_SPEC_VERSION,
  CORE_META_FILENAME,
  type CoreColumnContract,
  type CoreMeta,
  type DatastoreTable,
  isSentinel,
  normalizeHierarchy,
  toCanonicalToken
} from '../shared/core-data'
import { parseCsvStream } from '../shared/csv'
import { createPalette, statusMark } from '../shared/terminal-ui'
import { auditBundleData, type AuditReport, formatReport } from './audit'
import { type BundleData, type OutputFormat, type TableData, writeBundle } from './bundle'
import {
  buildCommunesTuples,
  inferTimeZoneFromDepartments,
  lookupCommune,
  majorityDepartment,
  resolveFormerCog
} from './communes'
import {
  type FrenchPhoneRegion,
  normalizeEmail,
  normalizePhone,
  phoneRegionForDepartment
} from './contacts'
import {
  formatLocalTimestamp,
  isValidCivilDate,
  isValidIanaTimeZone,
  isValidLocalDateTime,
  normalizeDateString,
  normalizeDateTimeToLocal
} from './dates'
import { inspectZipLayout, readZip } from './zip'

type TransformStats = {
  filesRead: number
  encodingConverted: number
  bomStripped: number
  semicolonConverted: number
  headersNormalized: number
  sentinelsCleared: number
  boolsNormalized: number
  numbersNormalized: number
  datesNormalized: number
  inseeNormalized: number
  cogMigrated: number
  emailsNormalized: number
  emailsPurged: number
  phonesNormalized: number
  phonesPurged: number
  listsCleaned: number
  hierarchiesCleaned: number
  openRefsNormalized: number
  columnsReordered: number
  piiCleared: number
  communesGenerated: number
}

export type BuildOptions = {
  noPii?: boolean
  date?: string
}

export type BuildResult = {
  published: boolean
  source: string
  output: string
  format: OutputFormat | null
  noPii: boolean
  stats: TransformStats
  report: AuditReport
}

type RawSourceFile = {
  table: DatastoreTable
  originalName: string
  bytes: Uint8Array | null
  mtimeMs: number
}

type LoadedSource = {
  tables: Map<DatastoreTable, RawSourceFile>
  metaBytes: Uint8Array | null
}

function emptyStats(): TransformStats {
  return {
    filesRead: 0,
    encodingConverted: 0,
    bomStripped: 0,
    semicolonConverted: 0,
    headersNormalized: 0,
    sentinelsCleared: 0,
    boolsNormalized: 0,
    numbersNormalized: 0,
    datesNormalized: 0,
    inseeNormalized: 0,
    cogMigrated: 0,
    emailsNormalized: 0,
    emailsPurged: 0,
    phonesNormalized: 0,
    phonesPurged: 0,
    listsCleaned: 0,
    hierarchiesCleaned: 0,
    openRefsNormalized: 0,
    columnsReordered: 0,
    piiCleared: 0,
    communesGenerated: 0
  }
}

const TABLE_MATCHERS: ReadonlyMap<string, DatastoreTable> = (() => {
  const map = new Map<string, DatastoreTable>()
  for (const table of CORE_DATA_CONTRACT) {
    map.set(table.filename.toLowerCase(), table.table)
    map.set(`${table.table}.csv`, table.table)
  }
  return map
})()

function matchTableName(filename: string): DatastoreTable | undefined {
  return TABLE_MATCHERS.get(filename.toLowerCase())
}

function isMetaJsonName(filename: string): boolean {
  const lower = filename.toLowerCase()
  return lower === CORE_META_FILENAME || lower === 'meta.json'
}

async function loadFromDirectory(dirPath: string): Promise<LoadedSource> {
  const entries = await readdir(dirPath, { withFileTypes: true })
  const selectedTables = new Map<
    DatastoreTable,
    { name: string; fullPath: string; prefixed: boolean }
  >()
  let selectedMeta: { fullPath: string; prefixed: boolean } | null = null

  for (const entry of entries) {
    if (entry.name === '.DS_Store' || entry.name === '__MACOSX') continue
    if (!entry.isFile()) continue

    if (isMetaJsonName(entry.name)) {
      const prefixed = entry.name.toLowerCase() === CORE_META_FILENAME
      if (selectedMeta && selectedMeta.prefixed && !prefixed) continue
      selectedMeta = { fullPath: join(dirPath, entry.name), prefixed }
      continue
    }

    const table = matchTableName(entry.name)
    if (!table || table === 'communes') continue

    // Préfère `core.<table>.csv` si les deux formes coexistent dans le dossier source.
    const prefixed = entry.name.toLowerCase().startsWith('core.')
    if (selectedTables.has(table) && !prefixed) continue
    selectedTables.set(table, {
      name: entry.name,
      fullPath: join(dirPath, entry.name),
      prefixed
    })
  }

  const [metaBytes, loadedEntries] = await Promise.all([
    selectedMeta
      ? Bun.file(selectedMeta.fullPath)
          .arrayBuffer()
          .then((buf) => new Uint8Array(buf))
      : Promise.resolve(null),
    Promise.all(
      [...selectedTables.entries()].map(async ([table, item]) => {
        const [info, buffer] = await Promise.all([
          stat(item.fullPath),
          Bun.file(item.fullPath).arrayBuffer()
        ])
        return [
          table,
          {
            table,
            originalName: item.name,
            bytes: new Uint8Array(buffer),
            mtimeMs: info.mtimeMs
          } satisfies RawSourceFile
        ] as const
      })
    )
  ])

  return { tables: new Map(loadedEntries), metaBytes }
}

async function loadFromZip(zipPath: string): Promise<LoadedSource> {
  const [zipInfo, buffer] = await Promise.all([stat(zipPath), Bun.file(zipPath).arrayBuffer()])
  let archive
  try {
    archive = readZip(new Uint8Array(buffer))
  } catch {
    throw new Error(`Archive ZIP illisible : ${zipPath}`)
  }

  const layout = inspectZipLayout(archive)
  const tables = new Map<DatastoreTable, RawSourceFile>()
  let metaBytes: Uint8Array | null = null
  let metaPrefixed = false

  for (const { entry, normalized } of layout.entries) {
    if (normalized.includes('/')) continue

    if (isMetaJsonName(normalized)) {
      const isPrefixed = normalized.toLowerCase() === CORE_META_FILENAME
      if (metaBytes && metaPrefixed && !isPrefixed) continue
      metaBytes = entry.bytes()
      metaPrefixed = isPrefixed
      continue
    }

    const table = matchTableName(normalized)
    if (!table || table === 'communes') continue

    const isPrefixed = normalized.toLowerCase().startsWith('core.')
    if (tables.has(table) && !isPrefixed) continue

    const mtimeMs =
      Number.isFinite(entry.mtimeMs) && entry.mtimeMs > 86_400_000 ? entry.mtimeMs : zipInfo.mtimeMs
    tables.set(table, {
      table,
      originalName: normalized,
      bytes: entry.bytes(),
      mtimeMs
    })
  }
  return { tables, metaBytes }
}

async function loadSourceFiles(sourcePath: string): Promise<LoadedSource> {
  const info = await stat(sourcePath)
  if (info.isDirectory()) return loadFromDirectory(sourcePath)
  if (sourcePath.toLowerCase().endsWith('.zip')) return loadFromZip(sourcePath)
  throw new Error(`Source non prise en charge pour build (dossier ou .zip attendu) : ${sourcePath}`)
}

function isPureAscii(bytes: Uint8Array): boolean {
  for (let i = 0; i < bytes.byteLength; i++) {
    if (bytes[i]! >= 0x80) return false
  }
  return true
}

const utf8Decoder = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true })
const win1252Decoder = new TextDecoder('windows-1252')

function decodeRawText(bytes: Uint8Array, stats: TransformStats): string {
  let slice = bytes
  if (slice.length >= 3 && slice[0] === 0xef && slice[1] === 0xbb && slice[2] === 0xbf) {
    slice = slice.subarray(3)
    stats.bomStripped++
  }

  const ascii = isPureAscii(slice)
  let text: string
  if (ascii) {
    text = utf8Decoder.decode(slice)
  } else {
    try {
      text = utf8Decoder.decode(slice)
    } catch {
      text = win1252Decoder.decode(slice)
      stats.encodingConverted++
    }
    if (text.charCodeAt(0) === 0xfeff) {
      text = text.slice(1)
      stats.bomStripped++
    }
  }

  if (text.includes('\r')) {
    text = text.replaceAll('\r\n', '\n').replaceAll('\r', '\n')
  }
  return ascii ? text : text.normalize('NFC')
}

function detectDelimiter(text: string): ',' | ';' {
  let inQuotes = false
  let commas = 0
  let semis = 0
  for (let i = 0; i < text.length; i++) {
    const c = text.charCodeAt(i)
    if (c === 34) {
      inQuotes = !inQuotes
    } else if (!inQuotes) {
      if (c === 10) break
      if (c === 44) commas++
      else if (c === 59) semis++
    }
  }
  return semis > commas ? ';' : ','
}

function normalizeRealString(raw: string, isEuros: boolean, isPercent = false): string | null {
  let s = raw
    .trim()
    .replaceAll(/[\s\u00A0\u202F']/gu, '')
    .replace(/€|eur$/iu, '')
    .replace(/^€/u, '')
  if (isPercent) s = s.replace(/%$/u, '')
  if (!s) return ''

  const hasDot = s.includes('.')
  const hasComma = s.includes(',')
  if (hasComma && hasDot) {
    if (s.lastIndexOf(',') > s.lastIndexOf('.')) {
      s = s.replaceAll('.', '').replace(',', '.')
    } else {
      s = s.replaceAll(',', '')
    }
  } else if (hasComma) {
    s = s.replace(',', '.')
  }

  if (s.startsWith('+')) s = s.slice(1)
  if (s.startsWith('.')) s = `0${s}`
  if (s.startsWith('-.')) s = `-0${s.slice(1)}`
  if (s.endsWith('.')) s = s.slice(0, -1)

  const match = /^(-?)(\d+)(?:\.(\d+))?$/u.exec(s)
  if (!match) return null

  const sign = match[1]!
  const intPart = match[2]!.replace(/^0+(?=\d)/u, '')
  let fracPart = match[3] ?? ''

  if (isEuros && fracPart.length > 2 && /^0+$/u.test(fracPart.slice(2))) {
    fracPart = fracPart.slice(0, 2)
  }

  const isZero = intPart === '0' && (fracPart === '' || /^0+$/u.test(fracPart))
  if (isZero) return '0'

  return fracPart !== '' ? `${sign}${intPart}.${fracPart}` : `${sign}${intPart}`
}

function inferExtraColumnSchema(name: string): CoreColumnContract {
  const base = { name, required: false, description: '' } as const
  if (name.endsWith('_hierarchie')) {
    return {
      ...base,
      type: 'TEXT',
      cleanliness: 'short_label',
      format: 'hierarchy'
    }
  }
  if (name.startsWith('extra_est_')) {
    return { ...base, type: 'BOOL', cleanliness: 'structured' }
  }
  if (name.startsWith('extra_date_heure_')) {
    return { ...base, type: 'DATETIME', cleanliness: 'structured' }
  }
  if (name.endsWith('_le')) {
    return { ...base, type: 'DATE', cleanliness: 'structured' }
  }
  if (name.endsWith('_en_euros')) {
    return {
      ...base,
      type: 'REAL',
      cleanliness: 'structured',
      format: 'euros'
    }
  }
  if (name.endsWith('_en_m2') || name.endsWith('_en_pourcent')) {
    return { ...base, type: 'REAL', cleanliness: 'structured' }
  }
  if (name.startsWith('extra_ids_')) {
    return {
      ...base,
      type: 'TEXT',
      cleanliness: 'structured',
      listKind: 'structured'
    }
  }
  return { ...base, type: 'TEXT', cleanliness: 'short_label' }
}

function isTrimChar(c: number): boolean {
  return c <= 32 || c === 0xa0 || c === 0xfeff || (c >= 0x2000 && c <= 0x202f) || c === 0x3000
}

function fastTrim(raw: string): string {
  const len = raw.length
  if (len === 0) return raw
  if (isTrimChar(raw.charCodeAt(0)) || isTrimChar(raw.charCodeAt(len - 1))) return raw.trim()
  return raw
}

function normalizeCell(
  raw: string,
  col: CoreColumnContract,
  noPii: boolean,
  defaultPhoneRegion: FrenchPhoneRegion,
  timeZone: string,
  stats: TransformStats
): string {
  if (noPii && col.pii) {
    if (fastTrim(raw).length > 0) stats.piiCleared++
    return ''
  }

  // Textes libres : seuls les espaces purs deviennent null.
  if (col.cleanliness === 'free_text') {
    return fastTrim(raw).length === 0 ? '' : raw
  }

  // Listes structurées (\n) : nettoyage, purge des faux contacts et dédoublonnage.
  if (col.listKind === 'structured') {
    if (raw.length === 0 || fastTrim(raw).length === 0) return ''
    const parts = raw.split('\n')
    const seen = new Set<string>()
    const cleaned: string[] = []

    for (let i = 0; i < parts.length; i++) {
      const item = fastTrim(parts[i]!)
      if (!item) continue
      if (isSentinel(item)) {
        stats.sentinelsCleared++
        continue
      }

      if (col.format === 'email') {
        const email = normalizeEmail(item)
        if (!email) {
          stats.emailsPurged++
          continue
        }
        if (email !== item) stats.emailsNormalized++
        if (!seen.has(email)) {
          seen.add(email)
          cleaned.push(email)
        }
        continue
      }

      if (col.format === 'e164') {
        const phone = normalizePhone(item, defaultPhoneRegion)
        if (!phone) {
          stats.phonesPurged++
          continue
        }
        if (phone !== item) stats.phonesNormalized++
        if (!seen.has(phone)) {
          seen.add(phone)
          cleaned.push(phone)
        }
        continue
      }

      const normalizedItem =
        col.cleanliness === 'short_label' ? item.replaceAll(/[ \t\u00A0\u202F]+/gu, ' ') : item
      if (!seen.has(normalizedItem)) {
        seen.add(normalizedItem)
        cleaned.push(normalizedItem)
      }
    }

    const joined = cleaned.length === 1 ? cleaned[0]! : cleaned.join('\n')
    if (joined !== raw) stats.listsCleaned++
    return joined
  }

  // Cellules scalaires structurées ou libellés courts.
  if (raw.length === 0) return ''
  let val = fastTrim(raw)
  if (val.length === 0) return ''

  if (isSentinel(val)) {
    stats.sentinelsCleared++
    return ''
  }

  const colType = col.type
  if (colType === 'BOOL') {
    if (val === 'true' || val === 'false') return val
    const lower = val.toLowerCase()
    if (lower === 'true' || lower === '1' || lower === 'oui' || lower === 'vrai') {
      stats.boolsNormalized++
      return 'true'
    }
    if (lower === 'false' || lower === '0' || lower === 'non' || lower === 'faux') {
      stats.boolsNormalized++
      return 'false'
    }
    return val
  }

  if (colType === 'INTEGER') {
    const compact =
      val.includes(' ') || val.includes('\u00A0') || val.includes('\u202F')
        ? val.replaceAll(/[\s\u00A0\u202F]/gu, '')
        : val
    if (/^[+-]?\d+$/u.test(compact)) {
      const n = Number(compact)
      if (Number.isSafeInteger(n)) {
        const out = String(n === 0 ? 0 : n)
        if (out !== val) stats.numbersNormalized++
        return out
      }
    }
    return val
  }

  if (colType === 'REAL') {
    const normalized = normalizeRealString(
      val,
      col.format === 'euros',
      col.name.endsWith('_en_pourcent')
    )
    if (normalized !== null) {
      if (normalized !== val) stats.numbersNormalized++
      return normalized
    }
    return val
  }

  if (colType === 'DATE') {
    if (!isValidCivilDate(val)) {
      const converted = normalizeDateString(val)
      if (converted) {
        stats.datesNormalized++
        return converted
      }
    }
    return val
  }

  if (colType === 'DATETIME') {
    if (!isValidLocalDateTime(val)) {
      const converted = normalizeDateTimeToLocal(val, timeZone)
      if (converted) {
        stats.datesNormalized++
        return converted
      }
    }
    return val
  }

  if (col.format === 'code_commune_insee') {
    if (/^\d{4}$/u.test(val)) {
      val = `0${val}`
      stats.inseeNormalized++
    } else if (/^2[ab]\d{3}$/u.test(val)) {
      val = val.toUpperCase()
      stats.inseeNormalized++
    }
    if (!lookupCommune(val)) {
      const successor = resolveFormerCog(val)
      if (successor) {
        val = successor
        stats.cogMigrated++
      }
    }
    return val
  }

  if (col.format === 'hierarchy') {
    const cleaned = normalizeHierarchy(val)
    if (cleaned !== val) stats.hierarchiesCleaned++
    return cleaned
  }

  if (col.openReference) {
    const token = toCanonicalToken(val)
    if (token !== val) stats.openRefsNormalized++
    return token
  }

  if (col.enumSet && !col.enumSet.has(val)) {
    const token = toCanonicalToken(val)
    if (col.enumSet.has(token)) return token
  }

  if (col.cleanliness === 'short_label') {
    return val.replaceAll(/\s+/gu, ' ')
  }

  return val
}

/** Normalise une table brute en une seule passe streaming directement vers `string[][]` et libère `raw.bytes`. */
async function normalizeTable(
  raw: RawSourceFile,
  noPii: boolean,
  defaultPhoneRegion: FrenchPhoneRegion,
  timeZone: string,
  stats: TransformStats
): Promise<TableData> {
  stats.filesRead++
  const schema = CONTRACT_BY_TABLE.get(raw.table)!
  const bytes = raw.bytes!
  raw.bytes = null
  const text = decodeRawText(bytes, stats)
  const delimiter = detectDelimiter(text)
  if (delimiter === ';') stats.semicolonConverted++

  let header: string[] | null = null
  let sourceOrder: number[] = []
  let schemasByOutIndex: Array<CoreColumnContract | null> = []
  let colCount = 0
  const rows: string[][] = []

  await parseCsvStream(
    text,
    (record) => {
      if (header === null) {
        if (record.blank) return
        const rawHeader = record.fields.map((field) => {
          const trimmed = field.trim()
          const canonical = toCanonicalToken(trimmed)
          const out = canonical || trimmed.toLowerCase()
          if (out !== field) stats.headersNormalized++
          return out
        })
        colCount = rawHeader.length
        const rankByName = new Map(schema.columns.map((col, idx) => [col.name, idx]))
        const fallbackRank = schema.columns.length
        sourceOrder = Array.from({ length: colCount }, (_, i) => i).toSorted(
          (a, b) =>
            (rankByName.get(rawHeader[a]!) ?? fallbackRank) -
            (rankByName.get(rawHeader[b]!) ?? fallbackRank)
        )
        let reordered = false
        for (let i = 0; i < colCount; i++) {
          if (sourceOrder[i] !== i) {
            reordered = true
            break
          }
        }
        if (reordered) stats.columnsReordered++
        header = sourceOrder.map((srcIdx) => rawHeader[srcIdx]!)
        schemasByOutIndex = header.map(
          (name) =>
            schema.columnByName.get(name) ??
            (name.startsWith('extra_') ? inferExtraColumnSchema(name) : null)
        )
        return
      }
      if (record.blank) return

      const fields = record.fields
      const out: string[] = []
      for (let i = 0; i < colCount; i++) {
        const colSchema = schemasByOutIndex[i]!
        const cell = fields[sourceOrder[i]!] ?? ''
        out.push(
          colSchema
            ? normalizeCell(cell, colSchema, noPii, defaultPhoneRegion, timeZone, stats)
            : cell
        )
      }
      rows.push(out)
    },
    delimiter
  )

  return { columns: header ?? [], rows }
}

function parsePreservedMeta(
  bytes: Uint8Array,
  stats: TransformStats
): { timeZone: string | null; rawStamps: Map<string, string> } {
  stats.filesRead++
  const text = decodeRawText(bytes, stats)
  const rawStamps = new Map<string, string>()

  let parsed: unknown
  try {
    parsed = JSON.parse(text) as unknown
  } catch {
    return { timeZone: null, rawStamps }
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    return { timeZone: null, rawStamps }
  }

  const obj = parsed as Record<string, unknown>
  const rawTz =
    typeof obj['fuseau_horaire_iana'] === 'string' ? obj['fuseau_horaire_iana'].trim() : ''
  const timeZone = isValidIanaTimeZone(rawTz) ? rawTz : null

  const rawExtractions = obj['extractions']
  if (rawExtractions && typeof rawExtractions === 'object' && !Array.isArray(rawExtractions)) {
    for (const [rawFile, rawDate] of Object.entries(rawExtractions as Record<string, unknown>)) {
      if (typeof rawDate !== 'string') continue
      const matched = matchTableName(rawFile.trim())
      if (!matched) continue
      const canonicalFile = CONTRACT_BY_TABLE.get(matched)!.filename
      const trimmedDate = rawDate.trim()
      if (trimmedDate) rawStamps.set(canonicalFile, trimmedDate)
    }
  }

  return { timeZone, rawStamps }
}

const OTHER_TABLES: readonly DatastoreTable[] = [
  'baux',
  'ecritures_locataires',
  'reclamations',
  'candidatures',
  'bons_travaux'
]

const META_ORDER: readonly DatastoreTable[] = [
  'patrimoine',
  'baux',
  'communes',
  'ecritures_locataires',
  'reclamations',
  'candidatures',
  'bons_travaux'
]

export async function buildBundle(
  sourcePath: string,
  outputPath: string,
  options: BuildOptions = {}
): Promise<BuildResult> {
  const noPii = options.noPii ?? false
  const dateOverride = options.date
  if (dateOverride !== undefined && !isValidLocalDateTime(dateOverride)) {
    throw new Error(
      `Horodatage invalide pour --date : YYYY-MM-DD ou YYYY-MM-DDTHH:MM:SS attendu (« ${dateOverride} »).`
    )
  }

  const stats = emptyStats()
  const { tables: rawFiles, metaBytes } = await loadSourceFiles(sourcePath)

  const rawPatrimoine = rawFiles.get('patrimoine')
  const rawBaux = rawFiles.get('baux')
  if (!rawPatrimoine || !rawBaux) {
    const missing = [
      !rawPatrimoine ? 'core.patrimoine.csv' : null,
      !rawBaux ? 'core.baux.csv' : null
    ]
      .filter(Boolean)
      .join(' et ')
    throw new Error(`Fichier(s) socle(s) manquant(s) dans la source : ${missing}.`)
  }

  // 0. Lit d’abord le manifeste source éventuel afin de connaître son fuseau horaire IANA.
  const preservedMeta = metaBytes
    ? parsePreservedMeta(metaBytes, stats)
    : { timeZone: null, rawStamps: new Map<string, string>() }

  // 1. Normalise patrimoine en premier afin d’en déduire communes, fuseau horaire et région téléphone.
  const patrimoineData = await normalizeTable(
    rawPatrimoine,
    noPii,
    'FR',
    preservedMeta.timeZone ?? 'Europe/Paris',
    stats
  )

  const inseeIdx = patrimoineData.columns.indexOf('code_commune_insee')
  const inseeCodes: string[] = []
  const departments: string[] = []
  if (inseeIdx !== -1) {
    for (let r = 0; r < patrimoineData.rows.length; r++) {
      const code = patrimoineData.rows[r]![inseeIdx] ?? ''
      if (!code) continue
      inseeCodes.push(code)
      const commune = lookupCommune(code)
      if (commune) departments.push(commune.code_departement)
    }
  }

  const defaultPhoneRegion = phoneRegionForDepartment(majorityDepartment(departments))
  const inferredTimeZone = inferTimeZoneFromDepartments(departments)
  const timeZone = preservedMeta.timeZone ?? inferredTimeZone

  const communesColumns = CONTRACT_BY_TABLE.get('communes')!.columns.map((c) => c.name)
  const communesRows = buildCommunesTuples(inseeCodes)
  stats.communesGenerated = communesRows.length

  const tables = new Map<DatastoreTable, TableData>()
  tables.set('patrimoine', patrimoineData)
  tables.set('communes', { columns: communesColumns, rows: communesRows })

  // 2. Normalise baux et tous les modules optionnels présents avec le fuseau horaire résolu.
  for (const tableName of OTHER_TABLES) {
    const raw = rawFiles.get(tableName)
    if (!raw) continue
    tables.set(tableName, await normalizeTable(raw, noPii, defaultPhoneRegion, timeZone, stats))
  }

  // 3. Génère systématiquement le manifeste `core.meta.json`.
  const preservedStamps = new Map<string, string>()
  for (const [filename, rawDate] of preservedMeta.rawStamps) {
    const converted = normalizeDateTimeToLocal(rawDate, timeZone)
    if (converted) preservedStamps.set(filename, converted)
  }

  const socleFallbackStamp = formatLocalTimestamp(
    Math.max(rawPatrimoine.mtimeMs, rawBaux.mtimeMs),
    timeZone
  )
  const patStamp = dateOverride ?? preservedStamps.get('core.patrimoine.csv') ?? socleFallbackStamp
  const bauxStamp = dateOverride ?? preservedStamps.get('core.baux.csv') ?? patStamp
  const communesStamp = patStamp

  const extractions: Record<string, string> = {}
  for (const tableName of META_ORDER) {
    if (!tables.has(tableName)) continue
    const filename = CONTRACT_BY_TABLE.get(tableName)!.filename
    let stamp: string
    if (dateOverride !== undefined) stamp = dateOverride
    else if (tableName === 'patrimoine') stamp = patStamp
    else if (tableName === 'baux') stamp = bauxStamp
    else if (tableName === 'communes') stamp = communesStamp
    else {
      const raw = rawFiles.get(tableName)!
      stamp = preservedStamps.get(filename) ?? formatLocalTimestamp(raw.mtimeMs, timeZone)
    }
    extractions[filename] = stamp
  }
  const meta: CoreMeta = {
    version_standard: CORE_DATA_SPEC_VERSION,
    fuseau_horaire_iana: timeZone,
    extractions
  }
  const bundle: BundleData = { meta, tables }

  // 4. Gatekeeper atomique : auto-audit direct sur `BundleData` (zéro sérialisation/re-parse).
  const report = await auditBundleData(bundle, { strict: false, noPii })
  if (report.summary.errors > 0) {
    return {
      published: false,
      source: sourcePath,
      output: outputPath,
      format: null,
      noPii,
      stats,
      report
    }
  }

  const format = await writeBundle(outputPath, bundle)
  return {
    published: true,
    source: sourcePath,
    output: outputPath,
    format,
    noPii,
    stats,
    report
  }
}

export function formatBuildReport(result: BuildResult, options?: { color?: boolean }): string {
  const c = createPalette(options?.color ?? false)
  const lines: string[] = []
  const s = result.stats
  const highlights: string[] = []
  if (s.encodingConverted > 0)
    highlights.push(`${s.encodingConverted} fichier(s) Windows-1252 → UTF-8`)
  if (s.bomStripped > 0) highlights.push(`${s.bomStripped} BOM retiré(s)`)
  if (s.semicolonConverted > 0) highlights.push(`${s.semicolonConverted} CSV « ; » → « , »`)
  if (s.headersNormalized > 0) highlights.push(`${s.headersNormalized} en-tête(s) normalisé(s)`)
  if (s.sentinelsCleared > 0) highlights.push(`${s.sentinelsCleared} sentinelle(s) → null`)
  if (s.boolsNormalized > 0) highlights.push(`${s.boolsNormalized} booléen(s)`)
  if (s.numbersNormalized > 0) highlights.push(`${s.numbersNormalized} nombre(s)`)
  if (s.datesNormalized > 0) highlights.push(`${s.datesNormalized} date(s)`)
  if (s.inseeNormalized > 0) highlights.push(`${s.inseeNormalized} code(s) INSEE réparé(s)`)
  if (s.cogMigrated > 0) highlights.push(`${s.cogMigrated} ancien(s) COG migré(s)`)
  if (s.emailsNormalized > 0) highlights.push(`${s.emailsNormalized} email(s) normalisé(s)`)
  if (s.emailsPurged > 0) highlights.push(`${s.emailsPurged} email(s) invalide(s) purgé(s)`)
  if (s.phonesNormalized > 0) highlights.push(`${s.phonesNormalized} téléphone(s) → E.164`)
  if (s.phonesPurged > 0) highlights.push(`${s.phonesPurged} téléphone(s) invalide(s) purgé(s)`)
  if (s.listsCleaned > 0) highlights.push(`${s.listsCleaned} liste(s) nettoyée(s)`)
  if (s.hierarchiesCleaned > 0) highlights.push(`${s.hierarchiesCleaned} hiérarchie(s) nettoyée(s)`)
  if (s.openRefsNormalized > 0)
    highlights.push(`${s.openRefsNormalized} référentiel(s) ouvert(s) normalisé(s)`)
  if (s.columnsReordered > 0) highlights.push(`${s.columnsReordered} table(s) réordonnée(s)`)
  if (s.piiCleared > 0) highlights.push(`${s.piiCleared} cellule(s) PII retirée(s)`)
  highlights.push(`${s.communesGenerated} commune(s) générée(s)`)

  if (result.published) {
    lines.push(
      `  ${statusMark(c, 'ok')}  ${c.bold}PUBLIÉ${c.reset} ${c.dim}(${result.format})${c.reset} → ${result.output}`
    )
  } else {
    lines.push(
      `  ${statusMark(c, 'bad')}  ${c.bold}BLOQUÉ${c.reset} — aucune sortie écrite (${result.report.summary.errors} erreur(s) bloquante(s) après transformation)`
    )
  }
  lines.push(`     ${c.dim}Transformations${c.reset}  ${highlights.join(' · ')}`)
  lines.push('')
  lines.push(formatReport(result.report, options).trimEnd())
  return `${lines.join('\n')}\n`
}
