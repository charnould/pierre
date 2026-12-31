import { Database } from 'bun:sqlite'
import { chmodSync, rmSync, statSync } from 'node:fs'
import { join } from 'node:path'

import { activityTimestamp } from '../../../shared/activities'
import {
  CORE_DATA_CONTRACT,
  type CoreDataContract,
  coreDataContractForFilename,
  coreDataContractForTable,
  type CoreMeta,
  type DatastoreTable,
  EXTRA_COLUMN_RE,
  parseCoreMeta,
  sqlTypeForCoreColumn
} from '../../../shared/core-data'
import { insertActiviteRow } from '../activities/rows'
import { insertCoreContacts } from '../contacts'
import { openDatastore } from '../datastore-db'
import { ensureDatastoreIndexes } from '../datastore-indexes'
import { datastorePaths } from '../paths'
import type { KnowledgeSource } from './catalog-schema'
import {
  assertKnowledgeCatalogValidInDb,
  deleteKnowledgeSourceInDb,
  findKnowledgeSourceByOriginalNameInDb,
  insertKnowledgeSourceInDb,
  listKnowledgeSourcesInDb,
  readOttoCoreSha256InDb,
  updateKnowledgeSourceFileInDb,
  writeOttoCoreMetaInDb,
  writeOttoCoreSha256InDb
} from './knowledge-sources'
import { scheduleCorePostImport } from './projection'
import { dropSourceTable } from './source-tables'

export type CoreSqliteInput =
  | { path: string; sha256?: string; sizeBytes?: number; schedulePostImport?: boolean }
  | { bytes: Uint8Array; sha256?: string; schedulePostImport?: boolean }

export type CoreSqliteImportResult = {
  sources: Array<{ source: KnowledgeSource; changed: boolean }>
  tables: DatastoreTable[]
  changed: boolean
  removedCount: number
}

export class CoreImportError extends Error {
  readonly status: 400 | 409
  readonly code: string

  constructor(status: 400 | 409, code: string, message: string) {
    super(message)
    this.status = status
    this.code = code
    this.name = 'CoreImportError'
  }
}

const HISTORIZED_RECLAMATION_FIELDS = [
  'service_en_charge_hierarchie',
  'date_heure_cloture'
] as const

const VIRTUAL_TABLE_RE = /^\s*CREATE\s+VIRTUAL\s+TABLE\b/iu
const CORE_ORDER = new Map<DatastoreTable, number>(
  CORE_DATA_CONTRACT.map((contract, index) => [contract.table, index])
)

let coreImportQueue: Promise<unknown> = Promise.resolve()

function serializeCoreImport<T>(task: () => Promise<T>): Promise<T> {
  const run = coreImportQueue.then(task, task)
  coreImportQueue = run.then(
    () => undefined,
    () => undefined
  )
  return run
}

function quote(identifier: string): string {
  return `"${identifier.replaceAll('"', '""')}"`
}

function hashBytes(bytes: Uint8Array): string {
  return new Bun.CryptoHasher('sha256').update(bytes).digest('hex')
}

function tableExists(db: Database, table: string): boolean {
  return (
    db
      .query<{ n: number }, [string]>(
        "SELECT COUNT(*) AS n FROM sqlite_master WHERE type = 'table' AND name = ?"
      )
      .get(table)?.n === 1
  )
}

function tableColumns(db: Database, table: string): Set<string> {
  return new Set(
    db
      .query<{ name: string }, []>(`PRAGMA table_info(${quote(table)})`)
      .all()
      .map((row) => row.name)
  )
}

function collectListLines(raw: string, target: Set<string>): void {
  if (!raw) return
  if (!raw.includes('\n')) {
    const trimmed = raw.trim()
    if (trimmed) target.add(trimmed)
    return
  }
  for (const part of raw.split('\n')) {
    const trimmed = part.trim()
    if (trimmed) target.add(trimmed)
  }
}

