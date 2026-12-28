import { Database } from 'bun:sqlite'
import { rmSync } from 'node:fs'
import { join } from 'node:path'

import { activityTimestamp } from '../../../shared/activities'
import {
  CORE_META_FILENAME,
  type CoreDataContract,
  coreDataContractForFilename,
  type CoreMeta,
  type DatastoreTable,
  parseCoreMeta,
  REQUIRED_CORE_FILENAMES,
  sqlTypeForCoreColumn
} from '../../../shared/core-data'
import { CsvSyntaxError, parseCsvStream } from '../../../shared/csv'
import { insertActiviteRow } from '../activities/rows'
import { insertCoreContacts } from '../contacts'
import { openDatastore, readDatastore } from '../datastore-db'
import { ensureDatastoreIndexes } from '../datastore-indexes'
import { datastorePaths } from '../paths'
import type { KnowledgeSource } from './catalog-schema'
import { KnowledgeCsvError } from './ingest-files'
import {
  assertKnowledgeCatalogValidInDb,
  deleteKnowledgeSourceInDb,
  findKnowledgeSourceByOriginalNameInDb,
  insertKnowledgeSourceInDb,
  listKnowledgeSourcesInDb,
  readOttoCoreMetaBytesInDb,
  updateKnowledgeSourceFileInDb,
  writeOttoCoreMetaInDb
} from './knowledge-sources'
import { dropSourceTable } from './source-tables'

const DEFAULT_CORE_DATA_PROFILES: Record<DatastoreTable, readonly string[]> = {
  patrimoine: ['replies', 'repayment', 'relocation', 'about', 'report'],
  communes: ['replies', 'repayment', 'relocation', 'about', 'report'],
  baux: ['replies', 'repayment', 'relocation', 'about', 'report'],
  reclamations: ['replies', 'repayment', 'relocation', 'about', 'report'],
  prestations_travaux: ['replies', 'repayment', 'relocation', 'about', 'report'],
  ecritures_locataires: ['repayment', 'about', 'report'],
  candidatures: ['relocation', 'about', 'report']
}

function defaultCoreDataProfiles(
  table: DatastoreTable,
  validProfileIds: ReadonlySet<string>
): string[] {
  return DEFAULT_CORE_DATA_PROFILES[table].filter((id) => validProfileIds.has(id))
}

export type CoreCsvInput =
  | { name: string; path: string; sha256: string; bytes: number }
  | { name: string; bytes: Uint8Array; sha256?: string }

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

const KIND_TEXT = 0
const KIND_NUM = 1
const KIND_BOOL = 2

const EXTRA_COLUMN_RE = /^extra_[a-z][a-z0-9_]*$/u
const HISTORIZED_RECLAMATION_FIELDS = [
  'service_en_charge_hierarchie',
  'date_heure_cloture'
] as const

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

/**
 * Streams a single canonical Core Data HLM CSV directly into a staging SQLite table
 * with O(1) RAM (reusing one tuple array per table, zero DataRow objects).
 */
type StagedCoreCsv = {
  contract: CoreDataContract
  sha256: string
  sizeBytes: number
  stagingTable: string
  colDefsSql: string
  columns: Set<string>
  emails: Set<string>
  phones: Set<string>
}

