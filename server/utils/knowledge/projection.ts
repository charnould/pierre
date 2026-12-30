import { Database } from 'bun:sqlite'
import { existsSync, mkdirSync, renameSync, rmSync, statSync } from 'node:fs'
import { mkdir, readdir, rm } from 'node:fs/promises'
import { basename, join } from 'node:path'

import { AI_READABLE_ACTIVITY_MODULES, type KnowledgeVisibility } from '../../../shared/access'
import { type ActivityModule } from '../../../shared/activities'
import {
  coreDataContractForFilename,
  DATASTORE_TABLES,
  parseCoreMeta
} from '../../../shared/core-data'
import { sha512Hex } from '../../../shared/crypto'
import { intakeTableName } from '../../../shared/intakes'
import { isKnowledgeSourceConfigured, normalizeKnowledgeName } from '../../../shared/knowledge'
import {
  ACTIVITES_PUBLIC_COLUMNS,
  isActivitesInternalColumn,
  isPiiColumn
} from '../../../shared/pii'
import { buildSqliteReadme } from '../../../shared/sqlite-readme'
import { version } from '../../package.json' with { type: 'json' }
import { readDatastore } from '../datastore-db'
import { COMMUNITY_KNOWLEDGE_DIR, datastorePaths } from '../paths'
import {
  qualificationFingerprints,
  qualificationOutputKeys,
  QUALIFIED_TABLES,
  qualifyMissingPrestationsTravaux,
  qualifyMissingReclamations
} from '../qualify-model'
import { timezone } from '../setup-store'
import { coreDataFingerprint, knowledgeOutputName } from './catalog-rules'
import type { KnowledgeSource } from './catalog-schema'
import { listKnowledgeSourceContentsInDb, readOttoCoreMetaBytesInDb } from './knowledge-sources'
import { pruneExpiredOttoSessions } from './otto-staging'
import { sourceTableName } from './source-tables'

const PROJECTION_EPOCH = `${version}:projection-1`
export const MAX_PROJECTION_CACHE_ENTRIES = 16
export const ACTIVITES_SWR_MS = 60_000
const PROJECTIONS_DIR_NAME = 'projections'

export type KnowledgeProjectionSpec = {
  projectionKey: string
  includeRecords: boolean
  allowedActivitesModules: readonly ActivityModule[]
  includeReference: boolean
  visibilities: readonly Exclude<KnowledgeVisibility, 'restricted'>[]
  restrictedSourceIds: readonly string[]
}

export type KnowledgeProjectionResult = {
  dbPath: string
  fingerprint: string
  readme: string
  tableNames: ReadonlySet<string>
}

export type ProfileDocument = {
  filename: string
  content: string
  url: string | null
}

export type ProfileSqlTable = {
  source: string
  target: string
}

export type ProfileActivitesOptions = {
  allowedModules: readonly ActivityModule[]
  timeZone: string
}

type CachedProjectionEntry = KnowledgeProjectionResult & {
  projectionKey: string
  staticFingerprint: string
  activitesStamp: string
  builtAtMs: number
}

function quote(identifier: string): string {
  return `"${identifier.replaceAll('"', '""')}"`
}

export function computeProjectionKey(
  input: Omit<KnowledgeProjectionSpec, 'projectionKey'>
): string {
  const normalized = {
    includeRecords: input.includeRecords,
    allowedActivitesModules: [...new Set(input.allowedActivitesModules)].toSorted(),
    includeReference: input.includeReference,
    visibilities: [...new Set(input.visibilities)].toSorted(),
    restrictedSourceIds: [...new Set(input.restrictedSourceIds)].toSorted()
  }
  if (
    !normalized.includeRecords &&
    normalized.allowedActivitesModules.length === 0 &&
    normalized.includeReference &&
    normalized.visibilities.length === 1 &&
    normalized.visibilities[0] === 'public' &&
    normalized.restrictedSourceIds.length === 0
  ) {
    return 'public'
  }
  return `view-${sha512Hex(JSON.stringify(normalized)).slice(0, 16)}`
}

export function documentParts(raw: string): {
  content: string
  url: string | null
} {
  const match = raw.match(/^---\n([\s\S]*?)\n---\n+/)
  if (!match) return { content: raw, url: null }
  const url = match[1]?.match(/^url:\s*(.+)$/m)?.[1]?.trim() ?? null
  return { content: raw.slice(match[0].length), url }
}

let communityCache: Promise<ProfileDocument[]> | null = null

