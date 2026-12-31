import { Database } from 'bun:sqlite'
import { chmodSync, existsSync, mkdirSync, renameSync, rmSync } from 'node:fs'
import { join } from 'node:path'

import { activityTimestamp } from '../../../shared/activities'
import {
  CORE_DATA_CONTRACT,
  CORE_DATA_SPEC_VERSION,
  DATASTORE_TABLES
} from '../../../shared/core-data'
import { DOCUMENTS_METADATA_COLUMNS } from '../../../shared/documents'
import { intakeTableName } from '../../../shared/intakes'
import { ACTIVITES_PUBLIC_COLUMNS } from '../../../shared/pii'
import { parseRelocationConfig, RELOCATION_DATE_COLUMNS } from '../../../shared/relocation'
import { normalizeEmail, normalizeTelephone } from '../contacts'
import { readDatastore } from '../datastore-db'
import { ensureDatastoreIndexes } from '../datastore-indexes'
import { readOttoCoreMeta, readOttoCoreSha256InDb } from '../knowledge/knowledge-sources'
import { datastorePaths, onDatastoreRootChange } from '../paths'
import {
  hasQualifications,
  isQualifiedTable,
  qualificationFingerprints,
  QUALIFIED_TABLES
} from '../qualify-model'

const CONTACT_STATUS_COLUMNS = [
  'emails_hard_bounce',
  'emails_soft_bounce',
  'emails_invalides',
  'telephones_rcs',
  'telephones_sms',
  'telephones_non_mobiles'
] as const

export type OttoFingerprints = {
  coreFp: string
  liveFp: string
  etag: string
}

let cachedFpVersion = ''
let cachedFingerprints: OttoFingerprints | null = null
let cachedDiskRoot: string | null = null
let cachedCoreFp: string | null = null
let cachedEtag: string | null = null

function resetSnapshotCache(): void {
  cachedFpVersion = ''
  cachedFingerprints = null
  cachedDiskRoot = null
  cachedCoreFp = null
  cachedEtag = null
}

onDatastoreRootChange(resetSnapshotCache)

function quote(identifier: string): string {
  return `"${identifier.replaceAll('"', '""')}"`
}

function sha256Hex(value: string): string {
  return new Bun.CryptoHasher('sha256').update(value).digest('hex')
}

function tableExists(db: Database, name: string): boolean {
  return (
    db
      .query<{ n: number }, [string]>(
        "SELECT COUNT(*) AS n FROM sqlite_master WHERE type = 'table' AND name = ?"
      )
      .get(name)?.n === 1
  )
}

function canonicalTableExists(db: Database, name: string): boolean {
  return (
    (db
      .query<{ n: number }, [string]>(`SELECT COUNT(*) AS n FROM pragma_table_info(?, 'canonical')`)
      .get(name)?.n ?? 0) > 0
  )
}

function canonicalColumns(db: Database, table: string): Array<{ name: string; type: string }> {
  return db
    .query<{ name: string; type: string }, [string]>(
      `SELECT name, type FROM pragma_table_info(?, 'canonical') ORDER BY cid`
    )
    .all(table)
}

function ottoDirPath(): string {
  return join(datastorePaths().knowledge, 'otto')
}

export function ottoSqlitePath(): string {
  return join(ottoDirPath(), 'otto.sqlite')
}

export function readErpDateRef(): string | null {
  const meta = readOttoCoreMeta()
  if (!meta) return null
  const dates = Object.values(meta.extractions).toSorted()
  return dates.at(-1) ?? null
}

export function listPublishedIntakeTables(db: Database): string[] {
  if (!tableExists(db, 'intakes')) return []
  const rows = db
    .query<{ table_name: string }, []>(
      'SELECT table_name FROM intakes WHERE published_at IS NOT NULL ORDER BY table_name'
    )
    .all()
  const present: string[] = []
  for (const row of rows) {
    const physical = intakeTableName(row.table_name)
    if (tableExists(db, physical)) present.push(physical)
  }
  return present
}

function readPierreRelocationCols(db: Database, schema?: 'canonical'): string[] {
  const prefix = schema ? `${schema}.` : ''
  if (schema ? !canonicalTableExists(db, 'settings') : !tableExists(db, 'settings')) return []
  const row = db
    .query<{ value: Uint8Array }, []>(
      `SELECT value FROM ${prefix}settings WHERE key = 'relocation' LIMIT 1`
    )
    .get()
  if (!row?.value) return []
  try {
    const parsed = parseRelocationConfig(JSON.parse(new TextDecoder().decode(row.value)))
    return RELOCATION_DATE_COLUMNS.filter((col) => parsed.dateSources[col] === 'pierre')
  } catch {
    return []
  }
}