async function stageCoreCsvToDb(
  stageDb: Database,
  contract: CoreDataContract,
  source: AsyncIterable<Uint8Array> | Uint8Array
): Promise<{
  stagingTable: string
  colDefsSql: string
  columns: Set<string>
  emails: Set<string>
  phones: Set<string>
}> {
  const staging = `${contract.table}__import_${Bun.randomUUIDv7().replaceAll('-', '')}`
  const quotedStaging = quote(staging)
  const emails = new Set<string>()
  const phones = new Set<string>()

  let columns: string[] | null = null
  let colDefsSql = ''
  let colCount = 0
  let colKinds = new Uint8Array(0)
  let values: Array<string | number | null> = []
  let insertStmt: ReturnType<Database['prepare']> | null = null
  function finalizeInsert() {
    insertStmt?.finalize()
  }
  let emailIdx = -1
  let phoneIdx = -1

  try {
    await parseCsvStream(source, (record) => {
      if (columns === null) {
        if (record.blank) return
        const header = record.fields.map((field) => field.trim())
        if (header.length === 0 || header.some((col) => !col)) {
          throw new KnowledgeCsvError('invalid_csv_header', 'Chaque colonne doit avoir un nom.')
        }
        if (new Set(header).size !== header.length) {
          throw new KnowledgeCsvError(
            'duplicate_csv_header',
            'Les noms de colonnes doivent être uniques.'
          )
        }
        for (const col of header) {
          if (!contract.columnByName.has(col) && !EXTRA_COLUMN_RE.test(col)) {
            throw new KnowledgeCsvError(
              'invalid_csv_header',
              `Colonne non reconnue dans ${contract.filename} : ${col}.`
            )
          }
        }
        if (!header.includes(contract.primaryKey)) {
          throw new KnowledgeCsvError(
            'invalid_csv_header',
            `Clé primaire ${contract.primaryKey} absente de ${contract.filename}.`
          )
        }

        columns = header
        colCount = header.length
        colKinds = new Uint8Array(colCount)
        values = Array.from({ length: colCount }, (): string | number | null => null)

        const colDefs = header.map((col, idx) => {
          const def = contract.columnByName.get(col)
          if (def?.type === 'INTEGER' || def?.type === 'REAL') colKinds[idx] = KIND_NUM
          else if (def?.type === 'BOOL') colKinds[idx] = KIND_BOOL
          else colKinds[idx] = KIND_TEXT
          const sqlType = sqlTypeForCoreColumn(def)
          const pk = col === contract.primaryKey ? ' PRIMARY KEY NOT NULL' : ''
          return `${quote(col)} ${sqlType}${pk}`
        })
        colDefsSql = colDefs.join(', ')

        if (contract.table === 'baux') {
          emailIdx = header.indexOf('emails_titulaires')
          phoneIdx = header.indexOf('telephones_titulaires')
        } else if (contract.table === 'candidatures') {
          emailIdx = header.indexOf('emails_candidats')
          phoneIdx = header.indexOf('telephones_candidats')
        }

        stageDb.run(`CREATE TABLE ${quotedStaging} (${colDefsSql})`)
        insertStmt = stageDb.prepare(
          `INSERT INTO ${quotedStaging} (${header.map(quote).join(', ')}) VALUES (${header.map(() => '?').join(', ')})`
        )
        return
      }

      if (record.blank) return
      const fields = record.fields
      for (let c = 0; c < colCount; c++) {
        const raw = fields[c] ?? ''
        if (raw === '') {
          values[c] = null
          continue
        }
        const kind = colKinds[c]
        if (kind === KIND_NUM) {
          const n = Number(raw)
          values[c] = Number.isFinite(n) ? (n === 0 ? 0 : n) : raw
        } else if (kind === KIND_BOOL) {
          values[c] = raw === 'true' || raw === '1' ? 1 : 0
        } else {
          values[c] = raw
        }
      }
      insertStmt!.run(...values)

      if (emailIdx >= 0) {
        const rawEmail = fields[emailIdx] ?? ''
        if (rawEmail) collectListLines(rawEmail, emails)
      }
      if (phoneIdx >= 0) {
        const rawPhone = fields[phoneIdx] ?? ''
        if (rawPhone) collectListLines(rawPhone, phones)
      }
    })
  } catch (error) {
    if (error instanceof CsvSyntaxError) {
      throw new KnowledgeCsvError('invalid_csv', `${contract.filename} : ${error.message}`)
    }
    throw error
  } finally {
    finalizeInsert()
  }

  if (columns === null) {
    throw new KnowledgeCsvError('missing_csv_header', `${contract.filename} est vide.`)
  }

  return {
    stagingTable: staging,
    colDefsSql,
    columns: new Set(columns),
    emails,
    phones
  }
}

function ecrituresDateRef(meta: CoreMeta | null): string | null {
  const stamp = meta?.extractions['core.ecritures_locataires.csv']
  return stamp ? stamp.slice(0, 10) : null
}

/**
 * Unified atomic Core Data HLM v1.0 importer shared by `/otto` (`mode: 'core'`)
 * and Admin UI `.zip` uploads (`POST /knowledge/sources`).
 * Stores each Core Data table ONCE in `datastore.sqlite` (zero `knowledge_source_*` copy).
 */
