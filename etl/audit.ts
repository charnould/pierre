// Moteur d’audit pur Core Data HLM v1.0 (lecture seule : dossier, .zip, .sqlite, BundleData ou mémoire).
// Streaming ligne par ligne, buffers positionnels réutilisés (zéro allocation par cellule)
// et validation directe sur curseur SQLite ou BundleData sans aller-retour CSV.

import { Database } from 'bun:sqlite'
import { readdir, stat } from 'node:fs/promises'
import { basename, join } from 'node:path'

import {
  CANONICAL_TOKEN_RE,
  CONTRACT_BY_FILENAME,
  CONTRACT_BY_TABLE,
  CORE_DATA_CONTRACT,
  CORE_META_FILENAME,
  type CoreColumnContract,
  type CoreDataContract,
  type DatastoreTable,
  EXTRA_COLUMN_RE,
  FORBIDDEN_EXTRA_ALIASES,
  isSentinel,
  RECOMMENDED_ECRITURE_SIGNS
} from '../shared/core-data'
import { csvField, CsvSyntaxError, parseCsvStream } from '../shared/csv'
import { createPalette, padDisplay, statusMark } from '../shared/terminal-ui'
import { type BundleData, serializeMetaJson, SQLITE_META_TABLE, type TableData } from './bundle'
import { lookupCommune, resolveFormerCog } from './communes'
import { isValidCanonicalEmail, isValidCanonicalPhone } from './contacts'
import {
  isDateTimeAfter,
  isNonExistentLocalTime,
  isValidCivilDate,
  isValidIanaTimeZone,
  isValidLocalDateTime
} from './dates'
import { inspectZipLayout, readZip, type ZipEntry } from './zip'

type Severity = 'ERROR' | 'WARNING'

type IssueExample = {
  file: string
  line?: number
  column?: string
  value?: string
  message: string
}

type AuditIssueGroup = {
  code: string
  severity: Severity
  count: number
  examples: IssueExample[]
}

type AuditedFileSummary = {
  name: string
  rows: number
  columns: number
}

type AuditMetrics = {
  lots: number
  logements: number
  vacants: number
  baux: number
  communes: number
  modules: string[]
}

type AuditPiiSummary = {
  cells: number
  columns: string[]
  extraColumns: string[]
}

export type AuditReport = {
  valid: boolean
  strict: boolean
  noPii: boolean
  specVersion: string | null
  target: string
  metrics: AuditMetrics
  pii: AuditPiiSummary
  files: AuditedFileSummary[]
  summary: {
    errors: number
    warnings: number
    errorRules: number
    warningRules: number
  }
  issues: AuditIssueGroup[]
}

export type AuditOptions = {
  strict?: boolean
  noPii?: boolean
}

export type MemoryBundle = Record<string, string | Uint8Array> | Map<string, string | Uint8Array>

export type FileDigest = {
  sha256: string
  bytes: number
}

export type PushAuditResult = {
  report: AuditReport
  digests: Map<string, FileDigest>
  readFileBytes: (filename: string) => Promise<Uint8Array<ArrayBuffer>>
  close: () => void
}

type CsvStreamSource = () => Promise<Uint8Array> | AsyncIterable<Uint8Array> | Uint8Array | string

type TableInput =
  | { kind: 'csv'; source: CsvStreamSource }
  | { kind: 'sqlite'; db: Database; tableName: DatastoreTable }
  | { kind: 'memory'; table: TableData }

type MetaInput = { kind: 'bytes'; source: CsvStreamSource } | { kind: 'string'; text: string }

type ResolvedBundle = {
  target: string
  meta: MetaInput | null
  tables: Map<string, TableInput>
  allFilenames: Set<string>
  readCanonicalBytes?: (filename: string) => Promise<Uint8Array<ArrayBuffer>>
  close: () => void
}

const MAX_EXAMPLES = 5
const SPEC_VERSION_RE = /^(\d+)\.(\d+)$/u
const textEncoder = new TextEncoder()

const OPTIONAL_MODULES: readonly DatastoreTable[] = CORE_DATA_CONTRACT.filter(
  (table) => !table.required
).map((table) => table.table)

function truncateValue(value: string): string {
  return value.length > 80 ? `${value.slice(0, 77)}...` : value
}

class Collector {
  readonly #groups = new Map<string, AuditIssueGroup>()
  readonly #piiColumns = new Set<string>()
  readonly #extraColumns = new Set<string>()
  readonly noPii: boolean
  errors = 0
  warnings = 0
  piiCells = 0

  constructor(noPii = false) {
    this.noPii = noPii
  }

  add(severity: Severity, code: string, example: IssueExample): void {
    if (severity === 'ERROR') this.errors++
    else this.warnings++

    let group = this.#groups.get(code)
    if (!group) {
      group = { code, severity, count: 0, examples: [] }
      this.#groups.set(code, group)
    }
    group.count++
    if (group.examples.length < MAX_EXAMPLES) {
      group.examples.push(
        example.value !== undefined ? { ...example, value: truncateValue(example.value) } : example
      )
    }
  }

  error(code: string, example: IssueExample): void {
    this.add('ERROR', code, example)
  }

  warn(code: string, example: IssueExample): void {
    this.add('WARNING', code, example)
  }

  recordPiiCell(table: string, file: string, line: number, column: string): void {
    this.piiCells++
    this.#piiColumns.add(`${table}.${column}`)
    if (this.noPii) {
      this.error('ERR_PII_PRESENT', {
        file,
        line,
        column,
        message: `Donnée personnelle (PII) présente sur « ${column} » alors que --no-pii est actif.`
      })
    }
  }

  recordExtraColumn(table: string, column: string): void {
    this.#extraColumns.add(`${table}.${column}`)
  }