function emitReclamationDiff(db: Database, stagingRef: string, newCols: ReadonlySet<string>): void {
  if (!tableExists(db, 'reclamations') || !tableExists(db, 'activites')) return
  const oldCols = tableColumns(db, 'reclamations')
  if (!oldCols.has('id_reclamation') || !newCols.has('id_reclamation')) return

  const tracked = HISTORIZED_RECLAMATION_FIELDS.filter(
    (field) => oldCols.has(field) && newCols.has(field)
  )
  if (tracked.length === 0) return

  const facetSelects = [
    newCols.has('id_client_declarant')
      ? 'n."id_client_declarant" AS id_client'
      : 'NULL AS id_client',
    newCols.has('id_bail') ? 'n."id_bail" AS id_bail' : 'NULL AS id_bail',
    newCols.has('id_lot') ? 'n."id_lot" AS id_lot' : 'NULL AS id_lot'
  ]
  const fieldSelects = tracked.flatMap((field) => [
    `o.${quote(field)} AS ${quote(`old_${field}`)}`,
    `n.${quote(field)} AS ${quote(`new_${field}`)}`
  ])
  const whereClauses = tracked.map((field) => `o.${quote(field)} IS NOT n.${quote(field)}`)

  const changed = db
    .query<Record<string, string | number | null>, []>(
      `SELECT n."id_reclamation" AS id_reclamation, ${facetSelects.join(', ')}, ${fieldSelects.join(', ')}
       FROM ${stagingRef} n
       INNER JOIN main."reclamations" o ON o."id_reclamation" = n."id_reclamation"
       WHERE ${whereClauses.join(' OR ')}`
    )
    .all()

  if (changed.length === 0) return
  const now = activityTimestamp()
  for (const row of changed) {
    const id = row['id_reclamation']
    if (typeof id !== 'string' || !id) continue
    for (const field of tracked) {
      const before = row[`old_${field}`] != null ? String(row[`old_${field}`]) : null
      const after = row[`new_${field}`] != null ? String(row[`new_${field}`]) : null
      if (Object.is(before, after)) continue
      // First closure is already carried by reclamations.date_heure_cloture (reclamation.cloturee)
      if (field === 'date_heure_cloture' && before === null) continue
      insertActiviteRow(db, {
        module: 'reclamations',
        type: 'changement',
        id_dossier: id,
        facets: {
          id_client: typeof row['id_client'] === 'string' ? row['id_client'] : null,
          id_bail: typeof row['id_bail'] === 'string' ? row['id_bail'] : null,
          id_lot: typeof row['id_lot'] === 'string' ? row['id_lot'] : null,
          id_reclamation: id
        },
        date_heure: now,
        auteur: 'erp',
        objet: `reclamations.${field}`,
        details: { avant: before, apres: after }
      })
    }
  }
}

/** Comble automatiquement les facettes NULL sur `activites` lorsque l’ERP livre tardivement des liens. */
function backfillActiviteFacets(db: Database, table: 'reclamations' | 'baux'): void {
  if (!tableExists(db, 'activites')) return
  const cols = tableColumns(db, table)
  if (table === 'reclamations' && cols.has('id_reclamation')) {
    if (cols.has('id_bail')) {
      db.run(
        `UPDATE activites
         SET id_bail = (SELECT r."id_bail" FROM "reclamations" r WHERE r."id_reclamation" = activites.id_reclamation)
         WHERE id_reclamation IS NOT NULL AND id_bail IS NULL`
      )
    }
    if (cols.has('id_lot')) {
      db.run(
        `UPDATE activites
         SET id_lot = (SELECT r."id_lot" FROM "reclamations" r WHERE r."id_reclamation" = activites.id_reclamation)
         WHERE id_reclamation IS NOT NULL AND id_lot IS NULL`
      )
    }
    if (cols.has('id_client_declarant')) {
      db.run(
        `UPDATE activites
         SET id_client = (SELECT r."id_client_declarant" FROM "reclamations" r WHERE r."id_reclamation" = activites.id_reclamation)
         WHERE id_reclamation IS NOT NULL AND id_client IS NULL`
      )
    }
  } else if (table === 'baux' && cols.has('id_bail')) {
    if (cols.has('id_client')) {
      db.run(
        `UPDATE activites
         SET id_client = (SELECT b."id_client" FROM "baux" b WHERE b."id_bail" = activites.id_bail)
         WHERE id_bail IS NOT NULL AND id_client IS NULL`
      )
    }
    if (cols.has('id_lot_principal')) {
      db.run(
        `UPDATE activites
         SET id_lot = (SELECT b."id_lot_principal" FROM "baux" b WHERE b."id_bail" = activites.id_bail)
         WHERE id_bail IS NOT NULL AND id_lot IS NULL`
      )
    }
  }
}