function computeFingerprints(db: Database): OttoFingerprints {
  const coreSha = readOttoCoreSha256InDb(db) ?? ''
  const presentCoreTables = DATASTORE_TABLES.filter((table) => tableExists(db, table))
  const quals = [...qualificationFingerprints(db).entries()]
    .map(([table, fp]) => `${table}=${fp}`)
    .join(';')

  const contactsAgg = tableExists(db, 'contacts')
    ? db
        .query<{ n: number; m: string }, []>(
          "SELECT COUNT(*) AS n, COALESCE(MAX(checked_at), '') AS m FROM contacts"
        )
        .get()
    : null

  const relocRow = tableExists(db, 'settings')
    ? db
        .query<{ value: Uint8Array }, []>(
          "SELECT value FROM settings WHERE key = 'relocation' LIMIT 1"
        )
        .get()
    : null
  const relocConfigHash = relocRow?.value
    ? new Bun.CryptoHasher('sha256').update(relocRow.value).digest('hex')
    : ''

  const relocChanges = tableExists(db, 'activites')
    ? db
        .query<{ n: number; m: string }, []>(
          `SELECT COUNT(*) AS n, COALESCE(MAX(modifie_le), '') AS m
           FROM activites
           WHERE module = 'relocation' AND type = 'changement'`
        )
        .get()
    : null

  const coreFp = sha256Hex(
    JSON.stringify({
      coreSha,
      presentCoreTables,
      quals,
      contacts: contactsAgg ? `${contactsAgg.n}|${contactsAgg.m}` : '',
      relocConfigHash,
      relocChanges: relocChanges ? `${relocChanges.n}|${relocChanges.m}` : ''
    })
  )

  const activitesAgg = tableExists(db, 'activites')
    ? db
        .query<{ n: number; max_id: number; max_mod: string; pending: number }, []>(
          `SELECT COUNT(*) AS n,
                  COALESCE(MAX(id_activite), 0) AS max_id,
                  COALESCE(MAX(modifie_le), '') AS max_mod,
                  COALESCE(SUM(CASE WHEN statut = 'a_envoyer' THEN 1 ELSE 0 END), 0) AS pending
           FROM activites
           WHERE type != 'brouillon_ia'`
        )
        .get()
    : null

  const documentsAgg = tableExists(db, 'documents')
    ? db
        .query<{ n: number; max_mod: string }, []>(
          `SELECT COUNT(*) AS n, COALESCE(MAX(modifie_le), '') AS max_mod
           FROM documents
           WHERE statut = 'valide'`
        )
        .get()
    : null

  const intakeStats: string[] = []
  for (const physical of listPublishedIntakeTables(db)) {
    const agg = db
      .query<{ n: number; max_d: string }, []>(
        `SELECT COUNT(*) AS n, COALESCE(MAX(date_creation), '') AS max_d FROM ${quote(physical)}`
      )
      .get()
    intakeStats.push(`${physical}:${agg?.n ?? 0}:${agg?.max_d ?? ''}`)
  }

  const liveFp = sha256Hex(
    JSON.stringify({
      activites: activitesAgg
        ? `${activitesAgg.n}|${activitesAgg.max_id}|${activitesAgg.max_mod}|${activitesAgg.pending}`
        : '',
      documents: documentsAgg ? `${documentsAgg.n}|${documentsAgg.max_mod}` : '',
      intakes: intakeStats
    })
  )

  const etag = sha256Hex(`${coreFp}|${liveFp}`).slice(0, 32)
  return { coreFp, liveFp, etag }
}

/** O(1) fingerprints memoized against `readDatastore().version`. */
export function getOttoFingerprints(): OttoFingerprints {
  const { db, version } = readDatastore()
  if (cachedFingerprints && cachedFpVersion === version) {
    return cachedFingerprints
  }
  cachedFingerprints = computeFingerprints(db)
  cachedFpVersion = version
  return cachedFingerprints
}

