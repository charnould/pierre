// Writer atomique unifié Core Data HLM (dossier CSV, archive .zip native et base .sqlite rapide).
// Stockage interne positionnel (`string[][]`) pour éliminer les allocations d’objets par ligne.

import { Database } from 'bun:sqlite'
import { mkdir, rename, rm, stat } from 'node:fs/promises'
import { basename, dirname, join } from 'node:path'

import {
  CONTRACT_BY_TABLE,
  CORE_META_FILENAME,
  type CoreMeta,
  type DatastoreTable
} from '../shared/core-data'
import { toCsvTuples } from '../shared/csv'
import { DDL_TABLE_ORDER, generateSqliteIndexDdl, generateSqliteTableDdl } from './projections'
import { writeZip, type ZipWriteEntry } from './zip'

export type TableData = {
  columns: readonly string[]
  rows: readonly (readonly string[])[]
}

export type BundleData = {
  meta: CoreMeta
  tables: ReadonlyMap<DatastoreTable, TableData>
}

export type OutputFormat = 'dir' | 'zip' | 'sqlite'

export const SQLITE_META_TABLE = '_core_meta'

export function serializeMetaJson(meta: CoreMeta): string {
  return `${JSON.stringify(meta, null, 2)}\n`
}

function detectOutputFormat(outputPath: string): OutputFormat {
  const lower = outputPath.toLowerCase()
  if (lower.endsWith('.sqlite')) return 'sqlite'
  if (lower.endsWith('.zip')) return 'zip'
  return 'dir'
}

function makeTempSibling(targetPath: string): string {
  return join(
    dirname(targetPath),
    `.${basename(targetPath)}.${process.pid}-${Bun.randomUUIDv7()}.tmp`
  )
}

const KIND_TEXT = 0
const KIND_NUM = 1
const KIND_BOOL = 2

const META_SQLITE_DDL = `CREATE TABLE IF NOT EXISTS ${SQLITE_META_TABLE} (
  manifest TEXT NOT NULL
);`

async function writeSqliteBundle(outputPath: string, bundle: BundleData): Promise<void> {
  await mkdir(dirname(outputPath), { recursive: true })
  const tmpPath = makeTempSibling(outputPath)
  let db: Database | null = null

  try {
    db = new Database(tmpPath, { create: true })
    // PRAGMAs optimisés sur le fichier temporaire isolé (atomiquement renommé ou supprimé en cas d’échec).
    db.exec(`
      PRAGMA journal_mode = OFF;
      PRAGMA synchronous = OFF;
      PRAGMA temp_store = MEMORY;
      PRAGMA cache_size = -64000;
      PRAGMA foreign_keys = OFF;
    `)

    const presentTables = new Set<DatastoreTable>(bundle.tables.keys())
    db.exec(generateSqliteTableDdl(presentTables))
    db.exec(META_SQLITE_DDL)

    // Ajoute dynamiquement les éventuelles colonnes `extra_*` présentes dans les tables livrées.
    for (const tableName of DDL_TABLE_ORDER) {
      const data = bundle.tables.get(tableName)
      if (!data) continue
      const schema = CONTRACT_BY_TABLE.get(tableName)!
      for (const col of data.columns) {
        if (!schema.columnByName.has(col)) {
          db.exec(`ALTER TABLE "${tableName}" ADD COLUMN "${col}" TEXT;`)
        }
      }
    }

    db.exec('BEGIN')
    try {
      const metaStmt = db.prepare(`INSERT INTO "${SQLITE_META_TABLE}" (manifest) VALUES (?)`)
      try {
        metaStmt.run(serializeMetaJson(bundle.meta))
      } finally {
        metaStmt.finalize()
      }

      for (const tableName of DDL_TABLE_ORDER) {
        const data = bundle.tables.get(tableName)
        if (!data || data.columns.length === 0) continue
        const schema = CONTRACT_BY_TABLE.get(tableName)!
        const cols = data.columns
        const colCount = cols.length
        const colKinds = new Uint8Array(colCount)
        for (let i = 0; i < colCount; i++) {
          const type = schema.columnByName.get(cols[i]!)?.type
          if (type === 'INTEGER' || type === 'REAL') colKinds[i] = KIND_NUM
          else if (type === 'BOOL') colKinds[i] = KIND_BOOL
          else colKinds[i] = KIND_TEXT
        }

        const quotedCols = cols.map((c) => `"${c}"`).join(', ')
        const placeholders = cols.map(() => '?').join(', ')
        const stmt = db.prepare(
          `INSERT INTO "${tableName}" (${quotedCols}) VALUES (${placeholders})`
        )
        try {
          const values: Array<string | number | null> = Array.from({ length: colCount }, () => null)
          const rows = data.rows
          for (let r = 0; r < rows.length; r++) {
            const row = rows[r]!
            for (let c = 0; c < colCount; c++) {
              const raw = row[c] ?? ''
              if (raw === '') {
                values[c] = null
              } else {
                const kind = colKinds[c]
                if (kind === KIND_NUM) {
                  const n = Number(raw)
                  values[c] = n === 0 ? 0 : n
                } else if (kind === KIND_BOOL) {
                  values[c] = raw === 'true' || raw === '1' ? 1 : 0
                } else {
                  values[c] = raw
                }
              }
            }
            stmt.run(...values)
          }
        } finally {
          stmt.finalize()
        }
      }
      db.exec('COMMIT')
    } catch (error) {
      db.exec('ROLLBACK')
      throw error
    }

    // Construit les index secondaires en une seule passe triée après le chargement massif.
    const indexDdl = generateSqliteIndexDdl(presentTables)
    if (indexDdl) db.exec(indexDdl)

    db.exec(`
      PRAGMA journal_mode = DELETE;
      PRAGMA synchronous = FULL;
      PRAGMA foreign_keys = ON;
    `)

    db.close()
    db = null
    await rename(tmpPath, outputPath)
  } catch (error) {
    if (db) {
      try {
        db.close()
      } catch {
        // Best-effort close before rethrowing write failure.
      }
    }
    await rm(tmpPath, { force: true }).catch(() => {})
    await rm(`${tmpPath}-wal`, { force: true }).catch(() => {})
    await rm(`${tmpPath}-shm`, { force: true }).catch(() => {})
    throw error
  }
}