function communityDocuments(): Promise<ProfileDocument[]> {
  communityCache ??= (async () => {
    const root = COMMUNITY_KNOWLEDGE_DIR
    const documents: ProfileDocument[] = []
    for await (const path of new Bun.Glob('**/*.md').scan({
      cwd: root,
      onlyFiles: true
    })) {
      const filename = normalizeKnowledgeName(basename(path, '.md'))
      if (!filename) continue
      documents.push({
        filename,
        ...documentParts(await Bun.file(join(root, path)).text())
      })
    }
    documents.sort((left, right) => left.filename.localeCompare(right.filename, 'fr'))
    return documents
  })()
  return communityCache
}

function canonicalTableExists(db: Database, table: string): boolean {
  return (
    (db
      .query<{ n: number }, [string]>(`SELECT COUNT(*) AS n FROM pragma_table_info(?, 'canonical')`)
      .get(table)?.n ?? 0) > 0
  )
}

function mainTableExists(db: Database, table: string): boolean {
  return (
    db
      .query<{ n: number }, [string]>(
        `SELECT COUNT(*) AS n FROM sqlite_master WHERE type = 'table' AND name = ?`
      )
      .get(table)?.n === 1
  )
}

function intakePiiColumns(db: Database, sourceTable: string): Set<string> {
  const excluded = new Set<string>()
  if (!canonicalTableExists(db, 'intakes')) return excluded
  const row = db
    .query<{ column_types: string }, [string]>(
      `SELECT column_types FROM canonical.intakes WHERE table_name = ? LIMIT 1`
    )
    .get(sourceTable)
  if (!row?.column_types) return excluded
  try {
    const types = JSON.parse(row.column_types) as Record<string, unknown>
    for (const [col, kind] of Object.entries(types)) {
      if (kind === 'email' || kind === 'phone') excluded.add(col)
    }
  } catch {
    // Ignore malformed metadata
  }
  return excluded
}

function copySqlTable(db: Database, table: ProfileSqlTable): boolean {
  const intakeExcluded = intakePiiColumns(db, table.source)
  const columns = db
    .query<{ name: string; type: string; pk: number }, [string]>(
      `SELECT name, type, pk FROM pragma_table_info(?, 'canonical') ORDER BY cid`
    )
    .all(table.source)
    .filter(
      (column) =>
        column.type.trim().toUpperCase() !== 'BLOB' &&
        !isPiiColumn(column.name) &&
        !intakeExcluded.has(column.name)
    )
  if (columns.length === 0) return false

  const target = quote(table.target)
  const source = `canonical.${quote(table.source)}`

  // Project qualified Core Data tables (CARL on reclamations, MARIO on prestations_travaux) in SQLite C.
  const qualSpec = table.source === table.target ? QUALIFIED_TABLES[table.source] : undefined
  if (qualSpec && canonicalTableExists(db, 'model_qualifications')) {
    const qualKeys = qualificationOutputKeys(db, qualSpec.model, {
      schema: 'canonical',
      knownOrder: qualSpec.knownOrder
    })
    if (qualKeys.length > 0) {
      const qualSet = new Set<string>(qualKeys)
      const baseCols = columns.filter((col) => !qualSet.has(col.name))
      const defs = [
        ...baseCols.map((col) => `${quote(col.name)} ${col.type || 'TEXT'}`),
        ...qualKeys.map((key) => `${quote(key)} TEXT`)
      ].join(', ')
      const insertCols = [
        ...baseCols.map((col) => quote(col.name)),
        ...qualKeys.map((key) => quote(key))
      ].join(', ')
      const selectCols = [
        ...baseCols.map((col) => `t.${quote(col.name)}`),
        ...qualKeys.map((key) => `json_extract(q.output, '$.${key}')`)
      ].join(', ')
      db.run(`CREATE TABLE ${target} (${defs})`)
      db.run(
        `INSERT INTO ${target} (${insertCols})
         SELECT ${selectCols}
         FROM ${source} t
         LEFT JOIN canonical.model_qualifications q
           ON q.model = '${qualSpec.model}' AND q.item_id = t.${quote(qualSpec.idCol)}`
      )
      return true
    }
  }

  const definitions = columns
    .map((column) => `${quote(column.name)} ${column.type || 'TEXT'}`)
    .join(', ')
  const names = columns.map((column) => quote(column.name)).join(', ')
  db.run(`CREATE TABLE ${target} (${definitions})`)
  db.run(`INSERT INTO ${target} (${names}) SELECT ${names} FROM ${source}`)
  return true
}

function utcToLocalIso(utcIso: string, formatter: Intl.DateTimeFormat): string {
  const date = new Date(utcIso)
  if (Number.isNaN(date.getTime())) return utcIso
  return formatter.format(date).replace(' ', 'T')
}