function hydrateFromDiskIfCold(path: string): void {
  const root = datastorePaths().root
  if (cachedDiskRoot !== root) {
    cachedDiskRoot = root
    cachedCoreFp = null
    cachedEtag = null
  }
  if (cachedCoreFp !== null && cachedEtag !== null) return
  if (!existsSync(path)) return

  let db: Database | null = null
  try {
    db = new Database(path, { readonly: true })
    const row = db
      .query<{ core_fp: string; etag: string }, []>(
        'SELECT core_fp, etag FROM "_otto_meta" LIMIT 1'
      )
      .get()
    if (row?.core_fp && row?.etag) {
      cachedCoreFp = row.core_fp
      cachedEtag = row.etag
    }
  } catch {
    // Corrupt or obsolete file will be rebuilt atomically.
  } finally {
    db?.close()
  }
}

function splitLines(value: unknown): string[] {
  if (typeof value !== 'string' || !value.trim()) return []
  return value
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean)
}

function joinUnique(values: string[]): string | null {
  return values.length > 0 ? [...new Set(values)].join('\n') : null
}

function copyEnrichedBaux(db: Database): void {
  const baseCols = canonicalColumns(db, 'baux')
  if (baseCols.length === 0) return

  const pierreCols = readPierreRelocationCols(db, 'canonical')
  const colNames = baseCols.map((col) => col.name)
  const colTypes = new Map(baseCols.map((col) => [col.name, col.type || 'TEXT']))

  for (const col of pierreCols) {
    if (!colTypes.has(col)) {
      colNames.push(col)
      colTypes.set(col, 'TEXT')
    }
  }
  for (const col of CONTACT_STATUS_COLUMNS) {
    if (!colTypes.has(col)) {
      colNames.push(col)
      colTypes.set(col, 'TEXT')
    }
  }

  const defs = colNames
    .map((col) => {
      const sqlType = colTypes.get(col) ?? 'TEXT'
      const pk = col === 'id_bail' ? ' PRIMARY KEY NOT NULL' : ''
      return `${quote(col)} ${sqlType}${pk}`
    })
    .join(', ')
  db.run(`CREATE TABLE main."baux" (${defs})`)

  // 1) Relocation PIERRE-owned date overrides (1 single SQL query, zero chunking)
  const overrides = new Map<string, Record<string, unknown>>()
  if (pierreCols.length > 0 && canonicalTableExists(db, 'activites')) {
    const colPlaceholders = pierreCols.map(() => '?').join(', ')
    const changes = db
      .query<{ id_bail: string; objet: string; details: string | null }, string[]>(
        `SELECT id_bail, objet, details
         FROM canonical."activites"
         WHERE module = 'relocation'
           AND type = 'changement'
           AND id_bail IS NOT NULL
           AND objet IN (${colPlaceholders})
         ORDER BY date_heure ASC, id_activite ASC`
      )
      .all(...pierreCols)

    for (const change of changes) {
      if (!change.details) continue
      try {
        const parsed = JSON.parse(change.details) as { apres?: unknown }
        if ('apres' in parsed) {
          let entry = overrides.get(change.id_bail)
          if (!entry) {
            entry = {}
            overrides.set(change.id_bail, entry)
          }
          entry[change.objet] = parsed.apres ?? null
        }
      } catch {
        // Ignore malformed details JSON.
      }
    }
  }

  // 2) Contact statuses loaded in one pass
  const statusByAddress = new Map<string, string>()
  if (canonicalTableExists(db, 'contacts')) {
    const stmt = db.query<{ address: string; status: string }, []>(
      'SELECT address, status FROM canonical."contacts"'
    )
    for (const row of stmt.iterate()) {
      statusByAddress.set(row.address, row.status)
    }
  }

  const baseSelect = baseCols.map((col) => quote(col.name)).join(', ')
  const insertCols = colNames.map(quote).join(', ')
  const placeholders = colNames.map(() => '?').join(', ')
  const insertStmt = db.prepare(`INSERT INTO main."baux" (${insertCols}) VALUES (${placeholders})`)
  const readStmt = db.query<Record<string, unknown>, []>(
    `SELECT ${baseSelect} FROM canonical."baux"`
  )

  try {
    for (const row of readStmt.iterate()) {
      const bailId = typeof row['id_bail'] === 'string' ? row['id_bail'] : null
      for (const col of pierreCols) {
        if (!(col in row)) row[col] = null
      }
      if (bailId) {
        const entry = overrides.get(bailId)
        if (entry) {
          for (const [col, val] of Object.entries(entry)) {
            row[col] = val
          }
        }
      }

      const hardBounce: string[] = []
      const softBounce: string[] = []
      const invalidEmails: string[] = []
      const rcsPhones: string[] = []
      const smsPhones: string[] = []
      const nonMobilePhones: string[] = []

      for (const raw of splitLines(row['emails_titulaires'])) {
        const norm = normalizeEmail(raw)
        const status = norm.value.includes('@') ? statusByAddress.get(norm.value) : undefined
        if (status === 'hard_bounce') hardBounce.push(norm.value)
        else if (status === 'soft_bounce') softBounce.push(norm.value)
        else if (status === 'invalid' || norm.status === 'invalid') {
          invalidEmails.push(norm.value || raw)
        }
      }

      for (const raw of splitLines(row['telephones_titulaires'])) {
        const norm = normalizeTelephone(raw)
        const status =
          norm.value && !norm.value.includes('@') ? statusByAddress.get(norm.value) : undefined
        const effective = status ?? (norm.status === 'invalid' ? 'invalid' : undefined)
        if (effective === 'rcs_compatible') rcsPhones.push(norm.value)
        else if (effective === 'sms_compatible') smsPhones.push(norm.value)
        else if (effective === 'invalid') nonMobilePhones.push(norm.value || raw)
      }

      row['emails_hard_bounce'] = joinUnique(hardBounce)
      row['emails_soft_bounce'] = joinUnique(softBounce)
      row['emails_invalides'] = joinUnique(invalidEmails)
      row['telephones_rcs'] = joinUnique(rcsPhones)
      row['telephones_sms'] = joinUnique(smsPhones)
      row['telephones_non_mobiles'] = joinUnique(nonMobilePhones)

      const bindValues = colNames.map((col) => {
        const val = row[col]
        if (val === undefined || val === null) return null
        if (typeof val === 'string' || typeof val === 'number') return val
        if (typeof val === 'boolean') return val ? 1 : 0
        return JSON.stringify(val)
      })
      insertStmt.run(...bindValues)
    }
  } finally {
    insertStmt.finalize()
  }
}

