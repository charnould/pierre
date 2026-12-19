import { Database } from 'bun:sqlite'

import { normalize_knowledge_name } from '../../../shared/knowledge'
import { is_keep_as_text_column, stringify_identifier } from './ingest-files'

/** One tabular cell map for non-core tables (Excel sheets, annex CSVs, intakes). */
export type DataRow = Record<string, unknown>

const quote_identifier = (identifier: string): string => `"${identifier.replaceAll('"', '""')}"`

const build_unique_sql_identifiers = (keys: string[]): string[] => {
  const seen = new Map<string, number>()
  return keys.map((key) => {
    const base_identifier = normalize_knowledge_name(key) || 'column'
    const occurrence = seen.get(base_identifier) ?? 0
    seen.set(base_identifier, occurrence + 1)
    return occurrence === 0 ? base_identifier : `${base_identifier}_${occurrence + 1}`
  })
}

/**
 * Atomically replaces a non-core table (Excel sheet, annex CSV, or intake) with the supplied rows.
 * Core Data HLM tables use streaming `core-import.ts` instead.
 */
export const import_rows = (
  db: Database,
  table_name: string,
  rows: DataRow[],
  options: {
    columns?: string[]
    restrictToColumns?: boolean
    transaction?: boolean
  } = {}
): Promise<void> => {
  const key_set = new Set<string>(options.columns ?? [])
  if (!options.restrictToColumns) {
    for (const row of rows) {
      for (const key in row) key_set.add(key)
    }
  }
  const keys = [...key_set].filter((key) => !key.startsWith('__empty'))
  if (keys.length === 0) return Promise.resolve()

  const table = normalize_knowledge_name(table_name)
  if (!table) throw new Error('Invalid table name')

  const sanitized_keys = build_unique_sql_identifiers(keys)
  const colCount = keys.length
  const rowCount = rows.length

  const keepText = sanitized_keys.map(
    (column) => is_keep_as_text_column(column) || column.endsWith('_le')
  )
  const hasNonNull = new Uint8Array(colCount)
  const allNumbers = new Uint8Array(colCount).fill(1)
  const allIntegers = new Uint8Array(colCount).fill(1)

  const flat = Array.from<string | number | null>({ length: rowCount * colCount })
  for (let r = 0; r < rowCount; r++) {
    const row = rows[r]!
    const base = r * colCount
    for (let c = 0; c < colCount; c++) {
      const raw = row[keys[c]!]
      const value = keepText[c]
        ? stringify_identifier(raw)
        : raw == null || raw === ''
          ? null
          : typeof raw === 'number'
            ? raw
            : typeof raw === 'string'
              ? raw
              : typeof raw === 'boolean' || typeof raw === 'bigint'
                ? String(raw)
                : JSON.stringify(raw)
      flat[base + c] = value
      if (value != null) {
        hasNonNull[c] = 1
        if (typeof value !== 'number') {
          allNumbers[c] = 0
          allIntegers[c] = 0
        } else if (!Number.isInteger(value)) {
          allIntegers[c] = 0
        }
      }
    }
  }

  const col_types = sanitized_keys.map((_, c) =>
    !keepText[c] && hasNonNull[c] === 1 && allNumbers[c] === 1
      ? allIntegers[c] === 1
        ? 'INTEGER'
        : 'REAL'
      : 'TEXT'
  )
  const quoted_table = quote_identifier(table)
  const staging = `${table}__import_${Bun.randomUUIDv7().replaceAll('-', '')}`
  const quoted_staging = quote_identifier(staging)
  const quoted_keys = sanitized_keys.map(quote_identifier)
  const col_defs = quoted_keys.map((key, index) => `${key} ${col_types[index]}`).join(', ')
  const placeholders = sanitized_keys.map(() => '?').join(', ')

  const replace_table = () => {
    db.run(`CREATE TABLE ${quoted_staging} (${col_defs})`)
    const insert = db.prepare(
      `INSERT INTO ${quoted_staging} (${quoted_keys.join(', ')}) VALUES (${placeholders})`
    )
    try {
      const params = Array.from<string | number | null>({ length: colCount })
      for (let r = 0; r < rowCount; r++) {
        const base = r * colCount
        for (let c = 0; c < colCount; c++) params[c] = flat[base + c] ?? null
        insert.run(...params)
      }
    } finally {
      insert.finalize()
    }
    db.run(`DROP TABLE IF EXISTS ${quoted_table}`)
    db.run(`ALTER TABLE ${quoted_staging} RENAME TO ${quoted_table}`)
  }

  if (options.transaction === false) replace_table()
  else db.transaction(replace_table).immediate()
  return Promise.resolve()
}