export async function importCoreDataSnapshot(options: {
  delivered: readonly CoreCsvInput[]
  expectedCoreFilenames: ReadonlySet<string>
  manifestBytes: Uint8Array | null
  validProfileIds: ReadonlySet<string>
  autoBuild: boolean
}): Promise<{
  sources: Array<{ source: KnowledgeSource; changed: boolean }>
  shouldBuild: boolean
  removedCount: number
}> {
  for (const required of REQUIRED_CORE_FILENAMES) {
    if (!options.expectedCoreFilenames.has(required)) {
      throw new CoreImportError(
        400,
        'missing_core_table',
        `Table socle Core Data HLM manquante : ${required}.`
      )
    }
  }
  for (const filename of options.expectedCoreFilenames) {
    if (!coreDataContractForFilename(filename)) {
      throw new CoreImportError(
        400,
        'invalid_core_filename',
        `Fichier Core Data non reconnu : ${filename}`
      )
    }
  }

  const seenDelivered = new Set<string>()
  const csvEntries: Array<{ contract: CoreDataContract; input: CoreCsvInput }> = []
  for (const input of options.delivered) {
    const name = input.name.normalize('NFC')
    if (name === CORE_META_FILENAME) continue
    const lower = name.toLocaleLowerCase('fr')
    if (seenDelivered.has(lower)) {
      throw new CoreImportError(409, 'filename_conflict', `${name} est envoyé plusieurs fois.`)
    }
    seenDelivered.add(lower)
    const contract = coreDataContractForFilename(name)
    if (!contract) {
      throw new CoreImportError(
        400,
        'invalid_core_filename',
        `Fichier Core Data non reconnu : ${name}`
      )
    }
    csvEntries.push({ contract, input })
  }

  // Validate manifest and pre-stage changed CSVs into a temporary SQLite file BEFORE
  // acquiring BEGIN IMMEDIATE on datastore.sqlite so no async I/O yields under write lock.
  const precheckDb = readDatastore().db
  const previousMetaBytes = readOttoCoreMetaBytesInDb(precheckDb)
  const previousMetaParsed = previousMetaBytes ? parseCoreMeta(previousMetaBytes) : null
  const previousDateRef =
    previousMetaParsed && previousMetaParsed.ok ? ecrituresDateRef(previousMetaParsed.meta) : null

  const effectiveManifestBytes = options.manifestBytes ?? previousMetaBytes
  if (!effectiveManifestBytes) {
    throw new CoreImportError(
      400,
      'missing_core_manifest',
      'Un lot Core Data HLM doit inclure core.meta.json (généré par otto build ou otto demo).'
    )
  }
  const parsedMeta = parseCoreMeta(effectiveManifestBytes, options.expectedCoreFilenames)
  if (!parsedMeta.ok) {
    throw new CoreImportError(400, 'invalid_core_manifest', parsedMeta.message)
  }
  const nextDateRef = ecrituresDateRef(parsedMeta.meta)

  const stagedByFilename = new Map<string, StagedCoreCsv>()
  const entriesToStage: Array<{
    contract: CoreDataContract
    input: CoreCsvInput
    sha256: string
    sizeBytes: number
  }> = []
  for (const { contract, input } of csvEntries) {
    const existing = findKnowledgeSourceByOriginalNameInDb(precheckDb, contract.filename)
    const sha256 = 'path' in input ? input.sha256 : (input.sha256 ?? hashBytes(input.bytes))
    const sizeBytes = 'path' in input ? input.bytes : input.bytes.byteLength
    if (existing && existing.contentHash === sha256 && tableExists(precheckDb, contract.table)) {
      continue
    }
    entriesToStage.push({ contract, input, sha256, sizeBytes })
  }

  const stagePath =
    entriesToStage.length > 0
      ? join(datastorePaths().root, `.core-import-${Bun.randomUUIDv7()}.sqlite`)
      : null

  try {
    if (stagePath) {
      const stageDb = new Database(stagePath)
      try {
        stageDb.run('PRAGMA synchronous = OFF')
        stageDb.run('PRAGMA journal_mode = OFF')
        stageDb.run('PRAGMA temp_store = MEMORY')
        stageDb.run('BEGIN')
        for (const { contract, input, sha256, sizeBytes } of entriesToStage) {
          const streamSource: AsyncIterable<Uint8Array> | Uint8Array =
            'path' in input ? Bun.file(input.path).stream() : input.bytes
          const staged = await stageCoreCsvToDb(stageDb, contract, streamSource)
          stagedByFilename.set(contract.filename, {
            contract,
            sha256,
            sizeBytes,
            ...staged
          })
        }
        stageDb.run('COMMIT')
      } catch (error) {
        if (stageDb.inTransaction) stageDb.run('ROLLBACK')
        throw error
      } finally {
        stageDb.close()
      }
    }

    const db = openDatastore()
    let committed = false
    let attached = false
    try {
      if (stagePath) {
        db.run('ATTACH DATABASE ? AS import_stage', [stagePath])
        attached = true
      }

      db.run('BEGIN IMMEDIATE')

      const results: Array<{ source: KnowledgeSource; changed: boolean }> = []
      let shouldBuild = false
      let removedCount = 0
      let ecrituresImported = false
      const hasContacts = tableExists(db, 'contacts')

      for (const source of listKnowledgeSourcesInDb(db)) {
        const contract = coreDataContractForFilename(source.originalName)
        if (!contract || options.expectedCoreFilenames.has(contract.filename)) continue
        deleteKnowledgeSourceInDb(db, source.id)
        db.run(`DROP TABLE IF EXISTS main.${quote(contract.table)}`)
        if (contract.table === 'ecritures_locataires' && tableExists(db, 'lease_balances')) {
          db.run('DELETE FROM lease_balances')
        }
        removedCount++
        if (options.autoBuild) shouldBuild = true
      }

      for (const { contract, input } of csvEntries) {
        const existing = findKnowledgeSourceByOriginalNameInDb(db, contract.filename)
        const staged = stagedByFilename.get(contract.filename)
        if (!staged) {
          const sha256 = 'path' in input ? input.sha256 : (input.sha256 ?? hashBytes(input.bytes))
          if (existing && existing.contentHash === sha256 && tableExists(db, contract.table)) {
            results.push({ source: existing, changed: false })
            continue
          }
          throw new CoreImportError(
            409,
            'import_conflict',
            `Le fichier ${contract.filename} a changé pendant l’import ; relancez le commit.`
          )
        }

        const quotedTable = quote(contract.table)
        const stagingRef = `import_stage.${quote(staged.stagingTable)}`
        if (contract.table === 'reclamations') {
          emitReclamationDiff(db, stagingRef, staged.columns)
        }
        db.run(`DROP TABLE IF EXISTS main.${quotedTable}`)
        db.run(`CREATE TABLE main.${quotedTable} (${staged.colDefsSql})`)
        db.run(`INSERT INTO main.${quotedTable} SELECT * FROM ${stagingRef}`)
        ensureDatastoreIndexes(db, contract.table)
        if (contract.table === 'reclamations' || contract.table === 'baux') {
          backfillActiviteFacets(db, contract.table)
        }

        if (hasContacts && (staged.emails.size > 0 || staged.phones.size > 0)) {
          insertCoreContacts(db, staged.emails, staged.phones)
        }
        if (contract.table === 'ecritures_locataires') ecrituresImported = true

        const doc = {
          originalName: contract.filename,
          fileType: 'csv' as const,
          sizeBytes: staged.sizeBytes,
          contentHash: staged.sha256,
          fileHash: staged.sha256,
          title: contract.table,
          sheetName: null,
          headerRow: null,
          headerHash: null,
          profileIds:
            existing?.profileIds ?? defaultCoreDataProfiles(contract.table, options.validProfileIds)
        }

        const saved = existing
          ? updateKnowledgeSourceFileInDb(db, existing.id, doc, null)!
          : insertKnowledgeSourceInDb(db, doc, null)
        // Drop any legacy duplicate table from pre-v1.0 imports.
        dropSourceTable(db, saved.id)

        if (options.autoBuild) shouldBuild = true
        results.push({ source: saved, changed: true })
      }

      if (
        options.expectedCoreFilenames.has('core.ecritures_locataires.csv') &&
        (ecrituresImported || nextDateRef !== previousDateRef)
      ) {
        rebuildLeaseBalances(db, nextDateRef)
      }

      if (options.manifestBytes !== null) {
        writeOttoCoreMetaInDb(db, options.manifestBytes)
      }

      assertKnowledgeCatalogValidInDb(db, options.validProfileIds)
      db.run('COMMIT')
      committed = true

      if (ecrituresImported || results.some((item) => item.changed) || removedCount > 0) {
        db.run('PRAGMA optimize(0x10002)')
      }

      return { sources: results, shouldBuild, removedCount }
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
    if (stagePath) {
      rmSync(stagePath, { force: true })
    }
  }
}