function copyCoreTable(db: Database, table: string, primaryKey: string): void {
  if (!canonicalTableExists(db, table)) return
  if (table === 'baux') {
    copyEnrichedBaux(db)
    return
  }

  const baseCols = canonicalColumns(db, table)
  if (baseCols.length === 0) return

  const quotedTable = quote(table)
  const qualSpec = isQualifiedTable(table) ? QUALIFIED_TABLES[table] : undefined
  if (
    qualSpec &&
    canonicalTableExists(db, 'model_qualifications') &&
    hasQualifications(db, qualSpec.table, 'canonical')
  ) {
    const qualKeys: readonly string[] = qualSpec.fields
    const qualSet = new Set<string>([...qualKeys, 'model_version'])
    const keptBase = baseCols.filter((col) => !qualSet.has(col.name))
    const defs = [
      ...keptBase.map((col) => {
        const pk = col.name === primaryKey ? ' PRIMARY KEY NOT NULL' : ''
        return `${quote(col.name)} ${col.type || 'TEXT'}${pk}`
      }),
      ...qualKeys.map((key) => `${quote(key)} TEXT`),
      '"model_version" TEXT'
    ].join(', ')
    const insertCols = [
      ...keptBase.map((col) => quote(col.name)),
      ...qualKeys.map((key) => quote(key)),
      '"model_version"'
    ].join(', ')
    const selectCols = [
      ...keptBase.map((col) => `t.${quote(col.name)}`),
      ...qualKeys.map((key) => `json_extract(q.output, '$.${key}')`),
      'q."model_version"'
    ].join(', ')

    db.run(`CREATE TABLE main.${quotedTable} (${defs})`)
    db.run(
      `INSERT INTO main.${quotedTable} (${insertCols})
       SELECT ${selectCols}
       FROM canonical.${quotedTable} t
       LEFT JOIN canonical."model_qualifications" q
         ON q."table_name" = ? AND q."item_id" = t.${quote(primaryKey)}`,
      [qualSpec.table]
    )
    return
  }

  const defs = baseCols
    .map((col) => {
      const pk = col.name === primaryKey ? ' PRIMARY KEY NOT NULL' : ''
      return `${quote(col.name)} ${col.type || 'TEXT'}${pk}`
    })
    .join(', ')
  const colList = baseCols.map((col) => quote(col.name)).join(', ')
  db.run(`CREATE TABLE main.${quotedTable} (${defs})`)
  db.run(
    `INSERT INTO main.${quotedTable} (${colList}) SELECT ${colList} FROM canonical.${quotedTable}`
  )
}

