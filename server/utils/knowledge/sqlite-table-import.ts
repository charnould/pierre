import { Database } from 'bun:sqlite'

import { isHierarchyColumn, normalizeHierarchyValue } from '../../../shared/hierarchy'
import { normalize_knowledge_name } from '../../../shared/knowledge'
import { insert_activity_row } from '../activities/rows'
import { insert_contacts_from_rows } from '../contacts'
import { ensure_datastore_ledger_indexes } from '../datastore-indexes'
import {
  COMMUNES_TABLE,
  import_communes_table,
  is_code_postal_column,
  is_keep_as_text_column,
  normalize_code_postal,
  stringify_identifier
} from './zipcodes'

/** One tabular cell map. Objects exist only while a table is being created. */
export type DataRow = Record<string, unknown>

const quote_identifier = (identifier: string): string => `"${identifier.replaceAll('"', '""')}"`

/**
 * Returns a non-empty, unique SQLite identifier for each input key.
 */
const build_unique_sql_identifiers = (keys: string[]): string[] => {
  const seen = new Map<string, number>()

  return keys.map((key) => {
    const base_identifier = normalize_knowledge_name(key) || 'column'
    const occurrence = seen.get(base_identifier) ?? 0
    seen.set(base_identifier, occurrence + 1)
    return occurrence === 0 ? base_identifier : `${base_identifier}_${occurrence + 1}`
  })
}

const table_exists = (db: Database, table: string): boolean =>
  db
    .query<{ n: number }, [string]>(
      `SELECT COUNT(*) AS n FROM sqlite_master WHERE type = 'table' AND name = ?`
    )
    .get(table)!.n === 1

const existing_reclamations = (db: Database, table: string): Map<string, DataRow> => {
  if (table !== 'reclamations' || !table_exists(db, table)) return new Map()
  const columns = db
    .query<{ name: string }, []>(`PRAGMA table_info(${quote_identifier(table)})`)
    .all()
    .map((column) => column.name)
  if (!columns.includes('id_reclamation')) return new Map()
  return new Map(
    db
      .query<DataRow, []>(`SELECT * FROM ${quote_identifier(table)}`)
      .all()
      .flatMap((row) => {
        const id = row['id_reclamation']
        return typeof id === 'string' && id ? [[id, row] as const] : []
      })
  )
}

const HISTORIZED_RECLAMATION_FIELDS = [
  'dernier_evenement_le',
  'dernier_evenement_type',
  'dernier_evenement_contenu',
  'unite_organisationnelle_en_charge_hierarchie'
] as const

const emit_reclamation_changes = (
  db: Database,
  previous: ReadonlyMap<string, DataRow>,
  rows: readonly DataRow[]
): void => {
  if (previous.size === 0 || !table_exists(db, 'activites')) return
  const now = new Date().toISOString()
  for (const row of rows) {
    const id = row['id_reclamation']
    if (typeof id !== 'string' || !id) continue
    const before = previous.get(id)
    if (!before) continue
    for (const field of HISTORIZED_RECLAMATION_FIELDS) {
      if (Object.is(before[field], row[field])) continue
      const beforeValue =
        before[field] == null ||
        typeof before[field] === 'string' ||
        typeof before[field] === 'number' ||
        typeof before[field] === 'boolean'
          ? (before[field] as string | number | boolean | null)
          : String(before[field])
      const afterValue =
        row[field] == null ||
        typeof row[field] === 'string' ||
        typeof row[field] === 'number' ||
        typeof row[field] === 'boolean'
          ? (row[field] as string | number | boolean | null)
          : String(row[field])
      insert_activity_row(db, {
        date_creation: now,
        rattachement: `tickets:${id}`,
        auteur: 'system:import.hlm',
        facets: {
          id_client: typeof row['id_client'] === 'string' ? row['id_client'] : null,
          id_locataire: typeof row['id_locataire'] === 'string' ? row['id_locataire'] : null,
          id_lot: typeof row['id_lot'] === 'string' ? row['id_lot'] : null
        },
        type: 'ticket.field_changed',
        mentions: [],
        contenu: JSON.stringify({
          version: 1,
          field,
          before: beforeValue,
          after: afterValue
        })
      })
    }
  }
}

/**
 * Atomically replaces a table with the supplied rows.
 *
 * The requested table replacement itself is synchronous, preserving immediate
 * SQLite errors for existing consumers. Callers importing a `code_postal` column
 * must await the returned promise, which resolves only after the postal reference
 * has also been rebuilt.
 */