function rebuildLeaseBalances(db: Database, dateRef: string | null): void {
  if (!tableExists(db, 'lease_balances')) return
  db.run('DELETE FROM lease_balances')
  if (!tableExists(db, 'ecritures_locataires')) return
  const cols = tableColumns(db, 'ecritures_locataires')
  if (!cols.has('id_bail') || !cols.has('variation_dette_ttc_en_euros')) return
  const dateFilter = dateRef && cols.has('exigible_le') ? ' AND "exigible_le" <= ?' : ''
  const sql = `INSERT INTO lease_balances (id_bail, balance_cents)
    SELECT "id_bail", CAST(ROUND(SUM(ROUND("variation_dette_ttc_en_euros" * 100))) AS INTEGER)
    FROM "ecritures_locataires"
    WHERE "id_bail" IS NOT NULL
      AND TRIM("id_bail") != ''
      AND "variation_dette_ttc_en_euros" IS NOT NULL${dateFilter}
    GROUP BY "id_bail"`
  if (dateFilter) db.run(sql, [dateRef!])
  else db.run(sql)
}

function ecrituresDateRef(meta: CoreMeta | null): string | null {
  const stamp = meta?.extractions['core.ecritures_locataires.csv']
  return stamp ? stamp.slice(0, 10) : null
}

type ValidatedCoreTable = {
  contract: CoreDataContract
  columns: string[]
  colDefsSql: string
}

type InspectedStageSqlite = {
  manifestText: string
  manifestBytes: Uint8Array
  meta: CoreMeta
  tables: ValidatedCoreTable[]
  expectedCoreFilenames: Set<string>
  emails: Set<string>
  phones: Set<string>
}

function isSqliteConstraintError(error: unknown): boolean {
  if (!(error instanceof Error)) return false
  const code = (error as { code?: unknown }).code
  if (typeof code === 'string' && code.startsWith('SQLITE_CONSTRAINT')) return true
  return (
    error.message.includes('UNIQUE constraint failed') ||
    error.message.includes('NOT NULL constraint failed') ||
    error.message.includes('CHECK constraint failed') ||
    error.message.includes('SQLITE_CONSTRAINT')
  )
}

function extractContactsFromStage(
  stageDb: Database,
  tableName: 'baux' | 'candidatures',
  columns: ReadonlySet<string>,
  emails: Set<string>,
  phones: Set<string>
): void {
  const emailCol = tableName === 'baux' ? 'emails_titulaires' : 'emails_candidats'
  const phoneCol = tableName === 'baux' ? 'telephones_titulaires' : 'telephones_candidats'
  const hasEmail = columns.has(emailCol)
  const hasPhone = columns.has(phoneCol)
  if (!hasEmail && !hasPhone) return

  const selectCols = [
    hasEmail ? `${quote(emailCol)} AS email_val` : 'NULL AS email_val',
    hasPhone ? `${quote(phoneCol)} AS phone_val` : 'NULL AS phone_val'
  ].join(', ')

  const stmt = stageDb.query<{ email_val: unknown; phone_val: unknown }, []>(
    `SELECT ${selectCols} FROM ${quote(tableName)}`
  )
  for (const row of stmt.iterate()) {
    if (typeof row.email_val === 'string' && row.email_val) collectListLines(row.email_val, emails)
    if (typeof row.phone_val === 'string' && row.phone_val) collectListLines(row.phone_val, phones)
  }
}