function copyActivitesTable(db: Database): void {
  if (!canonicalTableExists(db, 'activites')) return
  const colTypes: Record<string, string> = {
    id_activite: 'INTEGER PRIMARY KEY NOT NULL',
    id_fil: 'INTEGER'
  }
  const defs = ACTIVITES_PUBLIC_COLUMNS.map(
    (col) => `${quote(col)} ${colTypes[col] ?? 'TEXT'}`
  ).join(', ')
  const colList = ACTIVITES_PUBLIC_COLUMNS.map(quote).join(', ')
  db.run(`CREATE TABLE main."activites" (${defs})`)
  db.run(
    `INSERT INTO main."activites" (${colList})
     SELECT ${colList}
     FROM canonical."activites"
     WHERE "type" != 'brouillon_ia'`
  )
  db.run('CREATE INDEX idx_activites_modifie_le ON "activites"("modifie_le")')
  db.run(
    'CREATE INDEX idx_activites_dossier ON "activites"("module", "id_dossier", "date_heure" DESC, "id_activite" DESC)'
  )
  db.run(
    'CREATE INDEX idx_activites_bail ON "activites"("id_bail", "date_heure" DESC, "id_activite" DESC) WHERE "id_bail" IS NOT NULL'
  )
  db.run(
    `CREATE INDEX idx_activites_erp_queue ON "activites"("canal", "statut", "id_activite") WHERE "type" = 'message_sortant'`
  )
}

function copyDocumentsTable(db: Database): void {
  if (!canonicalTableExists(db, 'documents')) return
  const colTypes: Record<string, string> = {
    id_document: 'TEXT PRIMARY KEY NOT NULL',
    id_activite: 'INTEGER',
    taille_octets: 'INTEGER NOT NULL'
  }
  const defs = DOCUMENTS_METADATA_COLUMNS.map(
    (col) => `${quote(col)} ${colTypes[col] ?? 'TEXT'}`
  ).join(', ')
  const colList = DOCUMENTS_METADATA_COLUMNS.map(quote).join(', ')
  db.run(`CREATE TABLE main."documents" (${defs})`)
  db.run(
    `INSERT INTO main."documents" (${colList})
     SELECT ${colList}
     FROM canonical."documents"
     WHERE "statut" = 'valide'`
  )
  db.run('CREATE INDEX idx_documents_modifie_le ON "documents"("modifie_le")')
  db.run(
    'CREATE INDEX idx_documents_dossier ON "documents"("module", "id_dossier", "date_heure" DESC)'
  )
}

function copyPublishedIntakes(db: Database): void {
  if (!canonicalTableExists(db, 'intakes')) return
  const published = db
    .query<{ table_name: string }, []>(
      'SELECT table_name FROM canonical."intakes" WHERE published_at IS NOT NULL ORDER BY table_name'
    )
    .all()
  for (const row of published) {
    const physical = intakeTableName(row.table_name)
    if (!canonicalTableExists(db, physical)) continue
    const cols = canonicalColumns(db, physical).filter(
      (col) => col.type.trim().toUpperCase() !== 'BLOB'
    )
    if (cols.length === 0) continue
    const quoted = quote(physical)
    const defs = cols
      .map((col) => {
        const pk = col.name === 'id' ? ' PRIMARY KEY NOT NULL' : ''
        return `${quote(col.name)} ${col.type || 'TEXT'}${pk}`
      })
      .join(', ')
    const colList = cols.map((col) => quote(col.name)).join(', ')
    db.run(`CREATE TABLE main.${quoted} (${defs})`)
    db.run(`INSERT INTO main.${quoted} (${colList}) SELECT ${colList} FROM canonical.${quoted}`)
    if (cols.some((col) => col.name === 'date_creation')) {
      db.run(
        `CREATE INDEX ${quote(`idx_${physical}_date_creation`)} ON ${quoted}("date_creation" DESC)`
      )
    }
  }
}