function localizeActiviteDetails(
  raw: string | null,
  formatter: Intl.DateTimeFormat
): string | null {
  if (!raw || !raw.includes('historique_statuts')) return raw
  try {
    const parsed = JSON.parse(raw) as Record<string, unknown>
    const history = parsed['historique_statuts']
    if (!Array.isArray(history)) return raw
    parsed['historique_statuts'] = (history as unknown[]).map((entry): unknown => {
      if (
        entry &&
        typeof entry === 'object' &&
        typeof (entry as Record<string, unknown>)['date_heure'] === 'string'
      ) {
        const record = entry as Record<string, unknown>
        return {
          ...record,
          date_heure: utcToLocalIso(String(record['date_heure']), formatter)
        }
      }
      return entry
    })
    return JSON.stringify(parsed)
  } catch {
    return raw
  }
}

function copyActivitesTable(db: Database, options: ProfileActivitesOptions): boolean {
  if (options.allowedModules.length === 0 || !canonicalTableExists(db, 'activites')) return false
  const publicCols = ACTIVITES_PUBLIC_COLUMNS.filter((col) => !isActivitesInternalColumn(col))
  const colTypes: Record<string, string> = {
    id_activite: 'INTEGER PRIMARY KEY',
    id_fil: 'INTEGER'
  }
  const defs = publicCols.map((col) => `${quote(col)} ${colTypes[col] ?? 'TEXT'}`).join(', ')
  db.run(`CREATE TABLE "activites" (${defs})`)

  const selectNames = publicCols.map(quote).join(', ')
  const placeholders = options.allowedModules.map(() => '?').join(', ')
  const rows = db
    .query<Record<string, string | number | null>, string[]>(
      `SELECT ${selectNames}
       FROM canonical."activites"
       WHERE "type" != 'brouillon_ia'
         AND COALESCE("statut", '') != 'signale'
         AND "module" IN (${placeholders})`
    )
    .all(...options.allowedModules)

  const formatter = new Intl.DateTimeFormat('sv-SE', {
    timeZone: options.timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hourCycle: 'h23'
  })

  const insertMarks = publicCols.map(() => '?').join(', ')
  const insert = db.prepare(`INSERT INTO "activites" (${selectNames}) VALUES (${insertMarks})`)
  try {
    for (const row of rows) {
      const values = publicCols.map((col) => {
        const val = row[col] ?? null
        if ((col === 'date_heure' || col === 'modifie_le') && typeof val === 'string') {
          return utcToLocalIso(val, formatter)
        }
        if (col === 'details' && typeof val === 'string') {
          return localizeActiviteDetails(val, formatter)
        }
        return val
      })
      insert.run(...values)
    }
  } finally {
    insert.finalize()
  }

  db.run(
    'CREATE INDEX idx_activites_bail ON "activites"("id_bail", "date_heure" DESC, "id_activite" DESC) WHERE "id_bail" IS NOT NULL'
  )
  db.run(
    'CREATE INDEX idx_activites_lot ON "activites"("id_lot", "date_heure" DESC, "id_activite" DESC) WHERE "id_lot" IS NOT NULL'
  )
  db.run(
    'CREATE INDEX idx_activites_dossier ON "activites"("module", "id_dossier", "date_heure" DESC, "id_activite" DESC)'
  )
  db.run(
    `CREATE INDEX idx_activites_changements ON "activites"("module", "objet", "id_dossier", "date_heure" DESC, "id_activite" DESC) WHERE "type" = 'changement'`
  )
  return true
}