  piiSummary(): AuditPiiSummary {
    return {
      cells: this.piiCells,
      columns: [...this.#piiColumns].toSorted(),
      extraColumns: [...this.#extraColumns].toSorted()
    }
  }

  issues(): AuditIssueGroup[] {
    return [...this.#groups.values()].toSorted((a, b) => {
      if (a.severity !== b.severity) return a.severity === 'ERROR' ? -1 : 1
      return a.code.localeCompare(b.code)
    })
  }
}

function isCoreLikeName(name: string): boolean {
  return name.toLowerCase().startsWith('core.')
}
function isNormativeFilename(name: string): boolean {
  return name === CORE_META_FILENAME || CONTRACT_BY_FILENAME.has(name)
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

function isValidIntegerText(s: string): boolean {
  const len = s.length
  if (len === 0) return false
  let i = 0
  if (s.charCodeAt(0) === 45) {
    if (len === 1 || s.charCodeAt(1) === 48) return false
    i = 1
  } else if (s.charCodeAt(0) === 48) {
    return len === 1
  }
  for (; i < len; i++) {
    const c = s.charCodeAt(i)
    if (c < 48 || c > 57) return false
  }
  return true
}

/** Retourne l’index du `.` (ou -1 si entier) si `s` respecte REAL_RE, ou -2 si invalide. */
function scanRealDot(s: string): number {
  const len = s.length
  if (len === 0) return -2
  let i = 0
  if (s.charCodeAt(0) === 45) {
    if (len === 1) return -2
    i = 1
  }
  const intStart = i
  const first = s.charCodeAt(i)
  if (first < 48 || first > 57) return -2
  if (first === 48) {
    i++
    if (i < len && s.charCodeAt(i) !== 46) return -2
  } else {
    i++
    while (i < len) {
      const c = s.charCodeAt(i)
      if (c < 48 || c > 57) break
      i++
    }
  }
  if (i === intStart) return -2
  if (i === len) return -1
  if (s.charCodeAt(i) !== 46) return -2
  const dot = i
  i++
  if (i === len) return -2
  for (; i < len; i++) {
    const c = s.charCodeAt(i)
    if (c < 48 || c > 57) return -2
  }
  return dot
}

function isValidCodeInseeSyntax(s: string): boolean {
  if (s.length !== 5) return false
  const c0 = s.charCodeAt(0)
  const c1 = s.charCodeAt(1)
  const c2 = s.charCodeAt(2)
  const c3 = s.charCodeAt(3)
  const c4 = s.charCodeAt(4)
  if (c2 < 48 || c2 > 57 || c3 < 48 || c3 > 57 || c4 < 48 || c4 > 57) return false
  if (c0 === 50 && (c1 === 65 || c1 === 66)) return true
  return c0 >= 48 && c0 <= 57 && c1 >= 48 && c1 <= 57
}

function isValidMoisConcerne(s: string): boolean {
  if (s.length !== 7 || s.charCodeAt(4) !== 45) return false
  for (let i = 0; i < 4; i++) {
    const c = s.charCodeAt(i)
    if (c < 48 || c > 57) return false
  }
  const m1 = s.charCodeAt(5) - 48
  const m2 = s.charCodeAt(6) - 48
  if (m1 < 0 || m1 > 9 || m2 < 0 || m2 > 9) return false
  const month = m1 * 10 + m2
  return month >= 1 && month <= 12
}

function normalizeLfBytes(bytes: Uint8Array<ArrayBuffer>): Uint8Array<ArrayBuffer> {
  if (!bytes.includes(0x0d)) return bytes
  const out = new Uint8Array(bytes.length)
  let written = 0
  for (let i = 0; i < bytes.length; i++) {
    const b = bytes[i]!
    if (b === 0x0d && bytes[i + 1] === 0x0a) continue
    out[written++] = b
  }
  return out.subarray(0, written)
}

/** Hasher SHA-256 incrémental normalisant `\r\n` -> `\n` à travers les frontières de chunks. */
class LfSha256Hasher {
  readonly #hasher = new Bun.CryptoHasher('sha256')
  #bytes = 0
  #pendingCr = false

  update(chunk: Uint8Array): void {
    const len = chunk.byteLength
    if (len === 0) return

    const start = 0
    if (this.#pendingCr) {
      this.#pendingCr = false
      if (chunk[0] === 0x0a) {
        // Le CR précédent faisait partie d’un CRLF : ignoré, LF sera traité dans la tranche.
      } else {
        this.#hasher.update(CR_BYTE)
        this.#bytes++
      }
    }

    // Chemin rapide : aucun octet CR dans le chunk (99 % des fichiers LF).
    if (!chunk.includes(0x0d)) {
      this.#hasher.update(chunk)
      this.#bytes += len
      return
    }

    let end = len
    if (chunk[len - 1] === 0x0d) {
      this.#pendingCr = true
      end = len - 1
    }

    let segStart = start
    for (let i = start; i < end; i++) {
      if (chunk[i] === 0x0d && i + 1 < end && chunk[i + 1] === 0x0a) {
        if (i > segStart) {
          const slice = chunk.subarray(segStart, i)
          this.#hasher.update(slice)
          this.#bytes += slice.byteLength
        }
        segStart = i + 1
      }
    }
    if (end > segStart) {
      const slice = chunk.subarray(segStart, end)
      this.#hasher.update(slice)
      this.#bytes += slice.byteLength
    }
  }

  updateText(text: string): void {
    this.update(textEncoder.encode(text))
  }

  digest(): FileDigest {
    if (this.#pendingCr) {
      this.#pendingCr = false
      this.#hasher.update(CR_BYTE)
      this.#bytes++
    }
    return { sha256: this.#hasher.digest('hex'), bytes: this.#bytes }
  }
}

const CR_BYTE = new Uint8Array([0x0d])

async function readRawSourceBytes(source: CsvStreamSource): Promise<Uint8Array<ArrayBuffer>> {
  const value = await source()
  if (typeof value === 'string') return textEncoder.encode(value)
  if (value instanceof Uint8Array) {
    if (value.byteOffset === 0 && value.byteLength === value.buffer.byteLength) {
      return value as Uint8Array<ArrayBuffer>
    }
    const copy = new Uint8Array(value.byteLength)
    copy.set(value)
    return copy
  }
  const chunks: Uint8Array[] = []
  let total = 0
  for await (const chunk of value) {
    chunks.push(chunk)
    total += chunk.byteLength
  }
  const merged = new Uint8Array(total)
  let offset = 0
  for (const chunk of chunks) {
    merged.set(chunk, offset)
    offset += chunk.byteLength
  }
  return merged
}

function sqlCellToString(value: unknown, isBool: boolean): string {
  if (value === null || value === undefined) return ''
  if (isBool) {
    if (value === 1 || value === true) return 'true'
    if (value === 0 || value === false) return 'false'
  }
  if (typeof value === 'string') return value
  if (typeof value === 'number' || typeof value === 'boolean' || typeof value === 'bigint') {
    return String(value)
  }
  return ''
}

function formatCsvRowLine(fields: readonly string[]): string {
  const len = fields.length
  if (len === 0) return '\n'
  let line = csvField(fields[0] ?? '')
  for (let i = 1; i < len; i++) {
    line += `,${csvField(fields[i] ?? '')}`
  }
  return `${line}\n`
}

function sqliteTableToCsvBytes(db: Database, tableName: DatastoreTable): Uint8Array<ArrayBuffer> {
  const schema = CONTRACT_BY_TABLE.get(tableName)!
  const stmt = db.query<Record<string, unknown>, []>(`SELECT * FROM "${tableName}"`)
  const columns = stmt.columnNames
  const colCount = columns.length
  const isBool = new Uint8Array(colCount)
  for (let i = 0; i < colCount; i++) {
    isBool[i] = schema.columnByName.get(columns[i]!)?.type === 'BOOL' ? 1 : 0
  }

  const lines: string[] = [columns.join(',')]
  for (const raw of stmt.iterate()) {
    if (colCount === 0) {
      lines.push('')
      continue
    }
    let line = csvField(sqlCellToString(raw[columns[0]!], isBool[0] === 1))
    for (let i = 1; i < colCount; i++) {
      line += `,${csvField(sqlCellToString(raw[columns[i]!], isBool[i] === 1))}`
    }
    lines.push(line)
  }
  return textEncoder.encode(`${lines.join('\n')}\n`)
}

function resolveFromMemory(input: MemoryBundle, collector: Collector): ResolvedBundle {
  let meta: MetaInput | null = null
  const tables = new Map<string, TableInput>()
  const allFilenames = new Set<string>()
  const entries = input instanceof Map ? [...input.entries()] : Object.entries(input)
  for (const [name, content] of entries) {
    if (name === CORE_META_FILENAME) {
      meta = { kind: 'bytes', source: () => content }
      allFilenames.add(name)
    } else if (CONTRACT_BY_FILENAME.has(name)) {
      tables.set(name, { kind: 'csv', source: () => content })
      allFilenames.add(name)
    } else if (isCoreLikeName(name)) {
      collector.error('ERR_UNKNOWN_CORE_FILE', {
        file: name,
        message: `Le préfixe « core. » est réservé aux 8 fichiers normatifs (fichier inconnu : ${name}).`
      })
    }
  }
  return { target: '<memory>', meta, tables, allFilenames, close: () => {} }
}

function resolveFromBundleData(bundle: BundleData): ResolvedBundle {
  const tables = new Map<string, TableInput>()
  const allFilenames = new Set<string>([CORE_META_FILENAME])
  for (const [tableName, table] of bundle.tables) {
    const filename = CONTRACT_BY_TABLE.get(tableName)!.filename
    tables.set(filename, { kind: 'memory', table })
    allFilenames.add(filename)
  }
  return {
    target: '<bundle>',
    meta: { kind: 'string', text: serializeMetaJson(bundle.meta) },
    tables,
    allFilenames,
    close: () => {}
  }
}

const DIRECT_READ_MAX_BYTES = 32 * 1024 * 1024

function fileReadSource(fullPath: string): CsvStreamSource {
  return () => {
    const file = Bun.file(fullPath)
    return file.size <= DIRECT_READ_MAX_BYTES ? file.bytes() : file.stream()
  }
}

async function resolveFromDirectory(
  dirPath: string,
  collector: Collector
): Promise<ResolvedBundle> {
  let meta: MetaInput | null = null
  const tables = new Map<string, TableInput>()
  const allFilenames = new Set<string>()
  const fullPaths = new Map<string, string>()

  const entries = await readdir(dirPath, { withFileTypes: true })
  for (const entry of entries) {
    if (entry.name === '.DS_Store' || entry.name === '__MACOSX') continue
    if (!entry.isFile()) continue
    if (isNormativeFilename(entry.name)) {
      const fullPath = join(dirPath, entry.name)
      fullPaths.set(entry.name, fullPath)
      allFilenames.add(entry.name)
      if (entry.name === CORE_META_FILENAME) {
        meta = { kind: 'bytes', source: fileReadSource(fullPath) }
      } else {
        tables.set(entry.name, {
          kind: 'csv',
          source: fileReadSource(fullPath)
        })
      }
    } else if (isCoreLikeName(entry.name)) {
      collector.error('ERR_UNKNOWN_CORE_FILE', {
        file: entry.name,
        message: `Le préfixe « core. » est réservé aux 8 fichiers normatifs (fichier inconnu : ${entry.name}).`
      })
    }
  }
  return {
    target: dirPath,
    meta,
    tables,
    allFilenames,
    readCanonicalBytes: async (filename) => {
      const fullPath = fullPaths.get(filename)
      if (!fullPath) throw new Error(`Fichier absent du lot : ${filename}`)
      const raw = new Uint8Array(await Bun.file(fullPath).arrayBuffer())
      return normalizeLfBytes(raw)
    },
    close: () => {}
  }
}

async function resolveFromZip(zipPath: string, collector: Collector): Promise<ResolvedBundle> {
  const bytes = new Uint8Array(await Bun.file(zipPath).arrayBuffer())
  let archive
  try {
    archive = readZip(bytes)
  } catch {
    throw new Error(`Archive ZIP illisible : ${zipPath}`)
  }

  const layout = inspectZipLayout(archive)
  if (layout.wrapper !== null) {
    collector.error('ERR_ZIP_ROOT_WRAPPER', {
      file: basename(zipPath),
      value: layout.wrapper,
      message: `L’archive ZIP enveloppe les fichiers dans un sous-dossier racine (« ${layout.wrapper}/ ») ; placer les fichiers directement à la racine.`
    })
  }

  let meta: MetaInput | null = null
  const tables = new Map<string, TableInput>()
  const allFilenames = new Set<string>()
  const zipEntries = new Map<string, ZipEntry>()

  for (const { entry, path, normalized } of layout.entries) {
    if (normalized.includes('/')) {
      const leaf = normalized.split('/').at(-1) ?? ''
      if (isCoreLikeName(leaf)) {
        collector.error('ERR_ZIP_LAYOUT', {
          file: path,
          message: `Fichier normatif placé dans un sous-dossier imbriqué : ${path}.`
        })
      }
      continue
    }
    if (isNormativeFilename(normalized)) {
      zipEntries.set(normalized, entry)
      allFilenames.add(normalized)
      if (normalized === CORE_META_FILENAME) {
        meta = { kind: 'bytes', source: () => entry.bytes() }
      } else {
        tables.set(normalized, { kind: 'csv', source: () => entry.bytes() })
      }
    } else if (isCoreLikeName(normalized)) {
      collector.error('ERR_UNKNOWN_CORE_FILE', {
        file: normalized,
        message: `Le préfixe « core. » est réservé aux 8 fichiers normatifs (fichier inconnu : ${normalized}).`
      })
    }
  }

  return {
    target: zipPath,
    meta,
    tables,
    allFilenames,
    readCanonicalBytes: (filename) => {
      const entry = zipEntries.get(filename)
      if (!entry) return Promise.reject(new Error(`Fichier absent du lot ZIP : ${filename}`))
      return Promise.resolve(normalizeLfBytes(entry.bytes()))
    },
    close: () => {}
  }
}

function resolveFromSqlite(sqlitePath: string): ResolvedBundle {
  let db: Database
  try {
    db = new Database(sqlitePath, { readonly: true })
  } catch {
    throw new Error(`Base SQLite illisible : ${sqlitePath}`)
  }

  let metaText: string | null = null
  const tables = new Map<string, TableInput>()
  const allFilenames = new Set<string>()

  try {
    const tableRows = db
      .query<{ name: string }, []>(
        `SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' ORDER BY name`
      )
      .all()

    for (const { name } of tableRows) {
      if (name === SQLITE_META_TABLE) {
        const metaRow = db
          .query<{ manifest: unknown }, []>(`SELECT manifest FROM "${SQLITE_META_TABLE}" LIMIT 1`)
          .get()
        if (typeof metaRow?.manifest === 'string') {
          metaText = metaRow.manifest
          allFilenames.add(CORE_META_FILENAME)
        }
        continue
      }

      const schema = CONTRACT_BY_TABLE.get(name as DatastoreTable)
      if (!schema) continue
      tables.set(schema.filename, {
        kind: 'sqlite',
        db,
        tableName: schema.table
      })
      allFilenames.add(schema.filename)
    }
  } catch (error) {
    db.close()
    throw new Error(
      `Base SQLite illisible (${sqlitePath}) : ${error instanceof Error ? error.message : String(error)}`,
      { cause: error }
    )
  }

  let closed = false
  function close() {
    if (!closed) {
      closed = true
      db.close()
    }
  }

  return {
    target: sqlitePath,
    meta: metaText !== null ? { kind: 'string', text: metaText } : null,
    tables,
    allFilenames,
    readCanonicalBytes: (filename) => {
      if (filename === CORE_META_FILENAME) {
        if (metaText === null) return Promise.reject(new Error(`Manifeste absent : ${sqlitePath}`))
        return Promise.resolve(normalizeLfBytes(textEncoder.encode(metaText)))
      }
      const schema = CONTRACT_BY_FILENAME.get(filename)
      if (!schema) return Promise.reject(new Error(`Table absente : ${filename}`))
      return Promise.resolve(normalizeLfBytes(sqliteTableToCsvBytes(db, schema.table)))
    },
    close
  }
}

async function resolveInput(
  input: string | MemoryBundle,
  collector: Collector
): Promise<ResolvedBundle> {
  if (typeof input !== 'string') return resolveFromMemory(input, collector)
  const info = await stat(input)
  if (info.isDirectory()) return resolveFromDirectory(input, collector)
  const lower = input.toLowerCase()
  if (lower.endsWith('.zip')) return resolveFromZip(input, collector)
  if (lower.endsWith('.sqlite')) return resolveFromSqlite(input)
  throw new Error(
    `Chemin non pris en charge (dossier, archive .zip ou base .sqlite attendu) : ${input}`
  )
}

type HeaderPlan = {
  columnCount: number
  /** Pour chaque colonne de la source, index dans `schema.columns` ou -1 si ignorée (`extra_*` / invalide). */
  schemaIndices: Int16Array
  /** Colonnes `DATE` observées effectivement présentes dans l’en-tête. */
  observedDateCols: Array<{ idx: number; name: string }>
  /** Colonnes `pii: true` présentes dans l’en-tête (index source dans `fields`). */
  piiCols: Array<{ srcIdx: number; name: string }>
  /** Index de la clé primaire dans `schema.columns` (-1 si absente de l’en-tête). */
  pkIdx: number
  /** Colonnes FK WARNING effectivement présentes dans l’en-tête. */
  warningFkSpecs: Array<{
    idx: number
    name: string
    list: boolean
    targetKey: string
  }>
}

function validateHeader(
  schema: CoreDataContract,
  header: readonly string[],
  collector: Collector
): HeaderPlan {
  const seen = new Set<string>()
  const presentNormative = new Set<string>()
  const schemaIndexByName = new Map<string, number>()
  for (let i = 0; i < schema.columns.length; i++) {
    schemaIndexByName.set(schema.columns[i]!.name, i)
  }

  const schemaIndices = new Int16Array(header.length)
  schemaIndices.fill(-1)
  const piiCols: Array<{ srcIdx: number; name: string }> = []

  if (header.length === 1 && header[0]!.includes(';')) {
    collector.error('ERR_CSV_DELIMITER', {
      file: schema.filename,
      line: 1,
      message:
        'En-tête à une seule colonne contenant « ; » : le délimiteur normatif est la virgule « , ».'
    })
  }

  for (let i = 0; i < header.length; i++) {
    const raw = header[i]!
    if (raw === '') {
      collector.error('ERR_INVALID_HEADER', {
        file: schema.filename,
        line: 1,
        message: `Nom de colonne vide à la position ${i + 1}.`
      })
      continue
    }
    if (seen.has(raw)) {
      collector.error('ERR_DUPLICATE_COLUMN', {
        file: schema.filename,
        line: 1,
        column: raw,
        message: `Colonne dupliquée dans l’en-tête : « ${raw} ».`
      })
      continue
    }
    seen.add(raw)

    const sIdx = schemaIndexByName.get(raw)
    if (sIdx !== undefined) {
      presentNormative.add(raw)
      schemaIndices[i] = sIdx
      if (schema.columns[sIdx]!.pii) piiCols.push({ srcIdx: i, name: raw })
      continue
    }

    if (raw.length >= 6 && raw.slice(0, 6).toLowerCase() === 'extra_') {
      if (!EXTRA_COLUMN_RE.test(raw)) {
        collector.error('ERR_INVALID_EXTRA_COLUMN', {
          file: schema.filename,
          line: 1,
          column: raw,
          message: `Colonne libre invalide « ${raw} » : doit respecter ^extra_[a-z][a-z0-9_]*$.`
        })
      } else {
        const stem = raw.slice(6)
        const shadowed = schema.columnByName.get(stem)
        const alias = FORBIDDEN_EXTRA_ALIASES[raw]
        if (shadowed) {
          collector.error('ERR_RESERVED_EXTRA_COLUMN', {
            file: schema.filename,
            line: 1,
            column: raw,
            message: `Colonne libre « ${raw} » interdite : elle double la colonne normative « ${shadowed.name} ».`
          })
        } else if (alias) {
          collector.error('ERR_RESERVED_EXTRA_COLUMN', {
            file: schema.filename,
            line: 1,
            column: raw,
            message: `Colonne libre « ${raw} » interdite : utiliser « ${alias} ».`
          })
        } else {
          collector.recordExtraColumn(schema.table, raw)
        }
      }
      continue
    }

    const canonical = schema.columnByLower.get(raw.toLowerCase())
    collector.error('ERR_UNKNOWN_COLUMN', {
      file: schema.filename,
      line: 1,
      column: raw,
      message: canonical
        ? `Colonne « ${raw} » invalide : la casse doit être strictement en minuscules (« ${canonical} »).`
        : `Colonne inconnue hors préfixe extra_ : « ${raw} ».`
    })
  }

  const observedDateCols: Array<{ idx: number; name: string }> = []
  const warningFkSpecs: Array<{
    idx: number
    name: string
    list: boolean
    targetKey: string
  }> = []
  let pkIdx = -1

  for (let i = 0; i < schema.columns.length; i++) {
    const col = schema.columns[i]!
    const present = presentNormative.has(col.name)
    if (col.required && !present) {
      collector.error('ERR_MISSING_COLUMN', {
        file: schema.filename,
        line: 1,
        column: col.name,
        message: `Colonne obligatoire absente de l’en-tête : « ${col.name} ».`
      })
    }
    if (!present) continue
    if (col.name === schema.primaryKey) pkIdx = i
    if (col.type === 'DATE' && col.dateClass === 'observed') {
      observedDateCols.push({ idx: i, name: col.name })
    }
    if (col.foreignKey && col.foreignKey.severity === 'WARNING') {
      warningFkSpecs.push({
        idx: i,
        name: col.name,
        list: col.listKind === 'structured',
        targetKey: `${col.foreignKey.table}.${col.foreignKey.column}`
      })
    }
  }

  return {
    columnCount: header.length,
    schemaIndices,
    observedDateCols,
    piiCols,
    pkIdx,
    warningFkSpecs
  }
}

function parseReal(
  value: string,
  col: CoreColumnContract,
  file: string,
  line: number,
  collector: Collector
): number {
  const dot = scanRealDot(value)
  if (dot === -2) {
    collector.error('ERR_INVALID_REAL', {
      file,
      line,
      column: col.name,
      value,
      message: `Nombre décimal invalide sur « ${col.name} » (point décimal attendu, sans séparateur de milliers ni devise).`
    })
    return Number.NaN
  }
  const num = Number(value)
  if (!Number.isFinite(num)) {
    collector.error('ERR_INVALID_REAL', {
      file,
      line,
      column: col.name,
      value,
      message: `Nombre décimal hors limites sur « ${col.name} ».`
    })
    return Number.NaN
  }
  if (value.charCodeAt(0) === 45 && num === 0) {
    collector.error('ERR_REAL_NEGATIVE_ZERO', {
      file,
      line,
      column: col.name,
      value,
      message: `Zéro négatif interdit (« ${value} ») sur « ${col.name} » : écrire « 0 ».`
    })
  }
  if (col.format === 'euros' && dot !== -1) {
    const fracLen = value.length - dot - 1
    if (fracLen > 2) {
      let allZeros = true
      for (let i = dot + 3; i < value.length; i++) {
        if (value.charCodeAt(i) !== 48) {
          allZeros = false
          break
        }
      }
      if (allZeros) {
        collector.error('ERR_REAL_TRAILING_ZEROS', {
          file,
          line,
          column: col.name,
          value,
          message: `Zéros de fin superflus au-delà de 2 décimales interdits sur « ${col.name} ».`
        })
      } else {
        collector.error('ERR_EUROS_PRECISION', {
          file,
          line,
          column: col.name,
          value,
          message: `Montant en euros avec plus de 2 décimales significatives sur « ${col.name} ».`
        })
        return Number.NaN
      }
    }
  }
  return num === 0 ? 0 : num
}

function parseStructuredList(
  raw: string,
  col: CoreColumnContract,
  file: string,
  line: number,
  collector: Collector
): string[] | null {
  if (raw.length === 0) return null
  const trimmedWhole = fastTrim(raw)
  if (trimmedWhole.length === 0) {
    collector.error('ERR_LEADING_TRAILING_SPACE', {
      file,
      line,
      column: col.name,
      message: `Cellule composée uniquement d’espaces interdite sur « ${col.name} » : utiliser une cellule vide.`
    })
    return null
  }
  const firstCode = trimmedWhole.charCodeAt(0)
  const lastCode = trimmedWhole.charCodeAt(trimmedWhole.length - 1)
  if (
    raw.includes('|') ||
    raw.includes(';') ||
    (firstCode === 91 && lastCode === 93) ||
    (firstCode === 123 && lastCode === 125)
  ) {
    collector.error('ERR_INVALID_LIST_FORMAT', {
      file,
      line,
      column: col.name,
      value: raw,
      message: `Délimiteur artisanal ou JSON interdit dans la liste « ${col.name} » : utiliser un saut de ligne \\n.`
    })
    return null
  }
  if (raw.includes('\t')) {
    collector.error('ERR_CONTROL_CHAR', {
      file,
      line,
      column: col.name,
      value: raw,
      message: `Tabulation interdite dans la liste structurée « ${col.name} ».`
    })
    return null
  }

  const lines = raw.split('\n')
  const seen = lines.length > 1 ? new Set<string>() : null
  const items: string[] = []
  let hygieneReported = false

  for (let i = 0; i < lines.length; i++) {
    const part = lines[i]!
    const trimmed = fastTrim(part)
    const isDup = seen !== null && seen.has(trimmed)
    if (trimmed.length === 0 || part !== trimmed || isDup) {
      if (!hygieneReported) {
        hygieneReported = true
        collector.error('ERR_LIST_HYGIENE', {
          file,
          line,
          column: col.name,
          value: raw,
          message: `Liste « ${col.name} » contenant des espaces en bord, lignes vides ou doublons.`
        })
      }
      if (trimmed.length === 0 || isDup) continue
    }
    if (isSentinel(trimmed)) {
      collector.error('ERR_SENTINEL', {
        file,
        line,
        column: col.name,
        value: trimmed,
        message: `Sentinelle interdite (« ${trimmed} ») dans la liste « ${col.name} » : utiliser une cellule vide.`
      })
      continue
    }
    if (seen !== null) seen.add(trimmed)
    items.push(trimmed)

    if (col.format === 'email' && !isValidCanonicalEmail(trimmed)) {
      collector.error('ERR_INVALID_EMAIL', {
        file,
        line,
        column: col.name,
        value: trimmed,
        message: `Adresse email invalide ou non en minuscules sur « ${col.name} ».`
      })
    } else if (col.format === 'e164' && !isValidCanonicalPhone(trimmed)) {
      collector.error('ERR_INVALID_PHONE', {
        file,
        line,
        column: col.name,
        value: trimmed,
        message: `Téléphone invalide ou hors format E.164 strict sur « ${col.name} ».`
      })
    }
  }

  return items.length > 0 ? items : null
}

function checkNumericBounds(
  value: number,
  col: CoreColumnContract,
  file: string,
  line: number,
  collector: Collector
): void {
  if (col.min !== undefined && value < col.min) {
    collector.warn('WARN_INVALID_BOUND', {
      file,
      line,
      column: col.name,
      value: String(value),
      message: `${col.name} doit être >= ${col.min} (reçu : ${value}).`
    })
  }
  if (col.exclusiveMin !== undefined && value <= col.exclusiveMin) {
    collector.warn('WARN_INVALID_BOUND', {
      file,
      line,
      column: col.name,
      value: String(value),
      message: `${col.name} doit être > ${col.exclusiveMin} (reçu : ${value}).`
    })
  }
}

function parseCellInto(
  raw: string,
  col: CoreColumnContract,
  idx: number,
  texts: Array<string | null>,
  nums: Float64Array,
  itemsBuf: Array<string[] | null>,
  file: string,
  line: number,
  collector: Collector
): void {
  // Listes structurées (\n) : traitement dédié.
  if (col.listKind === 'structured') {
    const items = parseStructuredList(raw, col, file, line, collector)
    if (items === null) {
      if (col.required) {
        collector.error('ERR_REQUIRED_VALUE', {
          file,
          line,
          column: col.name,
          message: `Valeur obligatoire manquante sur « ${col.name} ».`
        })
      }
      return
    }
    texts[idx] = items.length === 1 ? items[0]! : items.join('\n')
    itemsBuf[idx] = items
    return
  }

  // Textes libres (`message_initial`, `prestations`, `motifs_refus_candidat`).
  if (col.cleanliness === 'free_text') {
    if (raw.length === 0) {
      if (col.required) {
        collector.error('ERR_REQUIRED_VALUE', {
          file,
          line,
          column: col.name,
          message: `Valeur obligatoire manquante sur « ${col.name} ».`
        })
      }
      return
    }
    const trimmed = fastTrim(raw)
    if (trimmed.length === 0) {
      if (col.required) {
        collector.error('ERR_REQUIRED_VALUE', {
          file,
          line,
          column: col.name,
          message: `Valeur obligatoire manquante sur « ${col.name} ».`
        })
      }
      return
    }
    if (col.listKind === 'text') {
      const firstCode = trimmed.charCodeAt(0)
      const lastCode = trimmed.charCodeAt(trimmed.length - 1)
      if (
        trimmed.includes('|') ||
        (firstCode === 91 && lastCode === 93) ||
        (firstCode === 123 && lastCode === 125)
      ) {
        collector.error('ERR_INVALID_LIST_FORMAT', {
          file,
          line,
          column: col.name,
          value: trimmed,
          message: `Délimiteur « | » ou JSON interdit dans la liste « ${col.name} » : utiliser un saut de ligne \\n.`
        })
      }
    }
    texts[idx] = raw
    return
  }

  // Colonnes structurées et libellés courts.
  if (raw.length === 0) {
    if (col.required) {
      collector.error('ERR_REQUIRED_VALUE', {
        file,
        line,
        column: col.name,
        message: `Valeur obligatoire manquante sur « ${col.name} ».`
      })
    }
    return
  }

  const trimmed = fastTrim(raw)
  if (trimmed.length === 0) {
    if (col.required) {
      collector.error('ERR_REQUIRED_VALUE', {
        file,
        line,
        column: col.name,
        message: `Valeur obligatoire composée uniquement d’espaces sur « ${col.name} ».`
      })
    } else {
      collector.error('ERR_LEADING_TRAILING_SPACE', {
        file,
        line,
        column: col.name,
        message: `Cellule composée uniquement d’espaces interdite sur « ${col.name} » : utiliser une cellule vide.`
      })
    }
    return
  }

  if (
    col.cleanliness === 'structured' &&
    (trimmed.includes('\t') || trimmed.includes('\n') || trimmed.includes('\r'))
  ) {
    collector.error('ERR_CONTROL_CHAR', {
      file,
      line,
      column: col.name,
      value: raw,
      message: `Caractère de contrôle (\\t, \\r ou \\n) interdit sur la colonne structurée « ${col.name} ».`
    })
    return
  }

  if (raw !== trimmed) {
    collector.error('ERR_LEADING_TRAILING_SPACE', {
      file,
      line,
      column: col.name,
      value: raw,
      message: `Espaces en début ou fin de valeur interdits sur « ${col.name} ».`
    })
  }

  if (isSentinel(trimmed)) {
    collector.error('ERR_SENTINEL', {
      file,
      line,
      column: col.name,
      value: trimmed,
      message: `Sentinelle interdite (« ${trimmed} ») sur « ${col.name} » : utiliser une cellule vide.`
    })
    return
  }

  if (col.format === 'hierarchy') {
    const rawSegments = trimmed.split('>')
    let hasEmpty = false
    for (let s = 0; s < rawSegments.length; s++) {
      if (fastTrim(rawSegments[s]!).length === 0) {
        hasEmpty = true
        collector.error('ERR_HIERARCHY_EMPTY_SEGMENT', {
          file,
          line,
          column: col.name,
          value: trimmed,
          message: `Segment vide interdit dans la hiérarchie « ${col.name} » (omettre les niveaux absents).`
        })
        break
      }
    }
    if (!hasEmpty) {
      const exactSegments = trimmed.split(' > ')
      const validFormat =
        exactSegments.length === rawSegments.length &&
        exactSegments.every((seg) => CANONICAL_TOKEN_RE.test(seg))
      if (!validFormat) {
        collector.error('ERR_HIERARCHY_FORMAT', {
          file,
          line,
          column: col.name,
          value: trimmed,
          message: `Hiérarchie non canonique sur « ${col.name} » : segments en snake_case minuscules ASCII sans accent séparés par « > » attendus.`
        })
      }
    }
  }

  const colType = col.type
  if (colType === 'INTEGER') {
    if (!isValidIntegerText(trimmed)) {
      collector.error('ERR_INVALID_INTEGER', {
        file,
        line,
        column: col.name,
        value: trimmed,
        message: `Entier invalide sur « ${col.name} » (entier signé sans espace ni zéro en tête attendu).`
      })
      return
    }
    const number = Number(trimmed)
    if (!Number.isSafeInteger(number)) {
      collector.error('ERR_INVALID_INTEGER', {
        file,
        line,
        column: col.name,
        value: trimmed,
        message: `Entier invalide sur « ${col.name} » (entier signé sans espace ni zéro en tête attendu).`
      })
      return
    }
    checkNumericBounds(number, col, file, line, collector)
    texts[idx] = trimmed
    nums[idx] = number
    return
  }

  if (colType === 'REAL') {
    const number = parseReal(trimmed, col, file, line, collector)
    if (Number.isNaN(number)) return
    checkNumericBounds(number, col, file, line, collector)
    texts[idx] = trimmed
    nums[idx] = number
    return
  }

  if (colType === 'DATE') {
    if (!isValidCivilDate(trimmed)) {
      collector.error('ERR_INVALID_DATE', {
        file,
        line,
        column: col.name,
        value: trimmed,
        message: `Date civile ISO invalide sur « ${col.name} » (YYYY-MM-DD attendu).`
      })
      return
    }
    texts[idx] = trimmed
    return
  }

  if (colType === 'DATETIME') {
    if (!isValidLocalDateTime(trimmed)) {
      collector.error('ERR_INVALID_DATETIME', {
        file,
        line,
        column: col.name,
        value: trimmed,
        message: `Horodatage local ISO invalide sur « ${col.name} » (YYYY-MM-DDTHH:MM:SS ou YYYY-MM-DD attendu).`
      })
      return
    }
    texts[idx] = trimmed
    return
  }

  if (colType === 'BOOL') {
    if (trimmed === 'true' || trimmed === '1') {
      texts[idx] = 'true'
      return
    }
    if (trimmed === 'false' || trimmed === '0') {
      texts[idx] = 'false'
      return
    }
    if (trimmed === 'TRUE' || trimmed === 'FALSE') {
      collector.error('ERR_BOOL_CASE', {
        file,
        line,
        column: col.name,
        value: trimmed,
        message: `Booléen en majuscules interdit sur « ${col.name} » : écrire « ${trimmed.toLowerCase()} ».`
      })
      texts[idx] = trimmed.toLowerCase()
      return
    }
    collector.error('ERR_INVALID_BOOL', {
      file,
      line,
      column: col.name,
      value: trimmed,
      message: `Booléen invalide sur « ${col.name} » (true/false ou 1/0 attendu).`
    })
    return
  }

  // TEXT : formats normalisés & énumérations fermées.
  if (col.format === 'code_commune_insee') {
    if (!isValidCodeInseeSyntax(trimmed)) {
      collector.error('ERR_INVALID_CODE_INSEE', {
        file,
        line,
        column: col.name,
        value: trimmed,
        message: `Code INSEE invalide sur « ${col.name} » (5 caractères, zéros en tête préservés, 2A/2B majuscules).`
      })
    } else if (!lookupCommune(trimmed)) {
      const successor = resolveFormerCog(trimmed)
      collector.error('ERR_UNKNOWN_CODE_INSEE', {
        file,
        line,
        column: col.name,
        value: trimmed,
        message: successor
          ? `Code INSEE obsolète sur « ${col.name} » : « ${trimmed} » (ancien COG remplacé par « ${successor} »).`
          : `Code INSEE inconnu du référentiel COG actif sur « ${col.name} » : « ${trimmed} ».`
      })
    }
  } else if (col.format === 'mois_concerne' && !isValidMoisConcerne(trimmed)) {
    collector.error('ERR_INVALID_MOIS_CONCERNE', {
      file,
      line,
      column: col.name,
      value: trimmed,
      message: `Mois locatif invalide sur « ${col.name} » (YYYY-MM attendu).`
    })
  }

  if (col.openReference && !CANONICAL_TOKEN_RE.test(trimmed)) {
    collector.error('ERR_OPEN_REFERENCE_FORMAT', {
      file,
      line,
      column: col.name,
      value: trimmed,
      message: `Valeur non canonique sur le référentiel ouvert « ${col.name} » : snake_case minuscules ASCII sans accent attendu.`
    })
  }

  if (col.enumSet && !col.enumSet.has(trimmed)) {
    collector.error('ERR_INVALID_ENUM', {
      file,
      line,
      column: col.name,
      value: trimmed,
      message: `Valeur hors énumération fermée sur « ${col.name} » : « ${trimmed} » (attendu : ${col.enum!.join(', ')}).`
    })
  }

  texts[idx] = trimmed
}

type ForeignKeyLookup = {
  filename: string
  has: (value: string) => boolean
}

type RowView = {
  texts: Array<string | null>
  nums: Float64Array
  items: Array<string[] | null>
}

function schemaIndexOf(schema: CoreDataContract, colName: string): number {
  for (let i = 0; i < schema.columns.length; i++) {
    if (schema.columns[i]!.name === colName) return i
  }
  return -1
}

function wrapHashingStream(
  source: AsyncIterable<Uint8Array> | Uint8Array | string,
  hasher: LfSha256Hasher
): AsyncIterable<Uint8Array> | Uint8Array | string {
  if (typeof source === 'string') {
    hasher.updateText(source)
    return source
  }
  if (source instanceof Uint8Array) {
    hasher.update(source)
    return source
  }
  return {
    async *[Symbol.asyncIterator]() {
      for await (const chunk of source) {
        hasher.update(chunk)
        yield chunk
      }
    }
  }
}

async function streamTable(
  schema: CoreDataContract,
  input: TableInput,
  dateRef: string | null,
  fkTargets: ReadonlyMap<string, ForeignKeyLookup>,
  collector: Collector,
  digests: Map<string, FileDigest> | null,
  onRow: (view: RowView, line: number) => void
): Promise<AuditedFileSummary> {
  const schemaCols = schema.columns
  const schemaLen = schemaCols.length
  const texts: Array<string | null> = Array.from({ length: schemaLen }, () => null)
  const nums = new Float64Array(schemaLen)
  const itemsBuf: Array<string[] | null> = Array.from({ length: schemaLen }, () => null)
  const view: RowView = { texts, nums, items: itemsBuf }

  let plan: HeaderPlan | null = null
  let resolvedFks: Array<{
    idx: number
    name: string
    list: boolean
    lookup: ForeignKeyLookup
  }> = []
  let columnCount = 0
  let rows = 0
  const seenPk = new Set<string>()

  function initHeader(header: readonly string[]) {
    plan = validateHeader(schema, header, collector)
    columnCount = plan.columnCount
    resolvedFks = []
    for (const spec of plan.warningFkSpecs) {
      const lookup = fkTargets.get(spec.targetKey)
      if (lookup) {
        resolvedFks.push({
          idx: spec.idx,
          name: spec.name,
          list: spec.list,
          lookup
        })
      }
    }
  }

  function processFields(fields: readonly string[], line: number) {
    rows++
    const currentPlan = plan!
    if (fields.length !== currentPlan.columnCount) {
      collector.error('ERR_COLUMN_COUNT', {
        file: schema.filename,
        line,
        message: `Nombre de colonnes incorrect (${fields.length} au lieu de ${currentPlan.columnCount}).`
      })
      return
    }

    texts.fill(null)
    nums.fill(Number.NaN)
    itemsBuf.fill(null)

    const schemaIndices = currentPlan.schemaIndices
    for (let i = 0; i < schemaIndices.length; i++) {
      const sIdx = schemaIndices[i]!
      if (sIdx < 0) continue
      parseCellInto(
        fields[i]!,
        schemaCols[sIdx]!,
        sIdx,
        texts,
        nums,
        itemsBuf,
        schema.filename,
        line,
        collector
      )
    }

    for (let i = 0; i < currentPlan.piiCols.length; i++) {
      const piiCol = currentPlan.piiCols[i]!
      if (fastTrim(fields[piiCol.srcIdx]!).length > 0) {
        collector.recordPiiCell(schema.table, schema.filename, line, piiCol.name)
      }
    }

    if (currentPlan.pkIdx >= 0) {
      const pk = texts[currentPlan.pkIdx] ?? null
      if (pk !== null) {
        const prevSize = seenPk.size
        seenPk.add(pk)
        if (seenPk.size === prevSize) {
          collector.error('ERR_PK_DUPLICATE', {
            file: schema.filename,
            line,
            column: schema.primaryKey,
            value: pk,
            message: `Clé primaire dupliquée sur « ${schema.primaryKey} » : « ${pk} ».`
          })
        }
      }
    }

    if (dateRef !== null && currentPlan.observedDateCols.length > 0) {
      for (let i = 0; i < currentPlan.observedDateCols.length; i++) {
        const obs = currentPlan.observedDateCols[i]!
        const value = texts[obs.idx] ?? null
        if (value !== null && value > dateRef) {
          collector.warn('WARN_FUTURE_OBSERVED_DATE', {
            file: schema.filename,
            line,
            column: obs.name,
            value,
            message: `Fait observé daté dans le futur sur « ${obs.name} » (${value} > ${dateRef}).`
          })
        }
      }
    }

    if (resolvedFks.length > 0) {
      for (let i = 0; i < resolvedFks.length; i++) {
        const fk = resolvedFks[i]!
        if (fk.list) {
          const list = itemsBuf[fk.idx] ?? null
          if (list !== null) {
            for (let j = 0; j < list.length; j++) {
              const item = list[j]!
              if (!fk.lookup.has(item)) {
                collector.warn('WARN_FK_MISSING', {
                  file: schema.filename,
                  line,
                  column: fk.name,
                  value: item,
                  message: `Clé étrangère absente de ${fk.lookup.filename} : ${fk.name} = « ${item} ».`
                })
              }
            }
          }
        } else {
          const value = texts[fk.idx] ?? null
          if (value !== null && !fk.lookup.has(value)) {
            collector.warn('WARN_FK_MISSING', {
              file: schema.filename,
              line,
              column: fk.name,
              value,
              message: `Clé étrangère absente de ${fk.lookup.filename} : ${fk.name} = « ${value} ».`
            })
          }
        }
      }
    }

    onRow(view, line)
  }

  if (input.kind === 'memory') {
    const { columns, rows: memRows } = input.table
    initHeader(columns)
    for (let r = 0; r < memRows.length; r++) {
      processFields(memRows[r]!, r + 2)
    }
    return { name: schema.filename, rows, columns: columnCount }
  }

  if (input.kind === 'sqlite') {
    const stmt = input.db.query<Record<string, unknown>, []>(`SELECT * FROM "${input.tableName}"`)
    const columns = stmt.columnNames
    const colCount = columns.length
    initHeader(columns)

    const isBool = new Uint8Array(colCount)
    for (let i = 0; i < colCount; i++) {
      isBool[i] = schema.columnByName.get(columns[i]!)?.type === 'BOOL' ? 1 : 0
    }

    const hasher = digests ? new LfSha256Hasher() : null
    if (hasher) hasher.updateText(`${columns.join(',')}\n`)

    const fields: string[] = Array.from({ length: colCount }, () => '')
    let line = 2
    for (const raw of stmt.iterate()) {
      for (let i = 0; i < colCount; i++) {
        fields[i] = sqlCellToString(raw[columns[i]!], isBool[i] === 1)
      }
      if (hasher) hasher.updateText(formatCsvRowLine(fields))
      processFields(fields, line++)
    }

    if (hasher && digests) digests.set(schema.filename, hasher.digest())
    return { name: schema.filename, rows, columns: columnCount }
  }

  // CSV streaming (dossier, ZIP, MemoryBundle)
  try {
    const hasher = digests ? new LfSha256Hasher() : null
    const rawSource = await input.source()
    const streamSource = hasher ? wrapHashingStream(rawSource, hasher) : rawSource

    const meta = await parseCsvStream(streamSource, (record) => {
      if (plan === null) {
        if (record.blank) {
          collector.error('ERR_EMPTY_FILE', {
            file: schema.filename,
            line: record.line,
            message: `En-tête manquant (première ligne vide) dans ${schema.filename}.`
          })
          plan = {
            columnCount: 0,
            schemaIndices: new Int16Array(0),
            observedDateCols: [],
            piiCols: [],
            pkIdx: -1,
            warningFkSpecs: []
          }
          return
        }
        initHeader(record.fields)
        return
      }

      if (record.blank) {
        collector.error('ERR_BLANK_LINE', {
          file: schema.filename,
          line: record.line,
          message: `Ligne blanche interdite dans ${schema.filename}.`
        })
        return
      }

      processFields(record.fields, record.line)
    })

    if (hasher && digests) digests.set(schema.filename, hasher.digest())

    if (meta.hasBom) {
      collector.error('ERR_UTF8_BOM', {
        file: schema.filename,
        line: 1,
        message: `BOM UTF-8 interdit en tête de ${schema.filename} : encoder en UTF-8 sans BOM.`
      })
    }
    if (meta.recordCount === 0) {
      collector.error('ERR_EMPTY_FILE', {
        file: schema.filename,
        message: `Fichier vide (en-tête obligatoire) : ${schema.filename}.`
      })
    }
  } catch (error) {
    if (error instanceof CsvSyntaxError) {
      collector.error(error.code, {
        file: schema.filename,
        line: error.line,
        message: error.message
      })
    } else {
      throw error
    }
  }

  return { name: schema.filename, rows, columns: columnCount }
}

type MetaEntry = {
  dateExtraction: string
  dateRef: string
}

type LotIndex = {
  line: number
  statut: string | null
  idBail: string | null
  residence: string | null
  batiment: string | null
  entree: string | null
  etage: number | null
}

type BailIndex = {
  line: number
  idLot: string | null
  debut: string | null
  liberation: string | null
  annexes: string[]
  idCandidature: string | null
}

function checkSpatialDrift(
  file: string,
  line: number,
  idLot: string | null,
  residence: string | null,
  batiment: string | null,
  entree: string | null,
  etage: number,
  lots: ReadonlyMap<string, LotIndex>,
  knownBatimentEntrees: ReadonlySet<string>,
  batimentResidence: ReadonlyMap<string, string | null>,
  collector: Collector
): void {
  if (idLot !== null) {
    const lot = lots.get(idLot)
    if (!lot) return
    if (residence !== null && lot.residence !== null && residence !== lot.residence) {
      collector.warn('WARN_SPATIAL_DRIFT', {
        file,
        line,
        column: 'residence',
        value: residence,
        message: `Dérive spatiale : residence « ${residence} » diffère de patrimoine (« ${lot.residence} ») pour le lot ${idLot}.`
      })
    }
    if (batiment !== null && lot.batiment !== null && batiment !== lot.batiment) {
      collector.warn('WARN_SPATIAL_DRIFT', {
        file,
        line,
        column: 'batiment',
        value: batiment,
        message: `Dérive spatiale : batiment « ${batiment} » diffère de patrimoine (« ${lot.batiment} ») pour le lot ${idLot}.`
      })
    }
    if (entree !== null && lot.entree !== null && entree !== lot.entree) {
      collector.warn('WARN_SPATIAL_DRIFT', {
        file,
        line,
        column: 'entree',
        value: entree,
        message: `Dérive spatiale : entree « ${entree} » diffère de patrimoine (« ${lot.entree} ») pour le lot ${idLot}.`
      })
    }
    if (!Number.isNaN(etage) && lot.etage !== null && etage !== lot.etage) {
      collector.warn('WARN_SPATIAL_DRIFT', {
        file,
        line,
        column: 'numero_etage',
        value: String(etage),
        message: `Dérive spatiale : numero_etage ${etage} diffère de patrimoine (${lot.etage}) pour le lot ${idLot}.`
      })
    }
    return
  }

  if (batiment !== null && entree !== null) {
    if (batimentResidence.has(batiment) && !knownBatimentEntrees.has(`${batiment}\0${entree}`)) {
      collector.warn('WARN_FK_MISSING', {
        file,
        line,
        column: 'entree',
        value: entree,
        message: `Couple (batiment, entree) absent de core.patrimoine.csv : batiment = « ${batiment} », entree = « ${entree} ».`
      })
    }
  }
  if (batiment !== null && residence !== null) {
    const expected = batimentResidence.get(batiment)
    if (expected !== undefined && expected !== null && expected !== residence) {
      collector.warn('WARN_SPATIAL_DRIFT', {
        file,
        line,
        column: 'residence',
        value: residence,
        message: `Dérive spatiale : batiment « ${batiment} » appartient à la résidence « ${expected} », pas « ${residence} ».`
      })
    }
  }
}

async function runAuditResolved(
  bundle: ResolvedBundle,
  collector: Collector,
  strict: boolean,
  digests: Map<string, FileDigest> | null
): Promise<AuditReport> {
  const fileSummaries: AuditedFileSummary[] = []

  // Vérification des 4 fichiers socles requis (`core.meta.json` + 3 CSV socles).
  if (bundle.meta === null) {
    collector.error('ERR_MISSING_REQUIRED_FILE', {
      file: CORE_META_FILENAME,
      message: `Manifeste obligatoire absent du lot : ${CORE_META_FILENAME}.`
    })
  }
  for (const schema of CORE_DATA_CONTRACT) {
    if (schema.required && !bundle.tables.has(schema.filename)) {
      collector.error('ERR_MISSING_REQUIRED_FILE', {
        file: schema.filename,
        message: `Fichier socle obligatoire absent du lot : ${schema.filename}.`
      })
    }
  }

  // --- Passe 1 : core.meta.json ---
  const metaEntries = new Map<string, MetaEntry>()
  let specVersion: string | null = null
  let timeZone: string | null = null

  if (bundle.meta !== null) {
    let text: string | null = null
    if (bundle.meta.kind === 'string') {
      text = bundle.meta.text
      if (digests) {
        const hasher = new LfSha256Hasher()
        hasher.updateText(text)
        digests.set(CORE_META_FILENAME, hasher.digest())
      }
      if (text.charCodeAt(0) === 0xfeff) {
        collector.error('ERR_UTF8_BOM', {
          file: CORE_META_FILENAME,
          message: 'BOM UTF-8 interdit ; ré-encoder le fichier en UTF-8 sans BOM.'
        })
        text = text.slice(1)
      }
    } else {
      const rawBytes = await readRawSourceBytes(bundle.meta.source)
      if (digests) {
        const hasher = new LfSha256Hasher()
        hasher.update(rawBytes)
        digests.set(CORE_META_FILENAME, hasher.digest())
      }
      let payloadBytes: Uint8Array = rawBytes
      if (
        payloadBytes.length >= 3 &&
        payloadBytes[0] === 0xef &&
        payloadBytes[1] === 0xbb &&
        payloadBytes[2] === 0xbf
      ) {
        collector.error('ERR_UTF8_BOM', {
          file: CORE_META_FILENAME,
          message: 'BOM UTF-8 interdit ; ré-encoder le fichier en UTF-8 sans BOM.'
        })
        payloadBytes = payloadBytes.subarray(3)
      }
      try {
        text = new TextDecoder('utf-8', {
          fatal: true,
          ignoreBOM: true
        }).decode(payloadBytes)
      } catch (error) {
        collector.error('ERR_META_INVALID_JSON', {
          file: CORE_META_FILENAME,
          message: `Manifeste JSON invalide : ${error instanceof Error ? error.message : String(error)}`
        })
      }
    }

    let parsed: unknown = null
    if (text !== null) {
      try {
        parsed = JSON.parse(text) as unknown
      } catch (error) {
        collector.error('ERR_META_INVALID_JSON', {
          file: CORE_META_FILENAME,
          message: `Manifeste JSON invalide : ${error instanceof Error ? error.message : String(error)}`
        })
      }
    }

    if (parsed !== null) {
      if (typeof parsed !== 'object' || Array.isArray(parsed)) {
        collector.error('ERR_META_INVALID_JSON', {
          file: CORE_META_FILENAME,
          message: 'core.meta.json doit contenir un objet JSON à la racine.'
        })
      } else {
        const obj = parsed as Record<string, unknown>
        const allowedKeys = new Set(['version_standard', 'fuseau_horaire_iana', 'extractions'])
        for (const key of Object.keys(obj)) {
          if (!allowedKeys.has(key)) {
            collector.error('ERR_META_UNKNOWN_FIELD', {
              file: CORE_META_FILENAME,
              column: key,
              message: `Champ inconnu dans ${CORE_META_FILENAME} : « ${key} ».`
            })
          }
        }

        const rawVersion = obj['version_standard']
        if (typeof rawVersion !== 'string' || rawVersion === '') {
          collector.error('ERR_META_MISSING_FIELD', {
            file: CORE_META_FILENAME,
            column: 'version_standard',
            message: 'Champ obligatoire manquant ou invalide : « version_standard ».'
          })
        } else {
          const match = SPEC_VERSION_RE.exec(rawVersion)
          if (!match) {
            collector.error('ERR_INVALID_SPEC_VERSION', {
              file: CORE_META_FILENAME,
              column: 'version_standard',
              value: rawVersion,
              message: `Version du standard invalide (« ${rawVersion} ») : format MAJOR.MINOR attendu.`
            })
          } else if (match[1] !== '1') {
            collector.error('ERR_UNSUPPORTED_SPEC_VERSION', {
              file: CORE_META_FILENAME,
              column: 'version_standard',
              value: rawVersion,
              message: `Version majeure non prise en charge par ce validateur v1.x : « ${rawVersion} ».`
            })
          } else {
            specVersion = rawVersion
          }
        }

        const rawTz = obj['fuseau_horaire_iana']
        if (typeof rawTz !== 'string' || rawTz === '') {
          collector.error('ERR_META_MISSING_FIELD', {
            file: CORE_META_FILENAME,
            column: 'fuseau_horaire_iana',
            message: 'Champ obligatoire manquant ou invalide : « fuseau_horaire_iana ».'
          })
        } else if (!isValidIanaTimeZone(rawTz)) {
          collector.error('ERR_INVALID_TIMEZONE', {
            file: CORE_META_FILENAME,
            column: 'fuseau_horaire_iana',
            value: rawTz,
            message: `Fuseau horaire IANA invalide : « ${rawTz} » (ex. Europe/Paris).`
          })
        } else {
          timeZone = rawTz
        }

        const rawExtractions = obj['extractions']
        if (
          rawExtractions === null ||
          typeof rawExtractions !== 'object' ||
          Array.isArray(rawExtractions)
        ) {
          collector.error('ERR_META_MISSING_FIELD', {
            file: CORE_META_FILENAME,
            column: 'extractions',
            message: 'Champ obligatoire manquant ou invalide : « extractions » (objet attendu).'
          })
        } else {
          for (const [fichier, rawStamp] of Object.entries(
            rawExtractions as Record<string, unknown>
          )) {
            if (fichier === CORE_META_FILENAME) {
              collector.error('ERR_META_SELF_REFERENCE', {
                file: CORE_META_FILENAME,
                column: 'extractions',
                value: fichier,
                message: `${CORE_META_FILENAME} ne doit pas se référencer lui-même.`
              })
              continue
            }
            if (!CONTRACT_BY_FILENAME.has(fichier)) {
              collector.error('ERR_META_UNKNOWN_FILE', {
                file: CORE_META_FILENAME,
                column: 'extractions',
                value: fichier,
                message: `Nom de fichier inconnu dans ${CORE_META_FILENAME} : « ${fichier} ».`
              })
              continue
            }
            if (typeof rawStamp !== 'string' || !isValidLocalDateTime(rawStamp)) {
              collector.error('ERR_INVALID_DATETIME', {
                file: CORE_META_FILENAME,
                column: `extractions.${fichier}`,
                value:
                  typeof rawStamp === 'string'
                    ? rawStamp
                    : rawStamp == null
                      ? ''
                      : JSON.stringify(rawStamp),
                message: `Horodatage d’extraction invalide pour « ${fichier} » (YYYY-MM-DDTHH:MM:SS ou YYYY-MM-DD attendu).`
              })
              continue
            }
            if (timeZone && isNonExistentLocalTime(rawStamp, timeZone)) {
              collector.warn('WARN_DST_NONEXISTENT_TIME', {
                file: CORE_META_FILENAME,
                column: `extractions.${fichier}`,
                value: rawStamp,
                message: `Horaire inexistant au passage à l’heure d’été dans ${timeZone} : ${rawStamp}.`
              })
            }
            metaEntries.set(fichier, {
              dateExtraction: rawStamp,
              dateRef: rawStamp.slice(0, 10)
            })
          }

          for (const delivered of bundle.tables.keys()) {
            if (!metaEntries.has(delivered)) {
              collector.error('ERR_META_MISSING_ENTRY', {
                file: CORE_META_FILENAME,
                value: delivered,
                message: `Fichier livré absent de ${CORE_META_FILENAME} : « ${delivered} ».`
              })
            }
          }
          for (const listed of metaEntries.keys()) {
            if (!bundle.tables.has(listed)) {
              collector.error('ERR_META_EXTRA_ENTRY', {
                file: CORE_META_FILENAME,
                column: 'extractions',
                value: listed,
                message: `Fichier déclaré dans ${CORE_META_FILENAME} mais absent de l’export : « ${listed} ».`
              })
            }
          }

          const patMeta = metaEntries.get('core.patrimoine.csv')
          const bauxMeta = metaEntries.get('core.baux.csv')
          const communesMeta = metaEntries.get('core.communes.csv')
          if (patMeta && bauxMeta && patMeta.dateRef !== bauxMeta.dateRef) {
            collector.error('ERR_SOCLE_DATE_MISMATCH', {
              file: CORE_META_FILENAME,
              column: 'extractions.core.baux.csv',
              value: `${patMeta.dateRef} != ${bauxMeta.dateRef}`,
              message: `core.patrimoine.csv (${patMeta.dateRef}) et core.baux.csv (${bauxMeta.dateRef}) doivent partager la même date civile.`
            })
          }
          if (patMeta && communesMeta && patMeta.dateRef !== communesMeta.dateRef) {
            collector.error('ERR_SOCLE_DATE_MISMATCH', {
              file: CORE_META_FILENAME,
              column: 'extractions.core.communes.csv',
              value: `${patMeta.dateRef} != ${communesMeta.dateRef}`,
              message: `core.patrimoine.csv (${patMeta.dateRef}) et core.communes.csv (${communesMeta.dateRef}) doivent partager la même date civile.`
            })
          }
        }
      }
    }
  }

  function dateRefOf(filename: string): string | null {
    return metaEntries.get(filename)?.dateRef ?? null
  }
  const socleDateRef = dateRefOf('core.patrimoine.csv') ?? dateRefOf('core.baux.csv')

  // --- Passe 2 : core.communes.csv ---
  const fkTargets = new Map<string, ForeignKeyLookup>()
  const communes = new Set<string>()

  const communesInput = bundle.tables.get('core.communes.csv')
  if (communesInput) {
    const schema = CONTRACT_BY_TABLE.get('communes')!
    const iCode = schemaIndexOf(schema, 'code_commune_insee')
    const summary = await streamTable(
      schema,
      communesInput,
      null,
      fkTargets,
      collector,
      digests,
      (row) => {
        const code = row.texts[iCode]!
        if (code !== null) communes.add(code)
      }
    )
    fileSummaries.push(summary)
    fkTargets.set('communes.code_commune_insee', {
      filename: schema.filename,
      has: (v) => communes.has(v)
    })
  }

  // --- Passe 3 : core.patrimoine.csv ---
  const lots = new Map<string, LotIndex>()
  const knownBatimentEntrees = new Set<string>()
  const batimentResidence = new Map<string, string | null>()
  const batimentInsee = new Map<string, string>()
  const knownResidences = new Set<string>()
  const patrimoineCommunes = new Set<string>()
  let patRowCount = 0
  let logementsCount = 0
  let vacantsCount = 0

  const patrimoineInput = bundle.tables.get('core.patrimoine.csv')
  if (patrimoineInput) {
    const schema = CONTRACT_BY_TABLE.get('patrimoine')!
    const patDateRef = dateRefOf(schema.filename)
    const iLot = schemaIndexOf(schema, 'id_lot')
    const iInsee = schemaIndexOf(schema, 'code_commune_insee')
    const iStatut = schemaIndexOf(schema, 'statut_patrimonial')
    const iNature = schemaIndexOf(schema, 'nature_du_lot')
    const iBail = schemaIndexOf(schema, 'id_bail_occupant')
    const iResidence = schemaIndexOf(schema, 'residence')
    const iBat = schemaIndexOf(schema, 'batiment')
    const iEntree = schemaIndexOf(schema, 'entree')
    const iEtage = schemaIndexOf(schema, 'numero_etage')
    const iDpe = schemaIndexOf(schema, 'classe_dpe')
    const iDpeDate = schemaIndexOf(schema, 'dpe_realise_le')

    const summary = await streamTable(
      schema,
      patrimoineInput,
      patDateRef,
      fkTargets,
      collector,
      digests,
      (row, line) => {
        patRowCount++
        const idLot = row.texts[iLot]!
        const codeInsee = row.texts[iInsee]!
        const statut = row.texts[iStatut]!
        const nature = row.texts[iNature]!
        const idBail = row.texts[iBail]!
        const residence = row.texts[iResidence]!
        const batiment = row.texts[iBat]!
        const entree = row.texts[iEntree]!
        const etage = row.nums[iEtage]!
        const classeDpe = row.texts[iDpe]!
        const dpeDate = row.texts[iDpeDate]!

        if (nature === 'logement') {
          logementsCount++
          if (statut === 'en_exploitation' && idBail === null) vacantsCount++
        }
        if (codeInsee !== null) {
          patrimoineCommunes.add(codeInsee)
          if (communesInput && !communes.has(codeInsee)) {
            collector.error('ERR_FK_PATRIMOINE_COMMUNE', {
              file: schema.filename,
              line,
              column: 'code_commune_insee',
              value: codeInsee,
              message: `Clé étrangère critique absente de core.communes.csv : code_commune_insee = « ${codeInsee} ».`
            })
          }
        }

        if (statut === 'sorti_du_patrimoine' && idBail !== null) {
          collector.error('ERR_SORTI_OCCUPIED', {
            file: schema.filename,
            line,
            column: 'id_bail_occupant',
            value: idBail,
            message: `Un lot de statut « sorti_du_patrimoine » doit avoir id_bail_occupant à null (lot ${idLot ?? '?'}).`
          })
        }

        if (statut === 'a_livrer' && idBail !== null) {
          collector.warn('WARN_A_LIVRER_ACTIVE', {
            file: schema.filename,
            line,
            column: 'id_bail_occupant',
            value: idBail,
            message: `Lot « a_livrer » occupé par un bail (${idBail}).`
          })
        }

        if (entree !== null) {
          if (batiment === null) {
            collector.warn('WARN_ENTREE_WITHOUT_BATIMENT', {
              file: schema.filename,
              line,
              column: 'entree',
              value: entree,
              message: `entree « ${entree} » renseigné sans batiment.`
            })
          } else {
            knownBatimentEntrees.add(`${batiment}\0${entree}`)
          }
        }

        if (batiment !== null) {
          if (batimentResidence.has(batiment)) {
            const prevResidence = batimentResidence.get(batiment)
            if (prevResidence !== residence) {
              collector.error('ERR_TOPOLOGY_BATIMENT_RESIDENCE', {
                file: schema.filename,
                line,
                column: 'batiment',
                value: batiment,
                message: `Violation topologique 1 batiment → 1 residence : « ${batiment} » rattaché à « ${prevResidence ?? 'null'} » et « ${residence ?? 'null'} ».`
              })
            }
          } else {
            batimentResidence.set(batiment, residence)
          }

          if (codeInsee !== null) {
            const prevInsee = batimentInsee.get(batiment)
            if (prevInsee !== undefined && prevInsee !== codeInsee) {
              collector.warn('WARN_BUILDING_MULTI_INSEE', {
                file: schema.filename,
                line,
                column: 'code_commune_insee',
                value: `${batiment}: ${prevInsee} / ${codeInsee}`,
                message: `Le bâtiment « ${batiment} » chevauche plusieurs codes INSEE (${prevInsee} et ${codeInsee}).`
              })
            } else if (prevInsee === undefined) {
              batimentInsee.set(batiment, codeInsee)
            }
          }
        }

        if (residence !== null) knownResidences.add(residence)

        if (dpeDate !== null && classeDpe === null) {
          collector.warn('WARN_DPE_DATE_WITHOUT_CLASS', {
            file: schema.filename,
            line,
            column: 'dpe_realise_le',
            value: dpeDate,
            message: 'dpe_realise_le renseigné alors que classe_dpe est null.'
          })
        }

        if (idLot !== null && !lots.has(idLot)) {
          lots.set(idLot, {
            line,
            statut,
            idBail,
            residence,
            batiment,
            entree,
            etage: Number.isNaN(etage) ? null : etage
          })
        }
      }
    )
    fileSummaries.push(summary)
    fkTargets.set('patrimoine.id_lot', {
      filename: schema.filename,
      has: (v) => lots.has(v)
    })
    fkTargets.set('patrimoine.batiment', {
      filename: schema.filename,
      has: (v) => batimentResidence.has(v)
    })
    fkTargets.set('patrimoine.residence', {
      filename: schema.filename,
      has: (v) => knownResidences.has(v)
    })
  }

  // --- Passe 4 : core.baux.csv ---
  const baux = new Map<string, BailIndex>()
  const seenBailCandidatures = new Set<string>()
  const activeLeasesByLot = new Map<string, Array<{ idBail: string; line: number }>>()
  let bauxRowCount = 0

  const bauxInput = bundle.tables.get('core.baux.csv')
  if (bauxInput) {
    const schema = CONTRACT_BY_TABLE.get('baux')!
    const bauxDateRef = dateRefOf(schema.filename)
    const iBail = schemaIndexOf(schema, 'id_bail')
    const iLot = schemaIndexOf(schema, 'id_lot_principal')
    const iDebut = schemaIndexOf(schema, 'debut_bail_le')
    const iFin = schemaIndexOf(schema, 'fin_juridique_bail_le')
    const iLib = schemaIndexOf(schema, 'liberation_physique_le')
    const iCand = schemaIndexOf(schema, 'id_candidature')
    const iAnnexes = schemaIndexOf(schema, 'ids_lots_annexes')

    const summary = await streamTable(
      schema,
      bauxInput,
      bauxDateRef,
      fkTargets,
      collector,
      digests,
      (row, line) => {
        bauxRowCount++
        const idBail = row.texts[iBail]!
        const idLot = row.texts[iLot]!
        const debut = row.texts[iDebut]!
        const fin = row.texts[iFin]!
        const liberation = row.texts[iLib]!
        const idCandidature = row.texts[iCand]!
        const annexes = row.items[iAnnexes] ?? EMPTY_STRINGS

        if (idLot !== null && annexes.length > 0 && annexes.includes(idLot)) {
          collector.error('ERR_BAIL_SELF_ANNEX', {
            file: schema.filename,
            line,
            column: 'ids_lots_annexes',
            value: idLot,
            message: `Le lot principal « ${idLot} » ne peut pas apparaître dans ids_lots_annexes.`
          })
        }

        if (idCandidature !== null) {
          if (seenBailCandidatures.has(idCandidature)) {
            collector.error('ERR_BAIL_DUPLICATE_CANDIDATURE', {
              file: schema.filename,
              line,
              column: 'id_candidature',
              value: idCandidature,
              message: `id_candidature dupliqué dans core.baux.csv : « ${idCandidature} ».`
            })
          } else {
            seenBailCandidatures.add(idCandidature)
          }
        }

        if (debut !== null && liberation !== null && liberation < debut) {
          collector.warn('WARN_DATE_INVERSION', {
            file: schema.filename,
            line,
            column: 'liberation_physique_le',
            value: `${liberation} < ${debut}`,
            message: `Inversion de dates : liberation_physique_le (${liberation}) < debut_bail_le (${debut}).`
          })
        }
        if (debut !== null && fin !== null && fin < debut) {
          collector.warn('WARN_DATE_INVERSION', {
            file: schema.filename,
            line,
            column: 'fin_juridique_bail_le',
            value: `${fin} < ${debut}`,
            message: `Inversion de dates : fin_juridique_bail_le (${fin}) < debut_bail_le (${debut}).`
          })
        }

        const isActive =
          debut !== null && socleDateRef !== null && debut <= socleDateRef && liberation === null
        if (isActive && idBail !== null && idLot !== null) {
          let list = activeLeasesByLot.get(idLot)
          if (!list) {
            list = []
            activeLeasesByLot.set(idLot, list)
          }
          list.push({ idBail, line })

          const lot = lots.get(idLot)
          if (lot && lot.statut === 'a_livrer') {
            collector.warn('WARN_A_LIVRER_ACTIVE', {
              file: schema.filename,
              line,
              column: 'id_lot_principal',
              value: idLot,
              message: `Bail actif (${idBail}) rattaché à un lot « a_livrer » (${idLot}).`
            })
          }
        }

        if (idBail !== null && !baux.has(idBail)) {
          baux.set(idBail, {
            line,
            idLot,
            debut,
            liberation,
            annexes,
            idCandidature
          })
        }
      }
    )
    fileSummaries.push(summary)
    fkTargets.set('baux.id_bail', {
      filename: schema.filename,
      has: (v) => baux.has(v)
    })
  }

  // --- Contrôles croisés patrimoine ↔ baux ---
  if (patrimoineInput && bauxInput) {
    for (const [idLot, lot] of lots) {
      if (lot.idBail === null) continue
      const bail = baux.get(lot.idBail)
      if (!bail) {
        collector.error('ERR_FK_PATRIMOINE_BAIL', {
          file: 'core.patrimoine.csv',
          line: lot.line,
          column: 'id_bail_occupant',
          value: lot.idBail,
          message: `Clé étrangère critique absente de core.baux.csv : id_bail_occupant = « ${lot.idBail} ».`
        })
        continue
      }

      const isPrincipal = bail.idLot === idLot
      const isAnnex = !isPrincipal && bail.annexes.includes(idLot)
      if (!isPrincipal && !isAnnex) {
        collector.warn('WARN_OCCUPATION_DESYNC', {
          file: 'core.patrimoine.csv',
          line: lot.line,
          column: 'id_bail_occupant',
          value: lot.idBail,
          message: `Désynchronisation : le lot ${idLot} pointe vers le bail ${lot.idBail} dont ni id_lot_principal ni ids_lots_annexes ne le mentionnent.`
        })
        continue
      }

      const isFuture = bail.debut !== null && socleDateRef !== null && bail.debut > socleDateRef
      const isReleased =
        bail.liberation !== null && (socleDateRef === null || bail.liberation <= socleDateRef)

      if (isAnnex && (isFuture || isReleased)) {
        collector.warn('WARN_ANNEX_INVALID_BAIL', {
          file: 'core.patrimoine.csv',
          line: lot.line,
          column: 'id_bail_occupant',
          value: lot.idBail,
          message: `Lot annexe ${idLot} pointant vers un bail ${isFuture ? 'futur' : 'libéré'} (${lot.idBail}).`
        })
      } else if (isPrincipal && (isFuture || isReleased)) {
        collector.warn('WARN_OCCUPATION_DESYNC', {
          file: 'core.patrimoine.csv',
          line: lot.line,
          column: 'id_bail_occupant',
          value: lot.idBail,
          message: `Désynchronisation : le lot ${idLot} pointe vers un bail ${isFuture ? 'futur' : 'libéré'} (${lot.idBail}).`
        })
      }
    }

    for (const [idLot, activeList] of activeLeasesByLot) {
      if (activeList.length > 1) {
        collector.warn('WARN_DOUBLE_ACTIVE_BAIL', {
          file: 'core.baux.csv',
          line: activeList[1]!.line,
          column: 'id_lot_principal',
          value: `${idLot} (${activeList.map((item) => item.idBail).join(', ')})`,
          message: `Double bail actif non libéré sur le lot principal ${idLot}.`
        })
      }
      const lot = lots.get(idLot)
      if (lot && lot.statut !== 'sorti_du_patrimoine' && lot.idBail === null) {
        collector.warn('WARN_OCCUPATION_DESYNC', {
          file: 'core.baux.csv',
          line: activeList[0]!.line,
          column: 'id_lot_principal',
          value: `${activeList[0]!.idBail} / ${idLot}`,
          message: `Désynchronisation : bail actif (${activeList[0]!.idBail}) sur le lot ${idLot} alors que patrimoine.id_bail_occupant est null.`
        })
      }
    }
  }

  // --- Passe 5 : core.candidatures.csv (optionnel) ---
  const candidatureLots = new Map<string, string | null>()
  const candInput = bundle.tables.get('core.candidatures.csv')
  if (candInput) {
    const schema = CONTRACT_BY_TABLE.get('candidatures')!
    const candDateRef = dateRefOf(schema.filename)
    const iCand = schemaIndexOf(schema, 'id_candidature')
    const iLot = schemaIndexOf(schema, 'id_lot')
    const iCree = schemaIndexOf(schema, 'proposition_emise_le')
    const iExpire = schemaIndexOf(schema, 'proposition_expire_le')
    const iSeanceTenue = schemaIndexOf(schema, 'seance_caleol_tenue_le')
    const iDecision = schemaIndexOf(schema, 'decision_caleol')
    const iRang = schemaIndexOf(schema, 'rang_caleol')

    const summary = await streamTable(
      schema,
      candInput,
      candDateRef,
      fkTargets,
      collector,
      digests,
      (row, line) => {
        const idCand = row.texts[iCand]!
        const idLot = row.texts[iLot]!
        const cree = row.texts[iCree]!
        const expire = row.texts[iExpire]!
        const seanceTenue = row.texts[iSeanceTenue]!
        const decision = row.texts[iDecision]!
        const rang = row.nums[iRang]!

        if (decision !== null && seanceTenue === null) {
          collector.warn('WARN_DECISION_WITHOUT_DATE', {
            file: schema.filename,
            line,
            column: 'decision_caleol',
            value: decision,
            message: `decision_caleol (« ${decision} ») renseignée sans seance_caleol_tenue_le.`
          })
        }

        if (
          !Number.isNaN(rang) &&
          rang >= 1 &&
          decision !== 'attribue' &&
          decision !== 'attribue_sous_reserve'
        ) {
          collector.warn('WARN_RANG_OUTSIDE_ATTRIBUTION', {
            file: schema.filename,
            line,
            column: 'rang_caleol',
            value: `${rang} (${decision ?? 'null'})`,
            message: `rang_caleol renseigné hors décision attribuée (decision_caleol = ${decision ?? 'null'}).`
          })
        }

        if (cree !== null && expire !== null && expire < cree) {
          collector.warn('WARN_DATE_INVERSION', {
            file: schema.filename,
            line,
            column: 'proposition_expire_le',
            value: `${expire} < ${cree}`,
            message: `Inversion de dates : proposition_expire_le (${expire}) < proposition_emise_le (${cree}).`
          })
        }

        if (idCand !== null && !candidatureLots.has(idCand)) {
          candidatureLots.set(idCand, idLot)
        }
      }
    )
    fileSummaries.push(summary)

    for (const [idBail, bail] of baux) {
      if (bail.idCandidature === null) continue
      if (!candidatureLots.has(bail.idCandidature)) {
        collector.warn('WARN_FK_MISSING', {
          file: 'core.baux.csv',
          line: bail.line,
          column: 'id_candidature',
          value: bail.idCandidature,
          message: `Clé étrangère absente de core.candidatures.csv : id_candidature = « ${bail.idCandidature} ».`
        })
        continue
      }
      const candLot = candidatureLots.get(bail.idCandidature)
      if (bail.idLot !== null && candLot !== null && candLot !== bail.idLot) {
        collector.warn('WARN_BAIL_CANDIDATURE_LOT_MISMATCH', {
          file: 'core.baux.csv',
          line: bail.line,
          column: 'id_candidature',
          value: `${idBail}: ${bail.idLot} != ${candLot}`,
          message: `Écart d’id_lot entre le bail ${idBail} (${bail.idLot}) et sa candidature ${bail.idCandidature} (${candLot}).`
        })
      }
    }
  }

  // --- Passe 6 : core.reclamations.csv (optionnel) ---
  const reclamationIds = new Set<string>()
  const recInput = bundle.tables.get('core.reclamations.csv')
  if (recInput) {
    const schema = CONTRACT_BY_TABLE.get('reclamations')!
    const recMeta = metaEntries.get(schema.filename)
    const iRec = schemaIndexOf(schema, 'id_reclamation')
    const iCreeA = schemaIndexOf(schema, 'date_heure_creation')
    const iClotureA = schemaIndexOf(schema, 'date_heure_cloture')
    const iMsg = schemaIndexOf(schema, 'message_initial')
    const iLot = schemaIndexOf(schema, 'id_lot')
    const iResidence = schemaIndexOf(schema, 'residence')
    const iBat = schemaIndexOf(schema, 'batiment')
    const iEntree = schemaIndexOf(schema, 'entree')
    const iEtage = schemaIndexOf(schema, 'numero_etage')
    const iBail = schemaIndexOf(schema, 'id_bail')
    const iClient = schemaIndexOf(schema, 'id_client_declarant')

    const summary = await streamTable(
      schema,
      recInput,
      null,
      fkTargets,
      collector,
      digests,
      (row, line) => {
        const idRec = row.texts[iRec]!
        const creeA = row.texts[iCreeA]!
        const clotureA = row.texts[iClotureA]!
        const message = row.texts[iMsg]!
        const idLot = row.texts[iLot]!
        const residence = row.texts[iResidence]!
        const batiment = row.texts[iBat]!
        const entree = row.texts[iEntree]!
        const etage = row.nums[iEtage]!
        const idBail = row.texts[iBail]!
        const idClient = row.texts[iClient]!

        if (idRec !== null) reclamationIds.add(idRec)

        if (creeA && timeZone && isNonExistentLocalTime(creeA, timeZone)) {
          collector.warn('WARN_DST_NONEXISTENT_TIME', {
            file: schema.filename,
            line,
            column: 'date_heure_creation',
            value: creeA,
            message: `Horaire inexistant au passage à l’heure d’été dans ${timeZone} : ${creeA}.`
          })
        }
        if (clotureA && timeZone && isNonExistentLocalTime(clotureA, timeZone)) {
          collector.warn('WARN_DST_NONEXISTENT_TIME', {
            file: schema.filename,
            line,
            column: 'date_heure_cloture',
            value: clotureA,
            message: `Horaire inexistant au passage à l’heure d’été dans ${timeZone} : ${clotureA}.`
          })
        }

        if (recMeta) {
          if (creeA && isDateTimeAfter(creeA, recMeta.dateExtraction, timeZone)) {
            collector.warn('WARN_FUTURE_OBSERVED_DATE', {
              file: schema.filename,
              line,
              column: 'date_heure_creation',
              value: creeA,
              message: `date_heure_creation (${creeA}) postérieur à l’horodatage d’extraction (${recMeta.dateExtraction}).`
            })
          }
          if (clotureA && isDateTimeAfter(clotureA, recMeta.dateExtraction, timeZone)) {
            collector.warn('WARN_FUTURE_OBSERVED_DATE', {
              file: schema.filename,
              line,
              column: 'date_heure_cloture',
              value: clotureA,
              message: `date_heure_cloture (${clotureA}) postérieur à l’horodatage d’extraction (${recMeta.dateExtraction}).`
            })
          }
        }

        if (creeA && clotureA && isDateTimeAfter(creeA, clotureA, timeZone)) {
          collector.warn('WARN_DATE_INVERSION', {
            file: schema.filename,
            line,
            column: 'date_heure_cloture',
            value: `${clotureA} < ${creeA}`,
            message: `Inversion chronologique : date_heure_cloture (${clotureA}) < date_heure_creation (${creeA}).`
          })
        }

        if (message === null) {
          collector.warn('WARN_EMPTY_MESSAGE', {
            file: schema.filename,
            line,
            column: 'message_initial',
            message: 'Réclamation sans message initial.'
          })
        }

        if (entree !== null && batiment === null) {
          collector.warn('WARN_ENTREE_WITHOUT_BATIMENT', {
            file: schema.filename,
            line,
            column: 'entree',
            value: entree,
            message: `entree « ${entree} » renseigné sans batiment.`
          })
        }

        if (
          idLot === null &&
          batiment === null &&
          residence === null &&
          idBail === null &&
          idClient === null
        ) {
          collector.warn('WARN_RECLAMATION_UNANCHORED', {
            file: schema.filename,
            line,
            message: 'Réclamation sans aucune clé spatiale ni personne.'
          })
        }

        if (patrimoineInput) {
          checkSpatialDrift(
            schema.filename,
            line,
            idLot,
            residence,
            batiment,
            entree,
            etage,
            lots,
            knownBatimentEntrees,
            batimentResidence,
            collector
          )
        }
      }
    )
    fileSummaries.push(summary)
    fkTargets.set('reclamations.id_reclamation', {
      filename: schema.filename,
      has: (v) => reclamationIds.has(v)
    })
  }

  // --- Passe 7 : core.prestations_travaux.csv (optionnel) ---
  const commandeMeta = new Map<
    string,
    { prestataire: string | null; emise: string | null; solde: string | null }
  >()
  const inconsistentCommandes = new Set<string>()
  const travInput = bundle.tables.get('core.prestations_travaux.csv')
  if (travInput) {
    const schema = CONTRACT_BY_TABLE.get('prestations_travaux')!
    const travDateRef = dateRefOf(schema.filename)
    const iCmd = schemaIndexOf(schema, 'id_commande')
    const iLib = schemaIndexOf(schema, 'libelle_prestation')
    const iQty = schemaIndexOf(schema, 'quantite')
    const iTva = schemaIndexOf(schema, 'taux_tva_en_pourcent')
    const iPrestataire = schemaIndexOf(schema, 'id_prestataire')
    const iEmise = schemaIndexOf(schema, 'commande_emise_le')
    const iSolde = schemaIndexOf(schema, 'facturation_soldee_le')
    const iLot = schemaIndexOf(schema, 'id_lot')
    const iResidence = schemaIndexOf(schema, 'residence')
    const iBat = schemaIndexOf(schema, 'batiment')
    const iEntree = schemaIndexOf(schema, 'entree')
    const iEtage = schemaIndexOf(schema, 'numero_etage')
    const iHt = schemaIndexOf(schema, 'montant_facture_ht_en_euros')
    const iTtc = schemaIndexOf(schema, 'montant_facture_ttc_en_euros')
    const iDebPrev = schemaIndexOf(schema, 'debut_travaux_prevu_le')
    const iFinPrev = schemaIndexOf(schema, 'fin_travaux_prevue_le')
    const iDebReel = schemaIndexOf(schema, 'debut_travaux_reel_le')
    const iFinReelle = schemaIndexOf(schema, 'fin_travaux_reelle_le')

    const summary = await streamTable(
      schema,
      travInput,
      travDateRef,
      fkTargets,
      collector,
      digests,
      (row, line) => {
        const idCommande = row.texts[iCmd]!
        const libellePrestation = row.texts[iLib]!
        const quantite = row.nums[iQty]!
        const tauxTva = row.nums[iTva]!
        const idPrestataire = row.texts[iPrestataire]!
        const commandeEmise = row.texts[iEmise]!
        const facturationSoldee = row.texts[iSolde]!
        const idLot = row.texts[iLot]!
        const residence = row.texts[iResidence]!
        const batiment = row.texts[iBat]!
        const entree = row.texts[iEntree]!
        const etage = row.nums[iEtage]!
        const factureHt = row.nums[iHt]!
        const factureTtc = row.nums[iTtc]!
        const debutPrevu = row.texts[iDebPrev]!
        const finPrevue = row.texts[iFinPrev]!
        const debutReel = row.texts[iDebReel]!
        const finReelle = row.texts[iFinReelle]!

        if (idCommande !== null) {
          const prev = commandeMeta.get(idCommande)
          if (!prev) {
            commandeMeta.set(idCommande, {
              prestataire: idPrestataire,
              emise: commandeEmise,
              solde: facturationSoldee
            })
          } else if (
            !inconsistentCommandes.has(idCommande) &&
            (prev.prestataire !== idPrestataire ||
              prev.emise !== commandeEmise ||
              prev.solde !== facturationSoldee)
          ) {
            inconsistentCommandes.add(idCommande)
            collector.warn('WARN_COMMANDE_INCONSISTENT', {
              file: schema.filename,
              line,
              column: 'id_commande',
              value: idCommande,
              message: `Divergence intra-commande sur « ${idCommande} » (id_prestataire, commande_emise_le ou facturation_soldee_le).`
            })
          }
        }

        if (libellePrestation === null) {
          collector.warn('WARN_EMPTY_PRESTATION', {
            file: schema.filename,
            line,
            column: 'libelle_prestation',
            message: 'Prestation travaux sans libellé.'
          })
        }

        if (!Number.isNaN(quantite) && quantite === 0) {
          collector.warn('WARN_ZERO_QUANTITY', {
            file: schema.filename,
            line,
            column: 'quantite',
            value: '0',
            message: 'Quantité de prestation nulle (0).'
          })
        }

        if (!Number.isNaN(tauxTva) && tauxTva > 100) {
          collector.warn('WARN_INVALID_TVA', {
            file: schema.filename,
            line,
            column: 'taux_tva_en_pourcent',
            value: String(tauxTva),
            message: `Taux de TVA supérieur à 100 % (${tauxTva}).`
          })
        }

        if (entree !== null && batiment === null) {
          collector.warn('WARN_ENTREE_WITHOUT_BATIMENT', {
            file: schema.filename,
            line,
            column: 'entree',
            value: entree,
            message: `entree « ${entree} » renseigné sans batiment.`
          })
        }

        if (idLot === null && batiment === null && residence === null) {
          collector.warn('WARN_PRESTATIONS_TRAVAUX_UNANCHORED', {
            file: schema.filename,
            line,
            message: 'Prestation travaux sans aucune clé spatiale.'
          })
        }

        if (debutPrevu !== null && finPrevue !== null && finPrevue < debutPrevu) {
          collector.warn('WARN_DATE_INVERSION', {
            file: schema.filename,
            line,
            column: 'fin_travaux_prevue_le',
            value: `${finPrevue} < ${debutPrevu}`,
            message: `Inversion de dates : fin_travaux_prevue_le (${finPrevue}) < debut_travaux_prevu_le (${debutPrevu}).`
          })
        }
        if (debutReel !== null && finReelle !== null && finReelle < debutReel) {
          collector.warn('WARN_DATE_INVERSION', {
            file: schema.filename,
            line,
            column: 'fin_travaux_reelle_le',
            value: `${finReelle} < ${debutReel}`,
            message: `Inversion de dates : fin_travaux_reelle_le (${finReelle}) < debut_travaux_reel_le (${debutReel}).`
          })
        }

        if (
          !Number.isNaN(factureHt) &&
          !Number.isNaN(factureTtc) &&
          (factureHt * factureTtc < 0 || Math.abs(factureTtc) < Math.abs(factureHt))
        ) {
          collector.warn('WARN_TTC_LT_HT', {
            file: schema.filename,
            line,
            column: 'montant_facture_ttc_en_euros',
            value: `${factureTtc} vs ${factureHt}`,
            message: `Montant facturé TTC (${factureTtc}) incohérent avec le montant HT (${factureHt}).`
          })
        }

        if (patrimoineInput) {
          checkSpatialDrift(
            schema.filename,
            line,
            idLot,
            residence,
            batiment,
            entree,
            etage,
            lots,
            knownBatimentEntrees,
            batimentResidence,
            collector
          )
        }
      }
    )
    fileSummaries.push(summary)
    fkTargets.set('prestations_travaux.id_commande', {
      filename: schema.filename,
      has: (v) => commandeMeta.has(v)
    })
  }

  // --- Passe 8 : core.ecritures_locataires.csv (optionnel, streamé en 1 passe) ---
  const ecrituresInput = bundle.tables.get('core.ecritures_locataires.csv')
  if (ecrituresInput) {
    const schema = CONTRACT_BY_TABLE.get('ecritures_locataires')!
    const ecrituresDateRef = dateRefOf(schema.filename)
    const soldeInitialByBail = new Map<string, { date: string; line: number }>()
    const minOtherDateByBail = new Map<string, string>()
    const signStats = new Map<string, { pos: number; neg: number }>()

    const iBail = schemaIndexOf(schema, 'id_bail')
    const iExigible = schemaIndexOf(schema, 'exigible_le')
    const iAmount = schemaIndexOf(schema, 'variation_dette_ttc_en_euros')
    const iCat = schemaIndexOf(schema, 'categorie_ecriture')

    const summary = await streamTable(
      schema,
      ecrituresInput,
      null,
      fkTargets,
      collector,
      digests,
      (row, line) => {
        const idBail = row.texts[iBail]!
        const exigible = row.texts[iExigible]!
        const amount = row.nums[iAmount]!
        const categorie = row.texts[iCat]!

        if (bauxInput && idBail !== null && !baux.has(idBail)) {
          collector.error('ERR_FK_ECRITURES_BAIL', {
            file: schema.filename,
            line,
            column: 'id_bail',
            value: idBail,
            message: `Clé étrangère critique absente de core.baux.csv : id_bail = « ${idBail} ».`
          })
        }

        if (amount === 0) {
          collector.warn('WARN_ZERO_AMOUNT', {
            file: schema.filename,
            line,
            column: 'variation_dette_ttc_en_euros',
            value: '0',
            message: 'Écriture comptable à montant nul (0 €).'
          })
        }

        if (categorie === 'solde_initial' && idBail !== null) {
          if (soldeInitialByBail.has(idBail)) {
            collector.error('ERR_MULTIPLE_SOLDE_INITIAL', {
              file: schema.filename,
              line,
              column: 'categorie_ecriture',
              value: idBail,
              message: `Plusieurs écritures solde_initial pour le bail « ${idBail} » (au plus 1 autorisée).`
            })
          } else if (exigible !== null) {
            soldeInitialByBail.set(idBail, { date: exigible, line })
            if (ecrituresDateRef !== null && exigible > ecrituresDateRef) {
              collector.error('ERR_SOLDE_INITIAL_FUTURE', {
                file: schema.filename,
                line,
                column: 'exigible_le',
                value: exigible,
                message: `solde_initial daté dans le futur (${exigible} > ${ecrituresDateRef}).`
              })
            }
          }
        } else if (idBail !== null && exigible !== null) {
          const prev = minOtherDateByBail.get(idBail)
          if (prev === undefined || exigible < prev) minOtherDateByBail.set(idBail, exigible)
        }

        if (
          categorie !== null &&
          !Number.isNaN(amount) &&
          amount !== 0 &&
          Object.hasOwn(RECOMMENDED_ECRITURE_SIGNS, categorie)
        ) {
          let statEntry = signStats.get(categorie)
          if (!statEntry) {
            statEntry = { pos: 0, neg: 0 }
            signStats.set(categorie, statEntry)
          }
          if (amount > 0) statEntry.pos++
          else statEntry.neg++
        }
      }
    )
    fileSummaries.push(summary)

    for (const [idBail, opening] of soldeInitialByBail) {
      const minOther = minOtherDateByBail.get(idBail)
      if (minOther !== undefined && opening.date > minOther) {
        collector.error('ERR_SOLDE_INITIAL_ORDER', {
          file: schema.filename,
          line: opening.line,
          column: 'exigible_le',
          value: `${opening.date} > ${minOther}`,
          message: `solde_initial du bail ${idBail} (${opening.date}) postérieur à la première écriture (${minOther}).`
        })
      }
    }

    for (const [categorie, counts] of signStats) {
      const usual = RECOMMENDED_ECRITURE_SIGNS[categorie]
      if (!usual) continue
      const total = counts.pos + counts.neg
      if (total < 10) continue
      const opposite = usual === 1 ? counts.neg : counts.pos
      if (opposite / total > 0.5) {
        collector.error('ERR_ECRITURES_SIGN_INVERSION', {
          file: schema.filename,
          column: 'variation_dette_ttc_en_euros',
          value: `${categorie}: ${opposite}/${total} inversés`,
          message: `Inversion statistique de signe sur la catégorie « ${categorie} » (signe usuel ${usual > 0 ? '+' : '-'}, ${opposite}/${total} lignes de signe opposé).`
        })
      }
    }
  }

  const modules = OPTIONAL_MODULES.filter((table) =>
    bundle.tables.has(CONTRACT_BY_TABLE.get(table)!.filename)
  )

  const metrics: AuditMetrics = {
    lots: patRowCount,
    logements: logementsCount,
    vacants: vacantsCount,
    baux: bauxRowCount,
    communes: patrimoineInput ? patrimoineCommunes.size : communes.size,
    modules
  }

  const issues = collector.issues()
  const errorRules = issues.filter((issue) => issue.severity === 'ERROR').length
  const warningRules = issues.filter((issue) => issue.severity === 'WARNING').length
  const valid = collector.errors === 0 && (!strict || collector.warnings === 0)

  return {
    valid,
    strict,
    noPii: collector.noPii,
    specVersion,
    target: bundle.target,
    metrics,
    pii: collector.piiSummary(),
    files: fileSummaries,
    summary: {
      errors: collector.errors,
      warnings: collector.warnings,
      errorRules,
      warningRules
    },
    issues
  }
}

const EMPTY_STRINGS: string[] = []

export async function auditBundle(
  input: string | MemoryBundle,
  options: AuditOptions = {}
): Promise<AuditReport> {
  const strict = options.strict ?? false
  const collector = new Collector(options.noPii ?? false)
  const bundle = await resolveInput(input, collector)
  try {
    return await runAuditResolved(bundle, collector, strict, null)
  } finally {
    bundle.close()
  }
}

/** Auto-audit interne direct sur `BundleData` en mémoire (zéro sérialisation/re-parse CSV). */
export async function auditBundleData(
  bundleData: BundleData,
  options: AuditOptions = {}
): Promise<AuditReport> {
  const strict = options.strict ?? false
  const collector = new Collector(options.noPii ?? false)
  const bundle = resolveFromBundleData(bundleData)
  return runAuditResolved(bundle, collector, strict, null)
}

/**
 * Audit + calcul SHA-256 canonique UTF-8 LF en une seule passe streaming pour `otto push`.
 * Les octets complets d’un fichier ne sont lus qu’à la demande (uniquement pour `plan.missing`).
 */
export async function auditBundleForPush(
  sourcePath: string,
  options: AuditOptions = {}
): Promise<PushAuditResult> {
  const strict = options.strict ?? false
  const collector = new Collector(options.noPii ?? false)
  const bundle = await resolveInput(sourcePath, collector)
  const digests = new Map<string, FileDigest>()

  try {
    const report = await runAuditResolved(bundle, collector, strict, digests)
    const sorted = new Map<string, FileDigest>(
      [...digests.entries()].toSorted(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
    )
    if (!report.valid) {
      bundle.close()
      return {
        report,
        digests: sorted,
        readFileBytes: () => Promise.reject(new Error('Lot non conforme.')),
        close: () => {}
      }
    }
    return {
      report,
      digests: sorted,
      readFileBytes: bundle.readCanonicalBytes!,
      close: bundle.close
    }
  } catch (error) {
    bundle.close()
    throw error
  }
}

export function formatReport(report: AuditReport, options?: { color?: boolean }): string {
  const c = createPalette(options?.color ?? false)
  const lines: string[] = []
  const status = report.valid ? 'CONFORME' : 'NON CONFORME'
  const statusLevel = report.valid ? 'ok' : 'bad'
  const versionLabel = report.specVersion ? `v${report.specVersion}` : 'version inconnue'
  const flags: string[] = []
  if (report.strict) flags.push('strict')
  if (report.noPii) flags.push('no-pii')
  const metaParts = [`Core Data HLM ${versionLabel}`, ...flags].join(' · ')
  lines.push(
    `  ${statusMark(c, statusLevel)}  ${c.bold}${status}${c.reset}  ${c.dim}${metaParts}${c.reset}`
  )
  lines.push('')
  lines.push(`  ${c.dim}${padDisplay('Source', 10)}${c.reset}${report.target}`)
  const modulesLabel =
    report.metrics.modules.length > 0 ? report.metrics.modules.join(', ') : 'aucun'
  lines.push(
    `  ${c.dim}${padDisplay('Parc', 10)}${c.reset}${report.metrics.lots} lots (${report.metrics.logements} logements, ${report.metrics.vacants} vacants) ${c.dim}·${c.reset} ${report.metrics.baux} baux ${c.dim}·${c.reset} ${report.metrics.communes} communes ${c.dim}·${c.reset} modules : ${modulesLabel}`
  )
  const rgpdParts: string[] = [
    report.pii.cells === 0
      ? '0 cellule PII'
      : `${report.pii.cells} cellule(s) PII (${report.pii.columns.join(', ')})`
  ]
  if (report.pii.extraColumns.length > 0) {
    rgpdParts.push(`extra_* (hors PII) : ${report.pii.extraColumns.join(', ')}`)
  }
  lines.push(`  ${c.dim}${padDisplay('RGPD', 10)}${c.reset}${rgpdParts.join(' · ')}`)

  if (report.files.length > 0) {
    lines.push('')
    for (const file of report.files) {
      lines.push(
        `  ${c.cyan}${padDisplay(file.name, 30)}${c.reset} ${String(file.rows).padStart(7)} lignes ${c.dim}·${c.reset} ${file.columns} colonnes`
      )
    }
  }

  lines.push('')
  const errMark = statusMark(c, report.summary.errors > 0 ? 'bad' : 'ok')
  const warnMark = statusMark(c, report.summary.warnings > 0 ? 'warn' : 'ok')
  lines.push(
    `  ${errMark}  ${c.bold}${report.summary.errors} erreur(s)${c.reset} ${c.dim}(${report.summary.errorRules} règle(s))${c.reset}   ${warnMark}  ${c.bold}${report.summary.warnings} avertissement(s)${c.reset} ${c.dim}(${report.summary.warningRules} règle(s))${c.reset}`
  )

  for (const group of report.issues) {
    lines.push('')
    const mark = statusMark(c, group.severity === 'ERROR' ? 'bad' : 'warn')
    lines.push(`  ${mark}  ${c.bold}${group.code}${c.reset} ${c.dim}(×${group.count})${c.reset}`)
    for (const ex of group.examples) {
      const loc = [ex.file, ex.line !== undefined ? `L${ex.line}` : '', ex.column ?? '']
        .filter(Boolean)
        .join(':')
      const val = ex.value !== undefined ? ` ${c.dim}[${ex.value}]${c.reset}` : ''
      lines.push(`     ${c.cyan}${loc}${c.reset} — ${ex.message}${val}`)
    }
    if (group.count > group.examples.length) {
      lines.push(
        `     ${c.dim}… et ${group.count - group.examples.length} autre(s) occurrence(s)${c.reset}`
      )
    }
  }

  return `${lines.join('\n')}\n`
}