/**
 * Synchronous atomic build of `<knowledge>/otto/otto.sqlite` (temp + journal DELETE + rename).
 */
function buildOttoSqlite(fingerprints = getOttoFingerprints()): string {
  const dir = ottoDirPath()
  mkdirSync(dir, { recursive: true, mode: 0o700 })
  chmodSync(dir, 0o700)

  const finalPath = ottoSqlitePath()
  const tmpPath = join(dir, `.otto-${Bun.randomUUIDv7()}.tmp.sqlite`)
  const erpDateRef = readErpDateRef()
  const generatedAt = activityTimestamp()

  let db: Database | null = null
  let attached = false
  try {
    db = new Database(tmpPath, { create: true })
    db.run('PRAGMA journal_mode = OFF')
    db.run('PRAGMA synchronous = OFF')
    db.run('PRAGMA temp_store = MEMORY')
    db.run('ATTACH DATABASE ? AS canonical', [datastorePaths().database])
    attached = true

    db.run('BEGIN')
    try {
      for (const contract of CORE_DATA_CONTRACT) {
        copyCoreTable(db, contract.table, contract.primaryKey)
      }
      copyActivitesTable(db)
      copyDocumentsTable(db)
      copyPublishedIntakes(db)
      ensureDatastoreIndexes(db)

      db.run(
        `CREATE TABLE main."_otto_meta" (
          erp_date_ref TEXT,
          generated_at TEXT NOT NULL,
          core_fp TEXT NOT NULL,
          etag TEXT NOT NULL,
          spec_version TEXT NOT NULL
        )`
      )
      db.run(
        `INSERT INTO main."_otto_meta" (erp_date_ref, generated_at, core_fp, etag, spec_version)
         VALUES (?, ?, ?, ?, ?)`,
        [erpDateRef, generatedAt, fingerprints.coreFp, fingerprints.etag, CORE_DATA_SPEC_VERSION]
      )
      db.run('COMMIT')
    } catch (error) {
      if (db.inTransaction) db.run('ROLLBACK')
      throw error
    }

    db.run('DETACH DATABASE canonical')
    attached = false
    db.run('PRAGMA journal_mode = DELETE')
    db.close()
    db = null

    chmodSync(tmpPath, 0o600)
    renameSync(tmpPath, finalPath)

    cachedDiskRoot = datastorePaths().root
    cachedCoreFp = fingerprints.coreFp
    cachedEtag = fingerprints.etag
    return finalPath
  } catch (error) {
    if (db) {
      if (attached) {
        try {
          db.run('DETACH DATABASE canonical')
        } catch {
          // Best-effort detach before close.
        }
      }
      try {
        db.close()
      } catch {
        // Best-effort close before cleanup.
      }
    }
    rmSync(tmpPath, { force: true })
    throw error
  }
}

/** Ensures `otto.sqlite` is fresh for Core tables (`coreFp`), zero rebuild on live writes. */
export function ensureOttoCorePath(): string {
  const path = ottoSqlitePath()
  const fingerprints = getOttoFingerprints()
  hydrateFromDiskIfCold(path)
  if (cachedCoreFp !== fingerprints.coreFp || !existsSync(path)) {
    return buildOttoSqlite(fingerprints)
  }
  return path
}

function etagMatches(ifNoneMatch: string | undefined, etag: string): boolean {
  if (!ifNoneMatch) return false
  for (const part of ifNoneMatch.split(',')) {
    const trimmed = part.trim()
    if (!trimmed) continue
    if (trimmed === '*') return true
    const bare = trimmed.replace(/^W\//u, '').replace(/^"(.*)"$/u, '$1')
    if (bare === etag) return true
  }
  return false
}

/** Ensures `otto.sqlite` is fresh for `GET /otto/db`, returning 304 before any disk I/O. */
export function ensureOttoDb(
  ifNoneMatch?: string
): { notModified: true; etag: string } | { notModified: false; path: string; etag: string } {
  const fingerprints = getOttoFingerprints()
  if (etagMatches(ifNoneMatch, fingerprints.etag)) {
    return { notModified: true, etag: fingerprints.etag }
  }
  const path = ottoSqlitePath()
  hydrateFromDiskIfCold(path)
  if (cachedEtag !== fingerprints.etag || !existsSync(path)) {
    buildOttoSqlite(fingerprints)
  }
  return { notModified: false, path, etag: fingerprints.etag }
}