function inspectStageSqlite(stagePath: string): InspectedStageSqlite {
  let stageDb: Database
  try {
    stageDb = new Database(stagePath, { readonly: true })
  } catch {
    throw new CoreImportError(
      400,
      'invalid_core_sqlite',
      'La base Core Data HLM .sqlite ne peut pas être ouverte.'
    )
  }

  try {
    let quickCheck: { quick_check: string } | null
    try {
      quickCheck = stageDb.query<{ quick_check: string }, []>('PRAGMA quick_check').get()
    } catch {
      throw new CoreImportError(
        400,
        'invalid_core_sqlite',
        'La base Core Data HLM .sqlite est corrompue ou invalide.'
      )
    }
    if (quickCheck?.quick_check !== 'ok') {
      throw new CoreImportError(
        400,
        'invalid_core_sqlite',
        'La base Core Data HLM .sqlite a échoué au contrôle d’intégrité.'
      )
    }

    const masterObjects = stageDb
      .query<{ type: string; name: string; sql: string | null }, []>(
        `SELECT type, name, sql FROM sqlite_master WHERE name NOT LIKE 'sqlite_%'`
      )
      .all()

    for (const obj of masterObjects) {
      if (obj.type !== 'table' && obj.type !== 'index') {
        throw new CoreImportError(
          400,
          'invalid_core_sqlite',
          `Objet SQLite non autorisé dans le lot Core Data : ${obj.type} « ${obj.name} ».`
        )
      }
      if (obj.sql && VIRTUAL_TABLE_RE.test(obj.sql)) {
        throw new CoreImportError(
          400,
          'invalid_core_sqlite',
          `Table virtuelle SQLite interdite dans le lot Core Data : « ${obj.name} ».`
        )
      }
    }

    const userTableNames = masterObjects
      .filter((obj) => obj.type === 'table')
      .map((obj) => obj.name)

    if (!userTableNames.includes('_core_meta')) {
      throw new CoreImportError(
        400,
        'missing_core_manifest',
        'La base Core Data HLM .sqlite doit contenir la table _core_meta (générée par otto build ou otto demo).'
      )
    }

    let metaRows: Array<{ manifest: unknown }>
    try {
      metaRows = stageDb.query<{ manifest: unknown }, []>('SELECT manifest FROM "_core_meta"').all()
    } catch {
      throw new CoreImportError(
        400,
        'invalid_core_manifest',
        'La table _core_meta doit exposer une colonne manifest.'
      )
    }
    if (metaRows.length !== 1 || typeof metaRows[0]?.manifest !== 'string') {
      throw new CoreImportError(
        400,
        'invalid_core_manifest',
        'La table _core_meta doit contenir exactement une ligne manifest.'
      )
    }

    const manifestText = metaRows[0].manifest
    const manifestBytes = new TextEncoder().encode(manifestText)

    const validatedTables: ValidatedCoreTable[] = []
    for (const name of userTableNames) {
      if (name === '_core_meta') continue
      const contract = coreDataContractForTable(name)
      if (!contract) {
        throw new CoreImportError(
          400,
          'invalid_core_sqlite',
          `Table non reconnue dans le contrat Core Data HLM : « ${name} ».`
        )
      }

      const columns = stageDb
        .query<{ name: string }, []>(`PRAGMA table_info(${quote(name)})`)
        .all()
        .map((row) => row.name)

      if (columns.length === 0) {
        throw new CoreImportError(
          400,
          'invalid_core_sqlite',
          `La table ${name} ne contient aucune colonne.`
        )
      }
      for (const col of columns) {
        if (!contract.columnByName.has(col) && !EXTRA_COLUMN_RE.test(col)) {
          throw new CoreImportError(
            400,
            'invalid_core_sqlite',
            `Colonne non reconnue dans ${name} : ${col}.`
          )
        }
      }
      if (!columns.includes(contract.primaryKey)) {
        throw new CoreImportError(
          400,
          'invalid_core_sqlite',
          `Clé primaire ${contract.primaryKey} absente de ${name}.`
        )
      }

      const colDefsSql = columns
        .map((col) => {
          const def = contract.columnByName.get(col)
          const sqlType = sqlTypeForCoreColumn(def)
          const pk = col === contract.primaryKey ? ' PRIMARY KEY NOT NULL' : ''
          return `${quote(col)} ${sqlType}${pk}`
        })
        .join(', ')

      validatedTables.push({ contract, columns, colDefsSql })
    }

    validatedTables.sort(
      (left, right) =>
        (CORE_ORDER.get(left.contract.table) ?? 99) - (CORE_ORDER.get(right.contract.table) ?? 99)
    )

    const expectedCoreFilenames = new Set(validatedTables.map((entry) => entry.contract.filename))
    const parsedMeta = parseCoreMeta(manifestBytes, expectedCoreFilenames)
    if (!parsedMeta.ok) {
      throw new CoreImportError(400, 'invalid_core_manifest', parsedMeta.message)
    }

    const emails = new Set<string>()
    const phones = new Set<string>()
    for (const entry of validatedTables) {
      if (entry.contract.table === 'baux' || entry.contract.table === 'candidatures') {
        extractContactsFromStage(
          stageDb,
          entry.contract.table,
          new Set(entry.columns),
          emails,
          phones
        )
      }
    }

    return {
      manifestText,
      manifestBytes,
      meta: parsedMeta.meta,
      tables: validatedTables,
      expectedCoreFilenames,
      emails,
      phones
    }
  } finally {
    stageDb.close()
  }
}

