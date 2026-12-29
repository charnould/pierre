import { Database } from 'bun:sqlite'
import { existsSync } from 'node:fs'
import { basename, join } from 'node:path'

import { type ActivityModule } from '../../../shared/activities'
import { normalizeKnowledgeName } from '../../../shared/knowledge'
import {
  ACTIVITES_PUBLIC_COLUMNS,
  isActivitesInternalColumn,
  isPiiColumn
} from '../../../shared/pii'
import { buildSqliteReadme } from '../../../shared/sqlite-readme'
import { COMMUNITY_KNOWLEDGE_DIR } from '../paths'
import { qualificationOutputKeys, QUALIFIED_TABLES } from '../qualify-model'

function quote(identifier: string): string {
  return `"${identifier.replaceAll('"', '""')}"`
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

export function communityDocuments(): Promise<ProfileDocument[]> {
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

export function publishedProfileFingerprint(path: string): string | null {
  if (!existsSync(path)) return null
  let db: Database
  try {
    db = new Database(path, { readonly: true })
  } catch {
    return null
  }
  try {
    const names = new Set(
      db
        .query<{ name: string }, []>(`SELECT name FROM sqlite_master WHERE type = 'table'`)
        .all()
        .map((row) => row.name)
    )
    if (!names.has('_build') || !names.has('_readme')) return null
    return (
      db.query<{ fingerprint: string }, []>('SELECT fingerprint FROM _build LIMIT 1').get()
        ?.fingerprint ?? null
    )
  } catch {
    return null
  } finally {
    db.close()
  }
}

function canonicalTableExists(db: Database, table: string): boolean {
  return (
    (db
      .query<{ n: number }, [string]>(`SELECT COUNT(*) AS n FROM pragma_table_info(?, 'canonical')`)
      .get(table)?.n ?? 0) > 0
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

function copySqlTable(db: Database, table: ProfileSqlTable): void {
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
  if (columns.length === 0) return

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
      return
    }
  }

  const definitions = columns
    .map((column) => `${quote(column.name)} ${column.type || 'TEXT'}`)
    .join(', ')
  const names = columns.map((column) => quote(column.name)).join(', ')
  db.run(`CREATE TABLE ${target} (${definitions})`)
  db.run(`INSERT INTO ${target} (${names}) SELECT ${names} FROM ${source}`)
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

export type ProfileActivitesOptions = {
  allowedModules: readonly ActivityModule[]
  timeZone: string
}

function copyActivitesTable(db: Database, options: ProfileActivitesOptions): void {
  if (options.allowedModules.length === 0 || !canonicalTableExists(db, 'activites')) return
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
}

export function buildProfileDatabase(options: {
  path: string
  datastorePath: string
  sqlTables: readonly ProfileSqlTable[]
  documents: readonly ProfileDocument[]
  fingerprint: string
  tableDescriptions?: ReadonlyMap<string, string>
  activites?: ProfileActivitesOptions
}): void {
  const db = new Database(options.path, { create: true })
  try {
    db.run('PRAGMA busy_timeout = 5000')
    db.run('PRAGMA journal_mode = OFF')
    db.run('PRAGMA synchronous = OFF')
    db.run('PRAGMA temp_store = MEMORY')
    db.run('PRAGMA cache_size = -65536')
    const attached = options.datastorePath.replaceAll("'", "''")
    db.run(`ATTACH DATABASE '${attached}' AS canonical`)
    db.transaction(() => {
      const copiedTargets = new Set<string>()
      for (const table of options.sqlTables) {
        copySqlTable(db, table)
        copiedTargets.add(table.target)
      }
      // Guarantee `communes` accompanies `patrimoine` (FK target of code_commune_insee).
      if (
        copiedTargets.has('patrimoine') &&
        !copiedTargets.has('communes') &&
        canonicalTableExists(db, 'communes')
      ) {
        copySqlTable(db, { source: 'communes', target: 'communes' })
        copiedTargets.add('communes')
      }
      if (copiedTargets.has('communes')) {
        db.run(
          'CREATE UNIQUE INDEX IF NOT EXISTS idx_communes_code_commune_insee ON "communes"("code_commune_insee")'
        )
      }
      if (options.activites && !copiedTargets.has('activites')) {
        copyActivitesTable(db, options.activites)
        copiedTargets.add('activites')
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
      db.run('DROP TABLE IF EXISTS _readme')
      db.run('CREATE TABLE _readme (content TEXT)')
      db.run('INSERT INTO _readme (content) VALUES (?)', [
        buildSqliteReadme(
          db,
          options.tableDescriptions ? { tableDescriptions: options.tableDescriptions } : undefined
        )
      ])
      db.run('DROP TABLE IF EXISTS _build')
      db.run('CREATE TABLE _build (fingerprint TEXT NOT NULL)')
      db.run('INSERT INTO _build (fingerprint) VALUES (?)', [options.fingerprint])
    }).immediate()
    db.run('DETACH DATABASE canonical')
  } finally {
    db.close()
  }
}

export function assertProfileDatabase(path: string): void {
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
