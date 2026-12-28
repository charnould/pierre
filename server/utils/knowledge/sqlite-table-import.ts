import { Database } from 'bun:sqlite'

import { normalizeKnowledgeName } from '../../../shared/knowledge'
import { quoteIdentifier } from '../sql-helpers'
import { type DataRow, isKeepAsTextColumn, stringifyIdentifier } from './ingest-files'

export type { DataRow }

const buildUniqueSqlIdentifiers = (keys: string[]): string[] => {
  const seen = new Map<string, number>()
  return keys.map((key) => {
    const baseIdentifier = normalizeKnowledgeName(key) || 'column'
    const occurrence = seen.get(baseIdentifier) ?? 0
    seen.set(baseIdentifier, occurrence + 1)
    return occurrence === 0 ? baseIdentifier : `${baseIdentifier}_${occurrence + 1}`
  })
}

/**
 * Atomically replaces a non-core table (Excel sheet, annex CSV, or intake) with the supplied rows.
 * Core Data HLM tables use streaming `core-import.ts` instead.
 */
export const importRows = (
  db: Database,
  tableName: string,
  rows: DataRow[],
  options: {
    columns?: string[]
    restrictToColumns?: boolean
    transaction?: boolean
  } = {}
): Promise<void> => {
  const keySet = new Set<string>(options.columns ?? [])
  if (!options.restrictToColumns) {
    for (const row of rows) {
      for (const key in row) keySet.add(key)
    }
  }
  const keys = [...keySet].filter((key) => !key.startsWith('__empty'))
  if (keys.length === 0) return Promise.resolve()

  const table = normalizeKnowledgeName(tableName)
  if (!table) throw new Error('Invalid table name')

  const sanitizedKeys = buildUniqueSqlIdentifiers(keys)
  const colCount = keys.length
  const rowCount = rows.length

  const keepText = sanitizedKeys.map(
    (column) => isKeepAsTextColumn(column) || column.endsWith('_le')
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
        ? stringifyIdentifier(raw)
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

  const colTypes = sanitizedKeys.map((_, c) =>
    !keepText[c] && hasNonNull[c] === 1 && allNumbers[c] === 1
      ? allIntegers[c] === 1
        ? 'INTEGER'
        : 'REAL'
      : 'TEXT'
  )
  const quotedTable = quoteIdentifier(table)
  const staging = `${table}__import_${Bun.randomUUIDv7().replaceAll('-', '')}`
  const quotedStaging = quoteIdentifier(staging)
  const quotedKeys = sanitizedKeys.map(quoteIdentifier)
  const colDefs = quotedKeys.map((key, index) => `${key} ${colTypes[index]}`).join(', ')
  const placeholders = sanitizedKeys.map(() => '?').join(', ')

  const replaceTable = () => {
    db.run(`CREATE TABLE ${quotedStaging} (${colDefs})`)
    const insert = db.prepare(
      `INSERT INTO ${quotedStaging} (${quotedKeys.join(', ')}) VALUES (${placeholders})`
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
    db.run(`DROP TABLE IF EXISTS ${quotedTable}`)
    db.run(`ALTER TABLE ${quotedStaging} RENAME TO ${quotedTable}`)
  }

  if (options.transaction === false) replaceTable()
  else db.transaction(replaceTable).immediate()
  return Promise.resolve()
}
