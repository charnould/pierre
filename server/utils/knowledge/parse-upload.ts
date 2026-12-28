import mammoth from 'mammoth'
import TurndownService from 'turndown'
import * as XLSX from 'xlsx'
import * as cpexcel from 'xlsx/dist/cpexcel.full.mjs'

import {
  validateSpreadsheetHeaders,
  type WorkbookColumnStats,
  type WorkbookInspectCell,
  type WorkbookInspectRow,
  type WorkbookInspectSheet
} from '../../../shared/knowledge'
import { zonedDateParts } from '../../../shared/zoned-date'
import { formatMarkdown } from '../format-markdown'
import {
  KnowledgeCsvError,
  normalizeSheetValue,
  type ParsedTable,
  parseKnowledgeCsv
} from './ingest-files'

XLSX.set_cptable(cpexcel)

const turndown = new TurndownService({ headingStyle: 'atx' })
const DEFAULT_INSPECT_MAX_ROWS = 60
const AUTO_DETECT_MAX_ROWS = 60

export class KnowledgeUploadError extends Error {
  readonly code:
    | 'invalid_file'
    | 'invalid_spreadsheet'
    | 'empty_workbook'
    | 'missing_spreadsheet_header'
    | 'invalid_spreadsheet_header'
    | 'duplicate_spreadsheet_header'

  constructor(
    code:
      | 'invalid_file'
      | 'invalid_spreadsheet'
      | 'empty_workbook'
      | 'missing_spreadsheet_header'
      | 'invalid_spreadsheet_header'
      | 'duplicate_spreadsheet_header',
    message: string
  ) {
    super(message)
    this.code = code
    this.name = 'KnowledgeUploadError'
  }
}

export type ParsedSheet = ParsedTable & {
  name: string
  headerRow: number
  headerHash: string
  contentHash: string
}

export type ParsedUpload =
  { kind: 'document'; markdown: string } | { kind: 'table'; table: ParsedTable }

type StoredCellValue = string | number | boolean
type StoredCellEntry =
  [colIndex: number, value: StoredCellValue] | [colIndex: number, value: StoredCellValue, own: 0]

export type StoredSheetGrid = {
  name: string
  totalRows: number
  contentHash: string
  columnStats: WorkbookColumnStats[]
  rows: Array<[rowNumber: number, cells: StoredCellEntry[]]>
}

export type UnmergedWorkbookSheet = {
  name: string
  contentHash: string
  grid: StoredSheetGrid
  serializedGrid: string
}

type GridEntry = { value: StoredCellValue; own: boolean }

function blank(value: unknown): boolean {
  return value == null || (typeof value === 'string' && value.trim() === '')
}

function sha256Text(value: string): string {
  return new Bun.CryptoHasher('sha256').update(value).digest('hex')
}

function toStoredValue(value: unknown): StoredCellValue | null {
  if (blank(value)) return null
  if (value instanceof Date && !Number.isNaN(value.getTime())) {
    const { year, month, day } = zonedDateParts(value, 'Europe/Paris')
    return `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`
  }
  if (typeof value === 'number' || typeof value === 'boolean') return value
  return String(value)
}

function readWorkbook(bytes: Uint8Array, filename?: string): XLSX.WorkBook {
  try {
    return XLSX.read(bytes, { type: 'array', cellDates: true })
  } catch {
    const prefix = filename ? `${filename} : ` : ''
    throw new KnowledgeUploadError(
      'invalid_spreadsheet',
      `${prefix}Le classeur ne peut pas être lu.`
    )
  }
}

function setCell(
  rows: Map<number, Map<number, GridEntry>>,
  rowNumber: number,
  col: number,
  entry: GridEntry
): void {
  let row = rows.get(rowNumber)
  if (!row) {
    row = new Map()
    rows.set(rowNumber, row)
  }
  row.set(col, entry)
}

const MAX_UNMERGED_CELLS = 500_000

