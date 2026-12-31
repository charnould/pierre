import { Database } from 'bun:sqlite'
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { coreDataContractForFilename, sqlTypeForCoreColumn } from '../../../shared/core-data'

function quote(identifier: string): string {
  return `"${identifier.replaceAll('"', '""')}"`
}

function parseSimpleCsv(text: string): { columns: string[]; rows: string[][] } {
  const records: string[][] = []
  let row: string[] = []
  let field = ''
  let inQuotes = false

  for (let i = 0; i < text.length; i++) {
    const ch = text[i]!
    if (inQuotes) {
      if (ch === '"') {
        if (text[i + 1] === '"') {
          field += '"'
          i += 1
        } else {
          inQuotes = false
        }
      } else {
        field += ch
      }
      continue
    }
    if (ch === '"') {
      inQuotes = true
    } else if (ch === ',') {
      row.push(field)
      field = ''
    } else if (ch === '\r') {
      // Ignore CR before LF.
    } else if (ch === '\n') {
      row.push(field)
      field = ''
      if (row.length > 1 || row[0] !== '') records.push(row)
      row = []
    } else {
      field += ch
    }
  }
  if (field !== '' || row.length > 0) {
    row.push(field)
    if (row.length > 1 || row[0] !== '') records.push(row)
  }

  const [header = [], ...dataRows] = records
  return { columns: header.map((col) => col.trim()), rows: dataRows }
}

export const BASE_CORE_CSVS: Record<string, string> = {
  'core.patrimoine.csv':
    'id_lot,statut_patrimonial,nature_du_lot,code_commune_insee\nLOT-1,en_exploitation,logement,21231\n',
  'core.baux.csv':
    'id_bail,id_client,id_lot_principal,type_titulaire,debut_bail_le\nBAIL-1,CLI-1,LOT-1,personne_physique,2020-01-01\n',
  'core.communes.csv':
    'code_commune_insee,nom_commune,code_departement,nom_departement,nom_region\n21231,Dijon,21,Côte-d’Or,Bourgogne-Franche-Comté\n'
}

/**
 * Builds a Core Data HLM `.sqlite` buffer from CSV strings (`core.<table_name>.csv`) for tests.
 * Intentionally omits stage PRIMARY KEY constraints so tests can also inject duplicate PK rows
 * and verify `importCoreDataSqlite()` rejects and rolls back atomically.
 */
export function buildCoreSqliteBytes(
  csvFiles: Record<string, string>,
  options: { stamp?: string; manifest?: string | null; extraSql?: string[] } = {}
): Uint8Array {
  const dir = mkdtempSync(join(tmpdir(), 'pierre-core-sqlite-'))
  const filePath = join(dir, 'core.sqlite')
  const stamp = options.stamp ?? '2026-12-02T06:00:00'

  const db = new Database(filePath, { create: true })
  try {
    const extractions: Record<string, string> = {}

    for (const [filename, csvText] of Object.entries(csvFiles)) {
      const contract = coreDataContractForFilename(filename)
      const tableName = contract?.table ?? filename.replace(/^core\./i, '').replace(/\.csv$/i, '')
      if (contract) extractions[contract.filename] = stamp

      const parsed = parseSimpleCsv(csvText)
      const cols = parsed.columns
      const colDefs = cols
        .map((col) => {
          const def = contract?.columnByName.get(col)
          return `${quote(col)} ${sqlTypeForCoreColumn(def)}`
        })
        .join(', ')
      db.run(`CREATE TABLE ${quote(tableName)} (${colDefs})`)

      if (parsed.rows.length > 0) {
        const quotedCols = cols.map(quote).join(', ')
        const marks = cols.map(() => '?').join(', ')
        const stmt = db.prepare(`INSERT INTO ${quote(tableName)} (${quotedCols}) VALUES (${marks})`)
        try {
          for (const row of parsed.rows) {
            const values = cols.map((col, idx) => {
              const raw = row[idx] ?? ''
              if (raw === '') return null
              const def = contract?.columnByName.get(col)
              if (def?.type === 'INTEGER' || def?.type === 'REAL') {
                const n = Number(raw)
                return Number.isFinite(n) ? n : raw
              }
              if (def?.type === 'BOOL') return raw === 'true' || raw === '1' ? 1 : 0
              return raw
            })
            stmt.run(...values)
          }
        } finally {
          stmt.finalize()
        }
      }
    }

    if (options.manifest !== null) {
      const manifest =
        options.manifest ??
        JSON.stringify({
          version_standard: '1.0',
          fuseau_horaire_iana: 'Europe/Paris',
          extractions
        })
      db.run('CREATE TABLE "_core_meta" (manifest TEXT NOT NULL)')
      db.run('INSERT INTO "_core_meta" (manifest) VALUES (?)', [manifest])
    }

    for (const sql of options.extraSql ?? []) {
      db.run(sql)
    }

    db.run('PRAGMA journal_mode = DELETE')
    db.close()

    return new Uint8Array(readFileSync(filePath))
  } catch (error) {
    try {
      db.close()
    } catch {
      // Ignore close errors.
    }
    throw error
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
}

export function buildCoreSqliteFile(
  extra: Record<string, string> = {},
  options: { includeSocle?: boolean; stamp?: string; manifest?: string | null } = {}
): File {
  const files = options.includeSocle === false ? { ...extra } : { ...BASE_CORE_CSVS, ...extra }
  const bytes = buildCoreSqliteBytes(files, options)
  return new File([new Uint8Array(bytes)], 'core-data-hlm.sqlite')
}