async function runImportCoreDataSqlite(input: CoreSqliteInput): Promise<CoreSqliteImportResult> {
  const ownsTempFile = 'bytes' in input
  const stagePath = ownsTempFile
    ? join(datastorePaths().root, `.core-import-${Bun.randomUUIDv7()}.sqlite`)
    : input.path

  let coreSha256: string
  let sqliteByteLength: number

  try {
    if ('bytes' in input) {
      await Bun.write(stagePath, input.bytes)
      chmodSync(stagePath, 0o600)
      coreSha256 = input.sha256 ?? hashBytes(input.bytes)
      sqliteByteLength = input.bytes.byteLength
    } else {
      sqliteByteLength = input.sizeBytes ?? statSync(input.path).size
      coreSha256 = input.sha256 ?? hashBytes(await Bun.file(input.path).bytes())
    }

    const inspected = inspectStageSqlite(stagePath)
    const deliveredTableNames = inspected.tables.map((entry) => entry.contract.table)

    const db = openDatastore()
    let committed = false
    let attached = false
    try {
      db.run('ATTACH DATABASE ? AS import_stage', [stagePath])
      attached = true

      db.run('BEGIN IMMEDIATE')

      const existingSources = listKnowledgeSourcesInDb(db)
      const existingCoreSources = existingSources.filter(
        (source) => coreDataContractForFilename(source.originalName) !== null
      )
      const existingCoreSha = readOttoCoreSha256InDb(db)
      const sameSnapshot =
        existingCoreSha === coreSha256 &&
        existingCoreSources.length === inspected.tables.length &&
        inspected.tables.every((entry) => {
          const found = findKnowledgeSourceByOriginalNameInDb(db, entry.contract.filename)
          return (
            found !== null &&
            found.contentHash === coreSha256 &&
            tableExists(db, entry.contract.table)
          )
        })

      if (sameSnapshot) {
        const unchangedSources = inspected.tables.map((entry) => ({
          source: findKnowledgeSourceByOriginalNameInDb(db, entry.contract.filename)!,
          changed: false
        }))
        db.run('COMMIT')
        committed = true
        return {
          sources: unchangedSources,
          tables: deliveredTableNames,
          changed: false,
          removedCount: 0
        }
      }

      let removedCount = 0
      for (const source of existingCoreSources) {
        const contract = coreDataContractForFilename(source.originalName)
        if (!contract || inspected.expectedCoreFilenames.has(contract.filename)) continue
        deleteKnowledgeSourceInDb(db, source.id)
        db.run(`DROP TABLE IF EXISTS main.${quote(contract.table)}`)
        if (contract.table === 'ecritures_locataires' && tableExists(db, 'lease_balances')) {
          db.run('DELETE FROM lease_balances')
        }
        removedCount++
      }

      const results: Array<{ source: KnowledgeSource; changed: boolean }> = []
      const hasContacts = tableExists(db, 'contacts')

      for (const entry of inspected.tables) {
        const { contract, columns, colDefsSql } = entry
        const quotedTable = quote(contract.table)
        const stagingRef = `import_stage.${quotedTable}`
        const quotedCols = columns.map(quote).join(', ')

        if (contract.table === 'reclamations') {
          emitReclamationDiff(db, stagingRef, new Set(columns))
        }

        db.run(`DROP TABLE IF EXISTS main.${quotedTable}`)
        db.run(`CREATE TABLE main.${quotedTable} (${colDefsSql})`)
        try {
          db.run(
            `INSERT INTO main.${quotedTable} (${quotedCols}) SELECT ${quotedCols} FROM ${stagingRef}`
          )
        } catch (error) {
          if (isSqliteConstraintError(error)) {
            throw new CoreImportError(
              400,
              'invalid_core_sqlite',
              `Contrainte SQLite violée dans ${contract.table} : ${error instanceof Error ? error.message : String(error)}`
            )
          }
          throw error
        }

        ensureDatastoreIndexes(db, contract.table)
        if (contract.table === 'reclamations' || contract.table === 'baux') {
          backfillActiviteFacets(db, contract.table)
        }

        const existing = findKnowledgeSourceByOriginalNameInDb(db, contract.filename)
        const doc = {
          originalName: contract.filename,
          fileType: 'csv' as const,
          sizeBytes: sqliteByteLength,
          contentHash: coreSha256,
          fileHash: coreSha256,
          title: contract.table,
          sheetName: null,
          headerRow: null,
          headerHash: null,
          visibility: 'internal' as const
        }
        const saved = existing
          ? updateKnowledgeSourceFileInDb(db, existing.id, doc, null)!
          : insertKnowledgeSourceInDb(db, doc, null)
        dropSourceTable(db, saved.id)
        results.push({ source: saved, changed: true })
      }

      if (hasContacts && (inspected.emails.size > 0 || inspected.phones.size > 0)) {
        insertCoreContacts(db, inspected.emails, inspected.phones)
      }

      if (inspected.expectedCoreFilenames.has('core.ecritures_locataires.csv')) {
        rebuildLeaseBalances(db, ecrituresDateRef(inspected.meta))
      }

      writeOttoCoreMetaInDb(db, inspected.manifestBytes)
      writeOttoCoreSha256InDb(db, coreSha256)

      assertKnowledgeCatalogValidInDb(db)
      db.run('COMMIT')
      committed = true

      db.run('PRAGMA optimize(0x10002)')

      if (input.schedulePostImport !== false) {
        void scheduleCorePostImport()
      }

      return {
        sources: results,
        tables: deliveredTableNames,
        changed: true,
        removedCount
      }
    } catch (error) {
      if (!committed && db.inTransaction) {
        try {
          db.run('ROLLBACK')
        } catch {
          // Rollback is best-effort before rethrowing original error.
        }
      }
      throw error
    } finally {
      if (attached) {
        try {
          db.run('DETACH DATABASE import_stage')
        } catch {
          // Best-effort detach before close.
        }
      }
      db.close()
    }
  } finally {
    if (ownsTempFile) {
      rmSync(stagePath, { force: true })
    }
  }
}

/**
 * Unified atomic Core Data HLM v1.0 `.sqlite` importer shared by `PUT /otto/core`,
 * Admin UI `.sqlite` uploads (`POST /knowledge/sources`), and `server/scripts/demo/index.ts`.
 */
export function importCoreDataSqlite(input: CoreSqliteInput): Promise<CoreSqliteImportResult> {
  return serializeCoreImport(() => runImportCoreDataSqlite(input))
}