export function buildKnowledgeDatabase(options: {
  path: string
  datastorePath: string
  sqlTables: readonly ProfileSqlTable[]
  documents: readonly ProfileDocument[]
  fingerprint: string
  staticFingerprint?: string
  activitesStamp?: string
  tableDescriptions?: ReadonlyMap<string, string>
  documentDescriptions?: ReadonlyMap<string, string>
  activites?: ProfileActivitesOptions
}): { readme: string; tableNames: ReadonlySet<string> } {
  const db = new Database(options.path, { create: true })
  let readme = ''
  const copiedTargets = new Set<string>()
  try {
    db.run('PRAGMA busy_timeout = 5000')
    db.run('PRAGMA journal_mode = OFF')
    db.run('PRAGMA synchronous = OFF')
    db.run('PRAGMA temp_store = MEMORY')
    db.run('PRAGMA cache_size = -65536')
    const attached = options.datastorePath.replaceAll("'", "''")
    db.run(`ATTACH DATABASE '${attached}' AS canonical`)
    db.transaction(() => {
      for (const table of options.sqlTables) {
        if (copySqlTable(db, table)) copiedTargets.add(table.target)
      }
      // Guarantee `communes` accompanies `patrimoine` (FK target of code_commune_insee).
      if (
        copiedTargets.has('patrimoine') &&
        !copiedTargets.has('communes') &&
        canonicalTableExists(db, 'communes')
      ) {
        if (copySqlTable(db, { source: 'communes', target: 'communes' })) {
          copiedTargets.add('communes')
        }
      }
      if (copiedTargets.has('communes')) {
        db.run(
          'CREATE UNIQUE INDEX IF NOT EXISTS idx_communes_code_commune_insee ON "communes"("code_commune_insee")'
        )
      }
      if (options.activites && !copiedTargets.has('activites')) {
        if (copyActivitesTable(db, options.activites)) {
          copiedTargets.add('activites')
        }
      }
      db.run('DROP TABLE IF EXISTS documents')
      db.run(
        `CREATE VIRTUAL TABLE documents USING fts5(content, filename UNINDEXED, url UNINDEXED, tokenize = "unicode61 remove_diacritics 2 tokenchars '-'")`
      )
      const insert = db.prepare('INSERT INTO documents (content, filename, url) VALUES (?, ?, ?)')
      try {
        for (const document of options.documents) {
          insert.run(document.content, document.filename, document.url)
        }
      } finally {
        insert.finalize()
      }
      if (options.documents.length > 0) copiedTargets.add('documents')

      readme =
        buildSqliteReadme(db, {
          ...(options.tableDescriptions ? { tableDescriptions: options.tableDescriptions } : {}),
          ...(options.documentDescriptions
            ? { documentDescriptions: options.documentDescriptions }
            : {})
        })?.trim() ?? ''
      db.run('DROP TABLE IF EXISTS _readme')
      db.run('CREATE TABLE _readme (content TEXT)')
      db.run('INSERT INTO _readme (content) VALUES (?)', [readme || null])
      db.run('DROP TABLE IF EXISTS _build')
      db.run(
        'CREATE TABLE _build (fingerprint TEXT NOT NULL, static_fingerprint TEXT NOT NULL, activites_stamp TEXT NOT NULL)'
      )
      db.run(
        'INSERT INTO _build (fingerprint, static_fingerprint, activites_stamp) VALUES (?, ?, ?)',
        [
          options.fingerprint,
          options.staticFingerprint ?? options.fingerprint,
          options.activitesStamp ?? ''
        ]
      )
    }).immediate()
    db.run('DETACH DATABASE canonical')
  } finally {
    db.close()
  }
  return { readme, tableNames: copiedTargets }
}

function assertKnowledgeDatabase(path: string): void {
  const db = new Database(path, { readonly: true })
  try {
    const check = db.query<{ quick_check: string }, []>('PRAGMA quick_check').get()
    if (check?.quick_check !== 'ok') throw new Error(`Invalid knowledge database: ${path}`)
    const readme = db
      .query<{ n: number }, []>(
        `SELECT COUNT(*) AS n FROM sqlite_master WHERE type = 'table' AND name = '_readme'`
      )
      .get()
    if (readme?.n !== 1) throw new Error(`Knowledge database has no _readme: ${path}`)
  } finally {
    db.close()
  }
}

function projectionsRoot(): string {
  return join(datastorePaths().knowledge, PROJECTIONS_DIR_NAME)
}

function projectionFilePath(projectionKey: string): string {
  return join(projectionsRoot(), `${projectionKey}.sqlite`)
}

// ---------------------------------------------------------------------------
// In-memory LRU + singleflight state (scoped to current projectionsRoot)
// ---------------------------------------------------------------------------

let cacheRoot: string | null = null
const lruEntries = new Map<string, CachedProjectionEntry>()
const inflightBuilds = new Map<string, Promise<CachedProjectionEntry>>()

function syncCacheRoot(): string {
  const root = projectionsRoot()
  if (cacheRoot !== root) {
    lruEntries.clear()
    inflightBuilds.clear()
    cacheRoot = root
  }
  return root
}

function touchLru(entry: CachedProjectionEntry): void {
  lruEntries.delete(entry.projectionKey)
  lruEntries.set(entry.projectionKey, entry)
}

