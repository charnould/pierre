import { type Database } from 'bun:sqlite'

import { coreDataContractForTable } from './core-data'
import { HIERARCHY_CONVENTION, isHierarchyColumn } from './hierarchy'
import { isPiiColumn } from './pii'

const DISCRETE_THRESHOLD = 30
const MAX_DISCRETE_LENGTH = 40
const HIERARCHY_VALUES_LIMIT = 20
const MAX_HIERARCHY_LENGTH = 80
const JSON_ARRAY_SAMPLE_LIMIT = 24
const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}(?:T\d{2}:\d{2}:\d{2})?$/u

type TableRow = { name: string }
type ColRow = { name: string; type: string; pk: number }
type FkRow = { from: string; table: string; to: string }
type TableStats = Record<string, string | number | null>

export type SqliteReadmeOptions = {
  tableDescriptions?: ReadonlyMap<string, string>
  documentDescriptions?: ReadonlyMap<string, string>
}

function quote(identifier: string): string {
  return `"${identifier.replaceAll('"', '""')}"`
}

function formatIdent(identifier: string): string {
  return /^[a-zA-Z_][a-zA-Z0-9_]*$/u.test(identifier) ? identifier : quote(identifier)
}

function formatLiteral(value: string | number): string {
  return typeof value === 'number' ? String(value) : `'${value.replaceAll("'", "''")}'`
}

function normalizeDescription(text: string): string {
  return text.replaceAll(/core\.([a-z_]+)\.csv/gu, '$1')
}

function queryTableStats(db: Database, table: string, cols: readonly ColRow[]): TableStats {
  const exprs = ['COUNT(*) AS _rows']
  for (let i = 0; i < cols.length; i++) {
    const q = quote(cols[i]!.name)
    exprs.push(`COUNT(${q}) AS n${i}`, `MIN(${q}) AS lo${i}`, `MAX(${q}) AS hi${i}`)
  }
  return db.query<TableStats, []>(`SELECT ${exprs.join(', ')} FROM ${quote(table)}`).get() ?? {}
}

function queryDistinctStrings(
  db: Database,
  table: string,
  column: string,
  limit: number
): string[] | null {
  const values = db
    .query<{ v: string | number }, []>(
      `SELECT DISTINCT ${quote(column)} AS v FROM ${quote(table)} WHERE ${quote(column)} IS NOT NULL LIMIT ${limit + 1}`
    )
    .all()
    .map((row) => String(row.v))
    .toSorted((left, right) => (left < right ? -1 : left > right ? 1 : 0))
  return values.length <= limit ? values : null
}

function isIsoDateColumn(
  db: Database,
  table: string,
  column: string,
  lo: string | number | null,
  hi: string | number | null
): boolean {
  if (typeof lo !== 'string' || typeof hi !== 'string') return false
  if (!ISO_DATE_RE.test(lo) || !ISO_DATE_RE.test(hi)) return false
  const nonDate = db
    .query<{ ok: number }, []>(
      `SELECT 1 AS ok FROM ${quote(table)}
       WHERE ${quote(column)} IS NOT NULL
         AND NOT (
           (${quote(column)} GLOB '????-??-??' AND length(${quote(column)}) = 10)
           OR (${quote(column)} GLOB '????-??-??T??:??:??' AND length(${quote(column)}) = 19)
         )
       LIMIT 1`
    )
    .get()
  return nonDate === null
}

function queryJsonArraySummary(db: Database, table: string, column: string): string | null {
  const sampleType = db
    .query<{ t: string | null }, []>(
      `SELECT CASE WHEN json_valid(${quote(column)}) THEN json_type(${quote(column)}) END AS t
       FROM ${quote(table)}
       WHERE ${quote(column)} IS NOT NULL
       LIMIT 1`
    )
    .get()?.t
  if (sampleType !== 'array') return null

  const atomic = db
    .query<{ v: string | number }, []>(
      `SELECT DISTINCT j.value AS v
       FROM ${quote(table)}, json_each(${quote(column)}) j
       WHERE ${quote(column)} IS NOT NULL AND j.value IS NOT NULL
       LIMIT ${JSON_ARRAY_SAMPLE_LIMIT + 1}`
    )
    .all()
    .map((row) => String(row.v))
    .toSorted((left, right) => (left < right ? -1 : left > right ? 1 : 0))
  return atomic.length <= JSON_ARRAY_SAMPLE_LIMIT
    ? `json_array [${atomic.map(formatLiteral).join(', ')}]`
    : 'json_array'
}

