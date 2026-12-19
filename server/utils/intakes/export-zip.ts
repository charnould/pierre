import { type IntakeInputField, intakeTableName } from '../../../shared/intakes'
import {
  canSeeCollaboratorResource,
  type CollaboratorActor,
  parseMentionsJson
} from '../collaborator-access'
import { openDatastore } from '../datastore-db'
import { IntakesError } from './errors'
import { unpackAllIntakeFiles } from './files'
import { parseColumnTypesJson } from './schemas'
import { getIntakeRowById } from './store'
import { parseIntakeJsonArray, quoteSqlIdent } from './table'

const SYSTEM_EXPORT_COLUMNS = [
  'id',
  'date_creation',
  'rattachement',
  'id_client',
  'id_bail',
  'id_lot'
] as const

const FORMULA_TRIGGER = /^[=+\-@\t\r]/

/** Anti-spreadsheet formula injection + RFC 4180 semicolon CSV escaping. */
export function escapeCsvCell(raw: string): string {
  const safe = FORMULA_TRIGGER.test(raw) ? `'${raw}` : raw
  if (safe.includes(';') || safe.includes('"') || safe.includes('\n') || safe.includes('\r')) {
    return `"${safe.replaceAll('"', '""')}"`
  }
  return safe
}

function scalarText(value: unknown): string {
  if (typeof value === 'string') return value
  if (typeof value === 'number' || typeof value === 'boolean') return String(value)
  return ''
}

function formatCellForCsv(
  submissionId: string,
  value: unknown,
  fieldType: IntakeInputField['type'] | undefined
): string {
  if (value === null || value === undefined) return ''
  if (fieldType === 'checkbox') return Number(value) === 1 ? 'oui' : 'non'
  if (fieldType === 'file') {
    const items = parseIntakeJsonArray(value)
    return items
      ? items.map((name) => `fichiers/${submissionId}/${name}`).join('|')
      : scalarText(value)
  }
  if (fieldType === 'multiple_choice') {
    const items = parseIntakeJsonArray(value)
    return items ? items.join('|') : scalarText(value)
  }
  return scalarText(value)
}

/**
 * Generates `{table_name}.zip` for an authorized actor in a single read connection:
 * - `{table_name}.csv` (UTF-8 BOM, `;`, CRLF, anti-injection `'`, no `_files`)
 * - `fichiers/{id}/{filename}` for every attachment in `_files BLOB`
 */
export async function export_intake_zip(
  id: string,
  actor: CollaboratorActor
): Promise<{ filename: string; bytes: Uint8Array }> {
  const entries: Record<string, string | Uint8Array> = {}
  let tableName: string

  {
    using db = openDatastore({ readonly: true })
    const row = getIntakeRowById(db, id)
    if (
      !row ||
      !canSeeCollaboratorResource(row.created_by, parseMentionsJson(row.mentions), actor)
    ) {
      throw new IntakesError('Collecte introuvable', 'not_found')
    }
    if (row.published_at === null) {
      throw new IntakesError('La collecte n’est pas encore publiée', 'conflict')
    }

    tableName = row.table_name
    const columnTypes = parseColumnTypesJson(row.column_types)
    const orderedCols = [...SYSTEM_EXPORT_COLUMNS, ...Object.keys(columnTypes)]
    const selectCols = [...orderedCols, '_files'].map(quoteSqlIdent).join(', ')
    const query = db.query<Record<string, unknown>, []>(
      `SELECT ${selectCols} FROM ${quoteSqlIdent(intakeTableName(tableName))} ORDER BY date_creation DESC`
    )

    const lines: string[] = [orderedCols.map(escapeCsvCell).join(';')]
    for (const submission of query.iterate()) {
      const submissionId = scalarText(submission['id'])
      const filesBlob = submission['_files'] as Uint8Array | null | undefined
      if (filesBlob && filesBlob.byteLength > 0) {
        for (const { entry, bytes } of unpackAllIntakeFiles(filesBlob)) {
          entries[`fichiers/${submissionId}/${entry.filename}`] = bytes
        }
      }

      const csvRow = orderedCols.map((col) =>
        escapeCsvCell(formatCellForCsv(submissionId, submission[col], columnTypes[col]))
      )
      lines.push(csvRow.join(';'))
    }

    entries[`${tableName}.csv`] = `\uFEFF${lines.join('\r\n')}\r\n`
  }

  return {
    filename: `${tableName}.zip`,
    bytes: await new Bun.Archive(entries, { format: 'zip' }).bytes()
  }
}
