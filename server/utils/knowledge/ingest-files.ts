import * as fs from 'node:fs'
import { Readable } from 'node:stream'

import * as XLSX from 'xlsx'
import * as cpexcel from 'xlsx/dist/cpexcel.full.mjs'

import { normalizeKnowledgeName } from '../../../shared/knowledge'
import { zonedDateParts } from '../../../shared/zoned-date'

/** One tabular cell map for non-core tables (Excel sheets, annex CSVs, intakes). */
export type DataRow = Record<string, unknown>

const TIMEZONE = 'Europe/Paris'

XLSX.set_fs(fs)
XLSX.set_cptable(cpexcel)
XLSX.stream.set_readable(Readable)

const KEEP_AS_TEXT_COLUMNS = new Set([
  'code_postal',
  'code_commune_insee',
  'code_departement',
  'siren_prestataire',
  'numero_allocataire_caf',
  'numero_demande_sne'
])

export function isKeepAsTextColumn(columnKey: string): boolean {
  const normalized = normalizeKnowledgeName(columnKey)
  return (
    normalized.startsWith('id_') ||
    normalized.startsWith('ids_') ||
    KEEP_AS_TEXT_COLUMNS.has(normalized)
  )
}

function cellText(value: unknown): string {
  if (typeof value === 'string') return value
  if (typeof value === 'number' || typeof value === 'boolean' || typeof value === 'bigint') {
    return String(value)
  }
  return ''
}

export function stringifyIdentifier(value: unknown): string | null {
  if (value === null || value === undefined) return null
  const identifier = cellText(value).trim()
  return identifier === '' ? null : identifier
}

function normalizeSheetKey(key: string): string {
  return normalizeKnowledgeName(key)
}

/**
 * Minimal Excel/JS cell bridge for non-core UI spreadsheets:
 * - Identifier columns stay `TEXT` via `stringify_identifier`
 * - JS `Date` instances format as `YYYY-MM-DD` (Europe/Paris)
 * - Blank strings become `null`
 * - All other values pass through verbatim.
 */
export function normalizeSheetValue(value: unknown, columnKey?: string): unknown {
  if (columnKey && isKeepAsTextColumn(columnKey)) {
    return stringifyIdentifier(value)
  }
  if (value instanceof Date) {
    const { year, month, day } = zonedDateParts(value, TIMEZONE)
    return `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`
  }
  if (typeof value === 'string') {
    return value.trim() === '' ? null : value
  }
  return value
}

export class KnowledgeCsvError extends Error {
  readonly code:
    | 'invalid_csv_separator'
    | 'invalid_csv_header'
    | 'duplicate_csv_header'
    | 'missing_csv_header'
    | 'invalid_csv'

  constructor(
    code:
      | 'invalid_csv_separator'
      | 'invalid_csv_header'
      | 'duplicate_csv_header'
      | 'missing_csv_header'
      | 'invalid_csv',
    message: string
  ) {
    super(message)
    this.code = code
    this.name = 'KnowledgeCsvError'
  }
}

export type ParsedTable = { columns: string[]; rows: DataRow[] }

export function parseKnowledgeCsv(text: string): ParsedTable {
  if (text.startsWith('\uFEFF')) text = text.slice(1)

  let workbook: XLSX.WorkBook
  try {
    workbook = XLSX.read(text, { type: 'string', FS: ';', raw: true })
  } catch {
    throw new KnowledgeCsvError('invalid_csv', 'Le CSV ne peut pas être lu.')
  }
  const sheetName = workbook.SheetNames[0]
  const sheet = sheetName ? workbook.Sheets[sheetName] : undefined
  if (!sheet) throw new KnowledgeCsvError('missing_csv_header', 'Le CSV est vide.')

  const matrix = XLSX.utils.sheet_to_json<unknown[]>(sheet, {
    header: 1,
    raw: true,
    defval: null,
    blankrows: false
  })
  const headerRow = matrix[0]
  if (!headerRow || headerRow.length === 0) {
    throw new KnowledgeCsvError('missing_csv_header', 'Le CSV est vide.')
  }

  const rawHeaders = headerRow.map((cell) => cellText(cell))
  if (rawHeaders.length === 1 && rawHeaders[0]!.includes(',')) {
    throw new KnowledgeCsvError('invalid_csv_separator', 'Le séparateur CSV doit être « ; ».')
  }

  const columns = rawHeaders.map(normalizeSheetKey)
  if (columns.some((column) => !column)) {
    throw new KnowledgeCsvError('invalid_csv_header', 'Chaque colonne doit avoir un nom.')
  }
  if (new Set(columns).size !== columns.length) {
    throw new KnowledgeCsvError(
      'duplicate_csv_header',
      'Les noms de colonnes doivent être uniques.'
    )
  }

  const rows = matrix.slice(1).flatMap((record) => {
    const cells = columns.map((_, index) => record[index] ?? null)
    if (cells.every((cell) => cell === null || cellText(cell).trim() === '')) return []
    return [
      Object.fromEntries(
        columns.map((column, index) => [column, normalizeSheetValue(cells[index], column)])
      )
    ]
  })

  return { columns, rows }
}
