import * as fs from 'node:fs'
import { Readable } from 'node:stream'

import * as XLSX from 'xlsx'
import * as cpexcel from 'xlsx/dist/cpexcel.full.mjs'

import { normalize_knowledge_name } from '../../../shared/knowledge'
import { zonedDateParts } from '../../../shared/zoned-date'
import type { DataRow } from './sqlite-table-import'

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

export const is_keep_as_text_column = (column_key: string): boolean => {
  const normalized = normalize_knowledge_name(column_key)
  return (
    normalized.startsWith('id_') ||
    normalized.startsWith('ids_') ||
    KEEP_AS_TEXT_COLUMNS.has(normalized)
  )
}

const cellText = (value: unknown): string => {
  if (typeof value === 'string') return value
  if (typeof value === 'number' || typeof value === 'boolean' || typeof value === 'bigint') {
    return String(value)
  }
  return ''
}

export const stringify_identifier = (value: unknown): string | null => {
  if (value === null || value === undefined) return null
  const identifier = cellText(value).trim()
  return identifier === '' ? null : identifier
}

const normalize_sheet_key = (key: string): string => normalize_knowledge_name(key)

/**
 * Minimal Excel/JS cell bridge for non-core UI spreadsheets:
 * - Identifier columns stay `TEXT` via `stringify_identifier`
 * - JS `Date` instances format as `YYYY-MM-DD` (Europe/Paris)
 * - Blank strings become `null`
 * - All other values pass through verbatim.
 */
export const normalize_sheet_value = (value: unknown, column_key?: string): unknown => {
  if (column_key && is_keep_as_text_column(column_key)) {
    return stringify_identifier(value)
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
  constructor(
    readonly code:
      | 'invalid_csv_separator'
      | 'invalid_csv_header'
      | 'duplicate_csv_header'
      | 'missing_csv_header'
      | 'invalid_csv',
    message: string
  ) {
    super(message)
    this.name = 'KnowledgeCsvError'
  }
}

export type ParsedTable = { columns: string[]; rows: DataRow[] }

export const parseKnowledgeCsv = (text: string): ParsedTable => {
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

  const columns = rawHeaders.map(normalize_sheet_key)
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
        columns.map((column, index) => [column, normalize_sheet_value(cells[index], column)])
      )
    ]
  })

  return { columns, rows }
}