function evictOverflowLru(): void {
  if (lruEntries.size <= MAX_PROJECTION_CACHE_ENTRIES) return
  for (const [key, entry] of lruEntries) {
    if (lruEntries.size <= MAX_PROJECTION_CACHE_ENTRIES) break
    if (inflightBuilds.has(key)) continue
    lruEntries.delete(key)
    try {
      rmSync(entry.dbPath, { force: true })
    } catch {
      // Best-effort eviction; already hardlinked inodes stay valid.
    }
  }
}

function readDiskProjectionEntry(
  projectionKey: string,
  dbPath: string
): CachedProjectionEntry | null {
  if (!existsSync(dbPath)) return null
  let builtAtMs: number
  try {
    builtAtMs = statSync(dbPath).mtimeMs
  } catch {
    return null
  }
  let db: Database
  try {
    db = new Database(dbPath, { readonly: true })
  } catch {
    return null
  }
  try {
    const tables = db
      .query<{ name: string }, []>(`SELECT name FROM sqlite_master WHERE type = 'table'`)
      .all()
      .map((row) => row.name)
    const tableSet = new Set(tables)
    if (!tableSet.has('_build') || !tableSet.has('_readme')) return null
    const buildRow = db
      .query<{ fingerprint: string; static_fingerprint: string; activites_stamp: string }, []>(
        'SELECT fingerprint, static_fingerprint, activites_stamp FROM _build LIMIT 1'
      )
      .get()
    if (!buildRow?.fingerprint || !buildRow.static_fingerprint) return null
    const readmeRow = db
      .query<{ content: string | null }, []>('SELECT content FROM _readme LIMIT 1')
      .get()
    const userTables = new Set(
      tables.filter(
        (name) =>
          !name.startsWith('sqlite_') &&
          !name.startsWith('_') &&
          !name.endsWith('_config') &&
          !name.endsWith('_content') &&
          !name.endsWith('_data') &&
          !name.endsWith('_docsize') &&
          !name.endsWith('_idx')
      )
    )
    return {
      projectionKey,
      dbPath,
      fingerprint: buildRow.fingerprint,
      staticFingerprint: buildRow.static_fingerprint,
      activitesStamp: buildRow.activites_stamp ?? '',
      builtAtMs,
      readme: readmeRow?.content?.trim() ?? '',
      tableNames: userTables
    }
  } catch {
    return null
  } finally {
    db.close()
  }
}

function resolveProjectionTimeZone(db: Database): string {
  try {
    const raw = readOttoCoreMetaBytesInDb(db)
    if (raw) {
      const parsed = parseCoreMeta(new TextDecoder().decode(raw))
      if (parsed.ok) return parsed.meta.fuseau_horaire_iana
    }
  } catch {
    // Fallback to instance timezone.
  }
  return timezone()
}

function selectSourcesForSpec(
  allSources: ReadonlyArray<KnowledgeSource & { content: string | null }>,
  spec: KnowledgeProjectionSpec
): Array<KnowledgeSource & { content: string | null }> {
  const visSet = new Set<string>(spec.visibilities)
  const restrictedSet = new Set<string>(spec.restrictedSourceIds)
  return allSources.filter((source) => {
    if (!isKnowledgeSourceConfigured(source)) return false
    if (coreDataContractForFilename(source.originalName) !== null) return false
    if (source.visibility === 'restricted') {
      return restrictedSet.has(source.id)
    }
    return visSet.has(source.visibility) || restrictedSet.has(source.id)
  })
}