function formatRange(lo: string | number | null, hi: string | number | null): string | null {
  if (lo == null || hi == null) return null
  return lo === hi ? String(lo) : `${lo}..${hi}`
}

/** Builds a compact annotated SQLite DDL card from the live database schema and data. */
export function buildSqliteReadme(db: Database, options?: SqliteReadmeOptions): string | null {
  const tables = db
    .query<TableRow, []>(
      `SELECT name FROM sqlite_master
       WHERE type = 'table'
         AND name NOT LIKE 'sqlite_%'
         AND name NOT LIKE '%_config' AND name NOT LIKE '%_content'
         AND name NOT LIKE '%_data' AND name NOT LIKE '%_docsize' AND name NOT LIKE '%_idx'
         AND name NOT IN ('_readme', '_sources', '_build', '_core_meta', 'documents')
       ORDER BY name`
    )
    .all()
    .map((row) => row.name)

  const hasDocuments =
    db
      .query<{ ok: number }, []>(
        `SELECT 1 AS ok FROM sqlite_master WHERE type = 'table' AND name = 'documents' LIMIT 1`
      )
      .get() !== null
  const docCount = hasDocuments
    ? (db.query<{ n: number }, []>('SELECT COUNT(*) AS n FROM documents').get()?.n ?? 0)
    : 0

  if (tables.length === 0 && docCount === 0) return null

  const tableSet = new Set(tables)
  const colsByTable = new Map<string, ColRow[]>()
  const pkByTable = new Map<string, string>()

  for (const table of tables) {
    const cols = db.query<ColRow, []>(`PRAGMA table_info(${quote(table)})`).all()
    colsByTable.set(table, cols)
    const pragmaPks = cols.filter((c) => c.pk > 0)
    if (pragmaPks.length === 1) {
      pkByTable.set(table, pragmaPks[0]!.name)
    } else {
      const contractPk = coreDataContractForTable(table)?.primaryKey
      if (contractPk && cols.some((c) => c.name === contractPk)) {
        pkByTable.set(table, contractPk)
      }
    }
  }

  let hasHierarchy = false
  const blocks: string[] = []

  for (const table of tables) {
    const cols = colsByTable.get(table)!
    if (cols.length === 0) continue

    const contract = coreDataContractForTable(table)
    const stats = queryTableStats(db, table, cols)
    const rows = Number(stats['_rows'] ?? 0)

    const pragmaFks = new Map<string, { table: string; column: string }>()
    for (const fk of db.query<FkRow, []>(`PRAGMA foreign_key_list(${quote(table)})`).all()) {
      if (tableSet.has(fk.table)) {
        pragmaFks.set(fk.from, { table: fk.table, column: fk.to })
      }
    }

    const tableDescription = options?.tableDescriptions?.get(table)?.trim() || contract?.label
    const rowLabel = rows === 1 ? '1 ligne' : `${rows} lignes`
    const header = `-- ${table} (${rowLabel})${tableDescription ? ` — ${tableDescription}` : ''}`
    const colLines: string[] = []

    for (let i = 0; i < cols.length; i++) {
      const col = cols[i]!
      const coreCol = contract?.columnByName.get(col.name)
      const upperType = col.type.trim().toUpperCase() || 'TEXT'
      const nonNull = Number(stats[`n${i}`] ?? 0)
      const lo = stats[`lo${i}`] ?? null
      const hi = stats[`hi${i}`] ?? null
      const isPk = col.pk > 0 || pkByTable.get(table) === col.name
      const notNull = rows > 0 && nonNull === rows

      let fkTarget = pragmaFks.get(col.name)
      if (
        !fkTarget &&
        coreCol?.foreignKey &&
        !coreCol.listKind &&
        tableSet.has(coreCol.foreignKey.table) &&
        pkByTable.get(coreCol.foreignKey.table) === coreCol.foreignKey.column
      ) {
        fkTarget = { table: coreCol.foreignKey.table, column: coreCol.foreignKey.column }
      }

      const ddlParts = [formatIdent(col.name), upperType]
      if (isPk) ddlParts.push('PRIMARY KEY')
      else if (notNull) ddlParts.push('NOT NULL')
      if (fkTarget) {
        ddlParts.push(`REFERENCES ${formatIdent(fkTarget.table)}(${formatIdent(fkTarget.column)})`)
      }

      const notes: string[] = []
      if (rows > 0 && nonNull === 0) {
        notes.push('VIDE')
      } else if (rows > 0 && nonNull < rows) {
        notes.push(`${nonNull}/${rows}`)
      }

      if (nonNull > 0 && !isPiiColumn(col.name) && coreCol?.cleanliness !== 'free_text') {
        if (coreCol?.format === 'hierarchy' || isHierarchyColumn(col.name)) {
          hasHierarchy = true
          const values = queryDistinctStrings(db, table, col.name, HIERARCHY_VALUES_LIMIT)
          if (values && values.every((v) => v.length <= MAX_HIERARCHY_LENGTH)) {
            notes.push(`hiérarchie ' > ' [${values.map(formatLiteral).join(', ')}]`)
          } else {
            notes.push("hiérarchie ' > '")
          }
        } else if (col.name.startsWith('id_')) {
          if (!isPk) {
            const distinct =
              db
                .query<{ n: number }, []>(
                  `SELECT COUNT(DISTINCT ${quote(col.name)}) AS n FROM ${quote(table)} WHERE ${quote(col.name)} IS NOT NULL`
                )
                .get()?.n ?? 0
            if (distinct > 0 && distinct < nonNull) {
              notes.push(`${distinct} distincts`)
            }
          }
        } else if (
          coreCol?.type === 'BOOL' ||
          (upperType === 'INTEGER' && col.name.startsWith('est_'))
        ) {
          const values = queryDistinctStrings(db, table, col.name, 4)
          if (values) notes.push(`[${values.join(', ')}]`)
        } else if (upperType === 'INTEGER' || upperType === 'REAL') {
          const range = formatRange(lo, hi)
          if (range) notes.push(range)
        } else if (coreCol?.type === 'DATE' || coreCol?.type === 'DATETIME') {
          const range = formatRange(lo, hi)
          if (range) notes.push(range)
        } else {
          const jsonSummary = !coreCol ? queryJsonArraySummary(db, table, col.name) : null
          if (jsonSummary) {
            notes.push(jsonSummary)
          } else if (!coreCol && isIsoDateColumn(db, table, col.name, lo, hi)) {
            const range = formatRange(lo, hi)
            if (range) notes.push(range)
          } else {
            const values = queryDistinctStrings(db, table, col.name, DISCRETE_THRESHOLD)
            if (
              values &&
              values.every((v) => v.length <= MAX_DISCRETE_LENGTH && !v.includes('\n'))
            ) {
              notes.push(`[${values.map(formatLiteral).join(', ')}]`)
            }
          }
        }
      }

      if (coreCol?.description) {
        notes.push(normalizeDescription(coreCol.description))
      }

      const comma = i < cols.length - 1 ? ',' : ''
      const comment = notes.length > 0 ? ` -- ${notes.join(' · ')}` : ''
      colLines.push(`  ${ddlParts.join(' ')}${comma}${comment}`)
    }

    blocks.push(`${header}\nCREATE TABLE ${formatIdent(table)} (\n${colLines.join('\n')}\n);`)
  }

  if (docCount > 0) {
    const docLabel = docCount === 1 ? '1 document' : `${docCount} documents`
    const docLines = [
      `-- documents (${docLabel}, FTS5) — Documents complets non découpés, tokenizer unicode61 sans diacritiques`
    ]
    if (docCount <= 50) {
      const filenames = db
        .query<{ filename: string }, []>('SELECT filename FROM documents ORDER BY filename')
        .all()
        .map((row) => row.filename)
      for (const filename of filenames) {
        const description = options?.documentDescriptions?.get(filename)?.trim()
        docLines.push(`--   - ${filename}${description ? ` — ${description}` : ''}`)
      }
    }
    docLines.push(
      'CREATE VIRTUAL TABLE documents USING fts5(content, filename, url);',
      "-- Exemple : SELECT rowid, filename, url, snippet(documents, 0, '[', ']', '...', 20) FROM documents WHERE documents MATCH 'chauffage';"
    )
    blocks.push(docLines.join('\n'))
  }

  const preamble = ['-- Base SQLite en lecture seule']
  if (hasHierarchy) {
    preamble.push(
      `-- Hiérarchies (*_hierarchie) : séparateur ' > ' ; filtre exact : ${HIERARCHY_CONVENTION.exact_segment_filter_sql}`
    )
  }

  return `\`\`\`sql\n${preamble.join('\n')}\n\n${blocks.join('\n\n')}\n\`\`\``
}