function unmergeSheet(sheet: XLSX.WorkSheet, name: string): StoredSheetGrid {
  const rows = new Map<number, Map<number, GridEntry>>()
  for (const key of Object.keys(sheet)) {
    if (key.startsWith('!')) continue
    const cell = sheet[key] as XLSX.CellObject | undefined
    const value = cell ? toStoredValue(cell.v) : null
    if (value === null) continue
    const { r, c } = XLSX.utils.decode_cell(key)
    setCell(rows, r + 1, c, { value, own: true })
  }

  let expandedMergeCells = 0
  for (const merge of sheet['!merges'] ?? []) {
    const origin = rows.get(merge.s.r + 1)?.get(merge.s.c)?.value
    if (origin === undefined) continue
    const span = (merge.e.r - merge.s.r + 1) * (merge.e.c - merge.s.c + 1)
    if (span <= 0 || expandedMergeCells + span > MAX_UNMERGED_CELLS) {
      throw new Error(
        `La feuille « ${name} » contient une fusion de cellules trop volumineuse (> ${MAX_UNMERGED_CELLS} cellules).`
      )
    }
    expandedMergeCells += span
    for (let r = merge.s.r; r <= merge.e.r; r++) {
      for (let c = merge.s.c; c <= merge.e.c; c++) {
        setCell(rows, r + 1, c, { value: origin, own: c === merge.s.c })
      }
    }
  }

  if (rows.size === 0) {
    return {
      name,
      totalRows: 0,
      contentHash: sha256Text('[]'),
      columnStats: [],
      rows: []
    }
  }

  let totalRows = 0
  const statsByExcelCol = new Map<number, { lastNonEmptyRow: number; lastOwnRow: number }>()
  const hashEntries: Array<[number, number, StoredCellValue]> = []

  for (const [rowNumber, row] of rows) {
    if (rowNumber > totalRows) totalRows = rowNumber
    for (const [col, entry] of row) {
      const current = statsByExcelCol.get(col)
      if (!current) {
        statsByExcelCol.set(col, {
          lastNonEmptyRow: rowNumber,
          lastOwnRow: entry.own ? rowNumber : 0
        })
      } else {
        if (rowNumber > current.lastNonEmptyRow) current.lastNonEmptyRow = rowNumber
        if (entry.own && rowNumber > current.lastOwnRow) current.lastOwnRow = rowNumber
      }
      hashEntries.push([rowNumber, col, entry.value])
    }
  }

  hashEntries.sort((left, right) => left[0] - right[0] || left[1] - right[1])
  const excelCols = [...statsByExcelCol.keys()].toSorted((a, b) => a - b)
  const excelColToIndex = new Map(excelCols.map((excelCol, index) => [excelCol, index]))
  const columnStats: WorkbookColumnStats[] = excelCols.map((excelCol, colIndex) => {
    const stat = statsByExcelCol.get(excelCol)!
    return {
      colIndex,
      colLetter: XLSX.utils.encode_col(excelCol),
      lastNonEmptyRow: stat.lastNonEmptyRow,
      lastOwnRow: stat.lastOwnRow
    }
  })

  const rowNumbers = [...rows.keys()].toSorted((a, b) => a - b)
  const storedRows: StoredSheetGrid['rows'] = rowNumbers.map((rowNumber) => {
    const row = rows.get(rowNumber)!
    const entries: StoredCellEntry[] = [...row.entries()]
      .toSorted((a, b) => a[0] - b[0])
      .map(([excelCol, entry]) => {
        const colIndex = excelColToIndex.get(excelCol)!
        return entry.own ? [colIndex, entry.value] : [colIndex, entry.value, 0]
      })
    return [rowNumber, entries]
  })

  return {
    name,
    totalRows,
    contentHash: sha256Text(JSON.stringify(hashEntries)),
    columnStats,
    rows: storedRows
  }
}

function buildRowMap(grid: StoredSheetGrid): Map<number, Map<number, GridEntry>> {
  const map = new Map<number, Map<number, GridEntry>>()
  for (const [rowNumber, entries] of grid.rows) {
    const row = new Map<number, GridEntry>()
    for (const entry of entries) {
      row.set(entry[0], { value: entry[1], own: entry[2] !== 0 })
    }
    map.set(rowNumber, row)
  }
  return map
}

function inspectRowCells(
  columnCount: number,
  row: Map<number, GridEntry> | undefined
): WorkbookInspectCell[] {
  return Array.from({ length: columnCount }, (_, colIndex) => {
    const entry = row?.get(colIndex)
    return entry ? { value: String(entry.value), own: entry.own } : { value: null, own: false }
  })
}

function deserializeStoredSheetGrid(serialized: string): StoredSheetGrid {
  return JSON.parse(serialized) as StoredSheetGrid
}