function computeStamps(
  db: Database,
  spec: KnowledgeProjectionSpec,
  allSources: ReadonlyArray<KnowledgeSource & { content: string | null }>,
  selectedSources: ReadonlyArray<KnowledgeSource & { content: string | null }>
): { staticFingerprint: string; activitesStamp: string; fingerprint: string } {
  const presentCoreTables = spec.includeRecords
    ? DATASTORE_TABLES.filter((table) => mainTableExists(db, table))
    : []
  const coreFp = spec.includeRecords
    ? `${coreDataFingerprint(allSources)}:${presentCoreTables.join(',')}`
    : ''

  const qualStamps: Record<string, string> = {}
  if (spec.includeRecords) {
    const allQuals = qualificationFingerprints(db)
    if (presentCoreTables.includes('reclamations') && allQuals.has('carl')) {
      qualStamps['carl'] = allQuals.get('carl')!
    }
    if (presentCoreTables.includes('prestations_travaux') && allQuals.has('mario')) {
      qualStamps['mario'] = allQuals.get('mario')!
    }
  }

  const sourcesFp = selectedSources
    .map((source) => ({
      id: source.id,
      outputName: knowledgeOutputName(source),
      fileType: source.fileType,
      contentHash: source.contentHash,
      title: source.title,
      description: source.description ?? null,
      headerRow: source.headerRow,
      headerHash: source.headerHash,
      visibility: source.visibility
    }))
    .toSorted((left, right) => left.id.localeCompare(right.id))

  const staticFingerprint = String(
    Bun.hash(
      JSON.stringify({
        epoch: PROJECTION_EPOCH,
        projectionKey: spec.projectionKey,
        includeRecords: spec.includeRecords,
        allowedActivitesModules: [...spec.allowedActivitesModules].toSorted(),
        includeReference: spec.includeReference,
        visibilities: [...spec.visibilities].toSorted(),
        restrictedSourceIds: [...spec.restrictedSourceIds].toSorted(),
        coreFp,
        qualStamps,
        sourcesFp
      })
    )
  )

  let activitesStamp = ''
  if (
    spec.includeRecords &&
    spec.allowedActivitesModules.length > 0 &&
    mainTableExists(db, 'activites')
  ) {
    const placeholders = spec.allowedActivitesModules.map(() => '?').join(', ')
    const row = db
      .query<{ max_mod: string; cnt: number; max_id: number }, string[]>(
        `SELECT COALESCE(MAX("modifie_le"), '') AS max_mod,
                COUNT(*) AS cnt,
                COALESCE(MAX("id_activite"), 0) AS max_id
         FROM "activites"
         WHERE "type" != 'brouillon_ia'
           AND COALESCE("statut", '') != 'signale'
           AND "module" IN (${placeholders})`
      )
      .get(...spec.allowedActivitesModules)
    if (row) activitesStamp = `${row.max_mod}|${row.cnt}|${row.max_id}`
  }

  return {
    staticFingerprint,
    activitesStamp,
    fingerprint: `${staticFingerprint}:${activitesStamp}`
  }
}

async function runProjectionBuild(
  spec: KnowledgeProjectionSpec,
  nowMs: () => number
): Promise<CachedProjectionEntry> {
  const root = syncCacheRoot()
  mkdirSync(root, { recursive: true })
  const finalPath = projectionFilePath(spec.projectionKey)
  const tmpPath = join(root, `${spec.projectionKey}.tmp-${Bun.randomUUIDv7()}.sqlite`)

  const { db } = readDatastore()
  const allSources = listKnowledgeSourceContentsInDb(db)
  const selectedSources = selectSourcesForSpec(allSources, spec)
  const stamps = computeStamps(db, spec, allSources, selectedSources)
  const profileTimeZone = resolveProjectionTimeZone(db)

  const sqlTables: ProfileSqlTable[] = []
  const tableDescriptions = new Map<string, string>()
  const documentDescriptions = new Map<string, string>()
  const addedTargets = new Set<string>()

  if (spec.includeRecords) {
    for (const table of DATASTORE_TABLES) {
      if (!mainTableExists(db, table)) continue
      sqlTables.push({ source: table, target: table })
      addedTargets.add(table)
    }
    for (const source of allSources) {
      const contract = coreDataContractForFilename(source.originalName)
      if (contract && source.description && addedTargets.has(contract.table)) {
        tableDescriptions.set(contract.table, source.description)
      }
    }
  }

  const documents: ProfileDocument[] = []
  for (const source of selectedSources) {
    const outputName = knowledgeOutputName(source)
    if (!outputName) continue
    if (source.fileType === 'md' || source.fileType === 'docx') {
      if (!source.content) continue
      documents.push({ filename: outputName, ...documentParts(source.content) })
      if (source.description) documentDescriptions.set(outputName, source.description)
      continue
    }
    if (addedTargets.has(outputName)) continue
    const sourceTable =
      source.fileType === 'intake' ? intakeTableName(outputName) : sourceTableName(source.id)
    if (!mainTableExists(db, sourceTable)) continue
    sqlTables.push({ source: sourceTable, target: outputName })
    addedTargets.add(outputName)
    if (source.description) tableDescriptions.set(outputName, source.description)
  }

  if (spec.includeReference) {
    const referenceDocs = await communityDocuments()
    for (const doc of referenceDocs) {
      documents.push(doc)
    }
  }

  const activitesModules =
    spec.includeRecords && spec.allowedActivitesModules.length > 0
      ? [...spec.allowedActivitesModules]
      : []
  if (activitesModules.length > 0 && !tableDescriptions.has('activites')) {
    tableDescriptions.set(
      'activites',
      'Journal unifié des activités métier PIERRE (notes, tâches, messages sortants/entrants, changements de suivi/ERP, dossiers impayés). Zéro PII.'
    )
  }

  try {
    const built = buildKnowledgeDatabase({
      path: tmpPath,
      datastorePath: datastorePaths().database,
      sqlTables,
      documents,
      fingerprint: stamps.fingerprint,
      staticFingerprint: stamps.staticFingerprint,
      activitesStamp: stamps.activitesStamp,
      tableDescriptions,
      documentDescriptions,
      ...(activitesModules.length > 0
        ? { activites: { allowedModules: activitesModules, timeZone: profileTimeZone } }
        : {})
    })
    assertKnowledgeDatabase(tmpPath)
    renameSync(tmpPath, finalPath)
    const entry: CachedProjectionEntry = {
      projectionKey: spec.projectionKey,
      dbPath: finalPath,
      fingerprint: stamps.fingerprint,
      staticFingerprint: stamps.staticFingerprint,
      activitesStamp: stamps.activitesStamp,
      builtAtMs: nowMs(),
      readme: built.readme,
      tableNames: built.tableNames
    }
    touchLru(entry)
    evictOverflowLru()
    return entry
  } catch (error) {
    try {
      rmSync(tmpPath, { force: true })
    } catch {
      // Best-effort cleanup
    }
    throw error
  }
}