export const import_rows = (
  db: Database,
  table_name: string,
  rows: DataRow[],
  options: {
    columns?: string[]
    restrictToColumns?: boolean
    transaction?: boolean
    refreshPostalReference?: boolean
  } = {}
): Promise<void> => {
  const key_set = new Set<string>(options.columns ?? [])
  if (!options.restrictToColumns) {
    for (const row of rows) {
      for (const key in row) key_set.add(key)
    }
  }
  const keys: string[] = []
  for (const key of key_set) {
    if (!key.startsWith('__empty')) keys.push(key)
  }
  if (keys.length === 0) return Promise.resolve()

  const table = normalize_knowledge_name(table_name)
  if (!table) throw new Error('Invalid table name')
  const quoted_table = quote_identifier(table)
  const staging = `${table}__import_${Bun.randomUUIDv7().replaceAll('-', '')}`
  const quoted_staging = quote_identifier(staging)
  const sanitized_keys = build_unique_sql_identifiers(keys)
  const quoted_keys = sanitized_keys.map(quote_identifier)
  const colCount = keys.length
  const rowCount = rows.length

  // Pre-classify column converters once instead of per-cell.
  const converters = sanitized_keys.map((column) => {
    if (isHierarchyColumn(column)) return normalizeHierarchyValue
    if (is_code_postal_column(column)) return normalize_code_postal
    if (is_keep_as_text_column(column)) return stringify_identifier
    return (value: unknown): string | number | null => {
      if (value == null) return null
      return typeof value === 'number' ? value : String(value)
    }
  })
  const keepText = sanitized_keys.map((column) => is_keep_as_text_column(column))
  const hasNonNull = new Uint8Array(colCount)
  const allNumbers = new Uint8Array(colCount)
  allNumbers.fill(1)

  const flat = Array.from<string | number | null>({ length: rowCount * colCount })
  for (let r = 0; r < rowCount; r++) {
    const row = rows[r]!
    const base = r * colCount
    for (let c = 0; c < colCount; c++) {
      const value = converters[c]!(row[keys[c]!])
      flat[base + c] = value
      if (value != null) {
        hasNonNull[c] = 1
        if (typeof value !== 'number') allNumbers[c] = 0
      }
    }
  }

  const col_types = sanitized_keys.map((_, c) =>
    !keepText[c] && hasNonNull[c] === 1 && allNumbers[c] === 1 ? 'INTEGER' : 'TEXT'
  )
  const col_defs = quoted_keys.map((key, index) => `${key} ${col_types[index]}`).join(', ')
  const placeholders = sanitized_keys.map(() => '?').join(', ')

  const replace_table = () => {
    const previous = existing_reclamations(db, table)
    const hasContacts = table_exists(db, 'contacts')
    db.run(`CREATE TABLE ${quoted_staging} (${col_defs})`)
    const insert = db.prepare(
      `INSERT INTO ${quoted_staging} (${quoted_keys.join(', ')}) VALUES (${placeholders})`
    )
    const params = Array.from<string | number | null>({ length: colCount })
    for (let r = 0; r < rowCount; r++) {
      const base = r * colCount
      for (let c = 0; c < colCount; c++) params[c] = flat[base + c] ?? null
      insert.run(...params)
    }
    db.run(`DROP TABLE IF EXISTS ${quoted_table}`)
    db.run(`ALTER TABLE ${quoted_staging} RENAME TO ${quoted_table}`)
    if (table === 'reclamations' && sanitized_keys.includes('id_reclamation')) {
      db.run('CREATE UNIQUE INDEX idx_reclamations_id_reclamation ON reclamations(id_reclamation)')
    }
    if (table === 'comptes' || table === 'baux' || table === 'patrimoine') {
      ensure_datastore_ledger_indexes(db)
    }
    if (hasContacts || previous.size > 0) {
      const stored_rows = Array.from<DataRow>({ length: rowCount })
      for (let r = 0; r < rowCount; r++) {
        const base = r * colCount
        const obj: DataRow = {}
        for (let c = 0; c < colCount; c++) obj[sanitized_keys[c]!] = flat[base + c]
        stored_rows[r] = obj
      }
      if (hasContacts) insert_contacts_from_rows(db, stored_rows)
      if (previous.size > 0) emit_reclamation_changes(db, previous, stored_rows)
    }
  }
  if (options.transaction === false) replace_table()
  else db.transaction(replace_table).immediate()

  if (
    options.refreshPostalReference !== false &&
    table !== COMMUNES_TABLE &&
    sanitized_keys.includes('code_insee')
  ) {
    return import_communes_table(db).then(() => {})
  }
  return Promise.resolve()
}