export function unmergeWorkbook(bytes: Uint8Array, filename?: string): UnmergedWorkbookSheet[] {
  const workbook = readWorkbook(bytes, filename)
  const sheets: UnmergedWorkbookSheet[] = []
  for (const name of workbook.SheetNames) {
    const sheet = workbook.Sheets[name]
    if (!sheet) continue
    const grid = unmergeSheet(sheet, name)
    if (grid.totalRows === 0) continue
    sheets.push({
      name: grid.name,
      contentHash: grid.contentHash,
      grid,
      serializedGrid: JSON.stringify(grid)
    })
  }
  if (sheets.length === 0) {
    const prefix = filename ? `${filename} : ` : ''
    throw new KnowledgeUploadError(
      'empty_workbook',
      `${prefix}Le classeur ne contient aucun tableau.`
    )
  }
  return sheets
}

export function previewStoredSheetGrid(
  serialized: string,
  options: { maxRows?: number } = {}
): WorkbookInspectSheet {
  const grid = deserializeStoredSheetGrid(serialized)
  const maxRows = Math.max(1, Math.min(options.maxRows ?? DEFAULT_INSPECT_MAX_ROWS, 500))
  const rowMap = buildRowMap(grid)
  const limit = Math.min(grid.totalRows, maxRows)
  const rows: WorkbookInspectRow[] = []
  for (let rowNumber = 1; rowNumber <= limit; rowNumber++) {
    rows.push({
      rowNumber,
      cells: inspectRowCells(grid.columnStats.length, rowMap.get(rowNumber))
    })
  }
  return {
    name: grid.name,
    totalRows: grid.totalRows,
    rows,
    columnStats: grid.columnStats
  }
}

export function detectHeaderRowFromGrid(
  grid: StoredSheetGrid,
  maxScanRows = AUTO_DETECT_MAX_ROWS
): number | null {
  const rowMap = buildRowMap(grid)
  const limit = Math.min(grid.totalRows, maxScanRows)
  for (let rowNumber = 1; rowNumber <= limit; rowNumber++) {
    const cells = inspectRowCells(grid.columnStats.length, rowMap.get(rowNumber))
    if (validateSpreadsheetHeaders(cells, grid.columnStats, rowNumber).ok) {
      return rowNumber
    }
  }
  return null
}

export function parseStoredSheetGrid(
  source: string | StoredSheetGrid,
  headerRow: number,
  filename?: string
): ParsedSheet {
  const grid = typeof source === 'string' ? deserializeStoredSheetGrid(source) : source
  const prefix = filename ? `${filename} · ` : ''
  if (!Number.isInteger(headerRow) || headerRow < 1 || headerRow > grid.totalRows) {
    throw new KnowledgeUploadError(
      'missing_spreadsheet_header',
      `${prefix}Onglet « ${grid.name} » (ligne ${headerRow}) : la ligne d’en-tête doit être comprise entre 1 et ${grid.totalRows}.`
    )
  }

  const rowMap = buildRowMap(grid)
  const headerCells = inspectRowCells(grid.columnStats.length, rowMap.get(headerRow))
  const validation = validateSpreadsheetHeaders(headerCells, grid.columnStats, headerRow)
  if (!validation.ok) {
    throw new KnowledgeUploadError(
      validation.code,
      `${prefix}Onglet « ${grid.name} » (ligne ${headerRow}) : ${validation.message}`
    )
  }

  const headerHash = sha256Text(
    JSON.stringify(validation.columns.map((column) => [column.colLetter, column.name]))
  )

  const rows: Array<Record<string, unknown>> = []
  for (const [rowNumber] of grid.rows) {
    if (rowNumber <= headerRow) continue
    const row = rowMap.get(rowNumber)!
    const values = validation.columns.map((column) => row.get(column.colIndex)?.value ?? null)
    if (values.every(blank)) continue
    rows.push(
      Object.fromEntries(
        validation.columns.map((column, index) => [
          column.name,
          normalizeSheetValue(values[index], column.name)
        ])
      )
    )
  }

  return {
    name: grid.name,
    headerRow,
    headerHash,
    contentHash: grid.contentHash,
    columns: validation.columns.map((column) => column.name),
    rows
  }
}

const MAX_ZIP_ENTRIES = 200
const MAX_ZIP_UNCOMPRESSED_BYTES = 256 * 1024 * 1024