function triggerSingleflightBuild(
  spec: KnowledgeProjectionSpec,
  nowMs: () => number
): Promise<CachedProjectionEntry> {
  const existing = inflightBuilds.get(spec.projectionKey)
  if (existing) return existing
  const promise = runProjectionBuild(spec, nowMs).finally(() => {
    if (inflightBuilds.get(spec.projectionKey) === promise) {
      inflightBuilds.delete(spec.projectionKey)
    }
  })
  inflightBuilds.set(spec.projectionKey, promise)
  return promise
}

function toPublicResult(entry: CachedProjectionEntry): KnowledgeProjectionResult {
  return {
    dbPath: entry.dbPath,
    fingerprint: entry.fingerprint,
    readme: entry.readme,
    tableNames: entry.tableNames
  }
}

/**
 * Ensures the SQLite projection for `spec` is available on disk with singleflight & 60 s SWR
 * on `activites`, returning `{ dbPath, fingerprint, readme, tableNames }` with zero host SQLite
 * reopen on cache hit.
 */
export async function ensureKnowledgeProjection(
  spec: KnowledgeProjectionSpec,
  options?: { nowMs?: () => number; swrMs?: number }
): Promise<KnowledgeProjectionResult> {
  syncCacheRoot()
  const nowMs = options?.nowMs ?? Date.now
  const swrMs = options?.swrMs ?? ACTIVITES_SWR_MS

  const { db } = readDatastore()
  const allSources = listKnowledgeSourceContentsInDb(db)
  const selectedSources = selectSourcesForSpec(allSources, spec)
  const stamps = computeStamps(db, spec, allSources, selectedSources)

  let cached = lruEntries.get(spec.projectionKey)
  if (cached && !existsSync(cached.dbPath)) {
    lruEntries.delete(spec.projectionKey)
    cached = undefined
  }
  if (!cached) {
    const diskEntry = readDiskProjectionEntry(
      spec.projectionKey,
      projectionFilePath(spec.projectionKey)
    )
    if (diskEntry) {
      touchLru(diskEntry)
      evictOverflowLru()
      cached = diskEntry
    }
  }

  // Case 1: missing or staticFingerprint changed -> synchronous singleflight rebuild
  if (!cached || cached.staticFingerprint !== stamps.staticFingerprint) {
    const inflight = inflightBuilds.get(spec.projectionKey)
    if (inflight) {
      const built = await inflight
      if (built.staticFingerprint === stamps.staticFingerprint && existsSync(built.dbPath)) {
        touchLru(built)
        return toPublicResult(built)
      }
    }
    const built = await triggerSingleflightBuild(spec, nowMs)
    return toPublicResult(built)
  }

  // Case 2 & 3: staticFingerprint matches
  touchLru(cached)
  if (cached.activitesStamp !== stamps.activitesStamp && nowMs() - cached.builtAtMs >= swrMs) {
    // Case 3: SWR async background rebuild (singleflight)
    void triggerSingleflightBuild(spec, nowMs).catch((error) => {
      console.error('[knowledge.projection.swr]', error)
    })
  }
  return toPublicResult(cached)
}

/**
 * Startup cleanup & LRU hydration:
 * - removes orphan `.tmp-*` files in `<knowledge>/projections`
 * - purges legacy profile subdirectories in `<knowledge>/` (preserving `.otto` and `projections`)
 * - hydrates the LRU map from `<knowledge>/projections/*.sqlite` sorted by `mtimeMs`
 */