export function serializeBundleToFiles(bundle: BundleData): Map<string, string> {
  const files = new Map<string, string>()
  files.set(CORE_META_FILENAME, serializeMetaJson(bundle.meta))
  for (const tableName of DDL_TABLE_ORDER) {
    const data = bundle.tables.get(tableName)
    if (!data) continue
    const schema = CONTRACT_BY_TABLE.get(tableName)!
    files.set(schema.filename, toCsvTuples(data.columns, data.rows))
  }
  return files
}

export function bundleToZipBytes(bundle: BundleData): Uint8Array<ArrayBuffer> {
  const entries: ZipWriteEntry[] = [
    { name: CORE_META_FILENAME, data: serializeMetaJson(bundle.meta) }
  ]
  for (const tableName of DDL_TABLE_ORDER) {
    const data = bundle.tables.get(tableName)
    if (!data) continue
    const schema = CONTRACT_BY_TABLE.get(tableName)!
    entries.push({
      name: schema.filename,
      data: toCsvTuples(data.columns, data.rows)
    })
  }
  return writeZip(entries)
}

async function writeZipBundle(outputPath: string, bundle: BundleData): Promise<void> {
  await mkdir(dirname(outputPath), { recursive: true })
  const tmpPath = makeTempSibling(outputPath)
  try {
    await Bun.write(tmpPath, bundleToZipBytes(bundle))
    await rename(tmpPath, outputPath)
  } catch (error) {
    await rm(tmpPath, { force: true }).catch(() => {})
    throw error
  }
}

async function writeDirBundle(outputPath: string, bundle: BundleData): Promise<void> {
  const existing = await stat(outputPath).catch(() => null)
  if (existing && !existing.isDirectory()) {
    throw new Error(`La sortie existe déjà et n’est pas un dossier : ${outputPath}`)
  }

  await mkdir(dirname(outputPath), { recursive: true })
  const tmpDir = makeTempSibling(outputPath)
  const backupDir = existing ? makeTempSibling(outputPath) : null
  let movedExisting = false

  try {
    await mkdir(tmpDir, { recursive: true })
    const files = serializeBundleToFiles(bundle)
    await Promise.all(
      [...files.entries()].map(([filename, content]) => Bun.write(join(tmpDir, filename), content))
    )

    if (backupDir) {
      await rename(outputPath, backupDir)
      movedExisting = true
    }
    await rename(tmpDir, outputPath)
    if (backupDir) {
      await rm(backupDir, { recursive: true, force: true }).catch(() => {})
    }
  } catch (error) {
    if (movedExisting && backupDir) {
      await rename(backupDir, outputPath).catch(() => {})
    }
    await rm(tmpDir, { recursive: true, force: true }).catch(() => {})
    throw error
  }
}

/** Écrit un lot Core Data HLM vers un dossier, une archive `.zip` ou une base `.sqlite` de façon atomique. */
export async function writeBundle(outputPath: string, bundle: BundleData): Promise<OutputFormat> {
  const format = detectOutputFormat(outputPath)
  if (format === 'sqlite') await writeSqliteBundle(outputPath, bundle)
  else if (format === 'zip') await writeZipBundle(outputPath, bundle)
  else await writeDirBundle(outputPath, bundle)
  return format
}