export async function extractZipEntries(
  bytes: Uint8Array,
  filename?: string
): Promise<Array<{ name: string; bytes: Uint8Array }>> {
  const prefix = filename ? `${filename} : ` : ''
  let files: Map<string, File>
  try {
    files = await new Bun.Archive(bytes).files()
  } catch {
    throw new KnowledgeUploadError('invalid_file', `${prefix}L’archive ZIP ne peut pas être lue.`)
  }

  const rawEntries: Array<{ path: string; bytes: Uint8Array }> = []
  let totalBytes = 0
  for (const [rawPath, file] of files) {
    if (rawPath.endsWith('/')) continue
    const normalized = rawPath.replace(/\\/g, '/').replace(/^\/+/u, '')
    if (!normalized || normalized.startsWith('__MACOSX/')) continue
    const leaf = normalized.split('/').at(-1) ?? ''
    if (!leaf || leaf.startsWith('.')) continue
    if (rawEntries.length >= MAX_ZIP_ENTRIES) {
      throw new KnowledgeUploadError(
        'invalid_file',
        `${prefix}L’archive ZIP dépasse la limite de ${MAX_ZIP_ENTRIES} fichiers.`
      )
    }
    if (
      file.size > MAX_ZIP_UNCOMPRESSED_BYTES ||
      totalBytes + file.size > MAX_ZIP_UNCOMPRESSED_BYTES
    ) {
      throw new KnowledgeUploadError(
        'invalid_file',
        `${prefix}L’archive ZIP dépasse la taille décompressée maximale autorisée.`
      )
    }
    const entryBytes = await file.bytes()
    totalBytes += entryBytes.byteLength
    if (totalBytes > MAX_ZIP_UNCOMPRESSED_BYTES) {
      throw new KnowledgeUploadError(
        'invalid_file',
        `${prefix}L’archive ZIP dépasse la taille décompressée maximale autorisée.`
      )
    }
    rawEntries.push({ path: normalized, bytes: entryBytes })
  }

  if (rawEntries.length === 0) {
    throw new KnowledgeUploadError('invalid_file', `${prefix}L’archive ZIP est vide.`)
  }

  const topSegments = new Set(
    rawEntries.map((entry) => (entry.path.includes('/') ? entry.path.split('/')[0]! : ''))
  )
  const wrapper = topSegments.size === 1 && !topSegments.has('') ? `${[...topSegments][0]!}/` : null

  return rawEntries.map((entry) => {
    const relative = wrapper ? entry.path.slice(wrapper.length) : entry.path
    if (!relative || relative.includes('/') || relative === '..' || relative === '.') {
      const filePrefix = filename ? `${filename} : ` : ''
      throw new KnowledgeUploadError(
        'invalid_file',
        `${filePrefix}Sous-dossier non pris en charge dans l’archive : ${entry.path}`
      )
    }
    return { name: relative.normalize('NFC'), bytes: entry.bytes }
  })
}

async function markdownDocument(fileType: 'md' | 'docx', bytes: Uint8Array): Promise<string> {
  if (fileType === 'md') {
    let text: string
    try {
      text = new TextDecoder('utf-8', { fatal: true }).decode(bytes)
    } catch {
      throw new KnowledgeUploadError('invalid_file', 'Le fichier n’est pas encodé en UTF-8.')
    }
    return formatMarkdown(text)
  }
  let html: string
  try {
    html = (await mammoth.convertToHtml({ buffer: Buffer.from(bytes) })).value.replace(
      /<img[^>]*\/?>/g,
      ''
    )
  } catch {
    throw new KnowledgeUploadError('invalid_file', 'Le document Word ne peut pas être lu.')
  }
  return formatMarkdown(turndown.turndown(html))
}

export async function parseKnowledgeUpload(
  fileType: 'csv' | 'md' | 'docx',
  bytes: Uint8Array
): Promise<ParsedUpload> {
  if (fileType === 'csv') {
    let text: string
    try {
      text = new TextDecoder('utf-8', { fatal: true }).decode(bytes)
    } catch {
      throw new KnowledgeCsvError('invalid_csv', 'Le fichier n’est pas encodé en UTF-8.')
    }
    return { kind: 'table', table: parseKnowledgeCsv(text) }
  }
  return {
    kind: 'document',
    markdown: await markdownDocument(fileType, bytes)
  }
}