export async function initKnowledgeProjections(): Promise<void> {
  const knowledgeRoot = datastorePaths().knowledge
  const root = syncCacheRoot()
  lruEntries.clear()
  await mkdir(root, { recursive: true })
  await pruneExpiredOttoSessions()

  // Purge legacy profile directories / staging dirs under <knowledge>
  const topEntries = await readdir(knowledgeRoot, { withFileTypes: true }).catch(
    (error: NodeJS.ErrnoException) => {
      if (error.code === 'ENOENT') return []
      throw error
    }
  )
  await Promise.all(
    topEntries
      .filter((entry) => entry.name !== '.otto' && entry.name !== PROJECTIONS_DIR_NAME)
      .map((entry) => rm(join(knowledgeRoot, entry.name), { recursive: true, force: true }))
  )

  // Clean orphan .tmp-* files and hydrate existing projections ordered oldest -> newest
  const projEntries = await readdir(root, { withFileTypes: true }).catch(
    (error: NodeJS.ErrnoException) => {
      if (error.code === 'ENOENT') return []
      throw error
    }
  )
  const diskFiles: Array<{ key: string; path: string; mtimeMs: number }> = []
  for (const entry of projEntries) {
    const fullPath = join(root, entry.name)
    if (entry.name.includes('.tmp-') || !entry.isFile() || !entry.name.endsWith('.sqlite')) {
      await rm(fullPath, { recursive: true, force: true })
      continue
    }
    const key = entry.name.slice(0, -'.sqlite'.length)
    try {
      const mtimeMs = statSync(fullPath).mtimeMs
      diskFiles.push({ key, path: fullPath, mtimeMs })
    } catch {
      // Ignore vanished file
    }
  }
  diskFiles.sort((left, right) => left.mtimeMs - right.mtimeMs)
  for (const item of diskFiles) {
    const loaded = readDiskProjectionEntry(item.key, item.path)
    if (loaded) {
      touchLru(loaded)
    } else {
      await rm(item.path, { force: true })
    }
  }
  evictOverflowLru()
}

async function prewarmActiveInternalProjections(): Promise<void> {
  const specs: Array<Omit<KnowledgeProjectionSpec, 'projectionKey'>> = [
    {
      includeRecords: false,
      allowedActivitesModules: [],
      includeReference: true,
      visibilities: ['public'],
      restrictedSourceIds: []
    },
    {
      includeRecords: true,
      allowedActivitesModules: [...AI_READABLE_ACTIVITY_MODULES],
      includeReference: true,
      visibilities: ['public', 'internal'],
      restrictedSourceIds: []
    },
    {
      includeRecords: true,
      allowedActivitesModules: AI_READABLE_ACTIVITY_MODULES.filter((mod) => mod !== 'impayes'),
      includeReference: true,
      visibilities: ['public', 'internal'],
      restrictedSourceIds: []
    }
  ]

  for (const base of specs) {
    const spec: KnowledgeProjectionSpec = {
      projectionKey: computeProjectionKey(base),
      ...base
    }
    try {
      await ensureKnowledgeProjection(spec)
    } catch (error) {
      console.error(`[knowledge.prewarm:${spec.projectionKey}]`, error)
    }
  }
}

// ---------------------------------------------------------------------------
// Post-import background coordinator (singleflight, re-chains if triggered mid-run)
// ---------------------------------------------------------------------------

let postImportRun: Promise<void> | null = null
let postImportPending = false

async function executeCorePostImport(): Promise<void> {
  try {
    await qualifyMissingReclamations()
  } catch (error) {
    console.error('[knowledge.postImport.carl]', error)
  }
  try {
    await qualifyMissingPrestationsTravaux()
  } catch (error) {
    console.error('[knowledge.postImport.mario]', error)
  }
  await prewarmActiveInternalProjections()
}

/**
 * Non-blocking singleflight background task: qualifies missing CARL/MARIO rows and prewarms
 * canonical projections. Re-chains one pass if triggered while already running.
 */
export function scheduleCorePostImport(): Promise<void> {
  if (postImportRun) {
    postImportPending = true
    return postImportRun
  }
  postImportRun = (async () => {
    do {
      postImportPending = false
      await executeCorePostImport()
    } while (postImportPending)
  })().finally(() => {
    postImportRun = null
  })
  return postImportRun
}

export function resetProjectionCacheForTests(): void {
  lruEntries.clear()
  inflightBuilds.clear()
  cacheRoot = null
}
