// Client HTTP ouvert `otto pull` : consomme l'API `/otto` pour maintenir un miroir local
// `.sqlite` auto-incrémental (_otto_meta + UPSERT) ou un dossier CSV + documents/ dédupliqués SHA-256.

import { Database } from 'bun:sqlite'
import { existsSync } from 'node:fs'
import { mkdir, rename } from 'node:fs/promises'
import { dirname, join } from 'node:path'

import { type Row, toCsv } from '../shared/csv'
import { createPalette, statusMark } from '../shared/terminal-ui'
import {
  fetchWithRetry,
  normalizePushUrl,
  type PushDeps,
  readErrorExcerpt,
  resolveAuthToken
} from './push'
import { OTTO_VERSION } from './update'

const PULL_TIMEOUT_MS = 60_000
const PAGE_LIMIT = 5000

type PullFormat = 'sqlite' | 'directory'

export type PullOptions = {
  tables?: readonly string[]
  since?: string
  noDocuments?: boolean
  env?: Record<string, string | undefined>
  deps?: PushDeps
}

type PullTableSummary = {
  name: string
  rows: number
  sinceUsed: string | null
  syncedAt: string
}

export type PullResult = {
  pulled: true
  format: PullFormat
  url: string
  output: string
  erpDateRef: string | null
  tables: PullTableSummary[]
  documentsDownloaded: number
  documentsReused: number
  durationMs: number
}

type ManifestTable = {
  name: string
  primaryKey: string
  rows: number
  updatedAt: string | null
}

type ManifestPayload = {
  data: {
    syncedAt: string
    erpDateRef: string | null
    tables: ManifestTable[]
  }
}

type TablePagePayload = {
  data: Array<Record<string, unknown>>
  meta: {
    table: string
    primaryKey: string
    columns: string[]
    syncedAt: string
    nextAfter: string | null
  }
}

function quote(identifier: string): string {
  return `"${identifier.replaceAll('"', '""')}"`
}

function sha256Hex(bytes: Uint8Array): string {
  return new Bun.CryptoHasher('sha256').update(bytes).digest('hex')
}

function safeLocalFilename(name: string): string {
  let out = ''
  const replaced = name.replaceAll(/[\\/]/g, '_').replaceAll('..', '_')
  for (const ch of replaced) {
    if (ch.charCodeAt(0) >= 32) out += ch
  }
  const cleaned = out.trim()
  return cleaned || 'document'
}

function toCsvCell(value: unknown): string {
  if (value === null || value === undefined) return ''
  if (typeof value === 'string') return value
  if (typeof value === 'number' || typeof value === 'boolean') return String(value)
  return JSON.stringify(value)
}

function toSqliteBind(value: unknown): string | number | null {
  if (value === null || value === undefined) return null
  if (typeof value === 'string' || typeof value === 'number') return value
  if (typeof value === 'boolean') return value ? 1 : 0
  return JSON.stringify(value)
}

async function writeAtomic(targetPath: string, data: string | Uint8Array): Promise<void> {
  const tmpPath = `${targetPath}.${Bun.randomUUIDv7()}.tmp`
  await Bun.write(tmpPath, data)
  await rename(tmpPath, targetPath)
}

function authHeaders(token: string | null): Record<string, string> {
  return {
    'User-Agent': `otto/${OTTO_VERSION}`,
    Accept: 'application/json',
    ...(token ? { Authorization: `Bearer ${token}` } : {})
  }
}

async function fetchJson<T>(
  url: string,
  headers: Record<string, string>,
  deps: Required<Pick<PushDeps, 'fetch' | 'sleep'>>
): Promise<T> {
  const res = await fetchWithRetry(url, { method: 'GET', headers }, PULL_TIMEOUT_MS, deps)
  if (!res.ok) {
    const detail = await readErrorExcerpt(res)
    throw new Error(`GET ${url} a échoué (${res.status})${detail}`)
  }
  return (await res.json()) as T
}

function readLocalMeta(db: Database): Map<string, string> {
  const map = new Map<string, string>()
  const hasMeta =
    db
      .query<{ n: number }, []>(
        "SELECT COUNT(*) AS n FROM sqlite_master WHERE type = 'table' AND name = '_otto_meta'"
      )
      .get()?.n === 1
  if (!hasMeta) return map
  const rows = db
    .query<{ table_name: string; synced_at: string }, []>(
      'SELECT table_name, synced_at FROM _otto_meta'
    )
    .all()
  for (const row of rows) {
    map.set(row.table_name, row.synced_at)
  }
  return map
}

function ensureSqliteTable(
  db: Database,
  table: string,
  primaryKey: string,
  columns: readonly string[]
): void {
  const existingCols = new Set(
    db
      .query<{ name: string }, []>(`PRAGMA table_info(${quote(table)})`)
      .all()
      .map((row) => row.name)
  )
  if (existingCols.size === 0) {
    const pkType = primaryKey === 'id_activite' ? 'INTEGER' : 'TEXT'
    const defs = columns.map((col) =>
      col === primaryKey ? `${quote(col)} ${pkType} PRIMARY KEY` : `${quote(col)} TEXT`
    )
    db.run(`CREATE TABLE ${quote(table)} (${defs.join(', ')})`)
    return
  }
  for (const col of columns) {
    if (!existingCols.has(col)) {
      db.run(`ALTER TABLE ${quote(table)} ADD COLUMN ${quote(col)} TEXT`)
    }
  }
}

export async function pullBundle(
  rawUrl: string,
  outputPath: string,
  options: PullOptions = {}
): Promise<PullResult> {
  const baseUrl = normalizePushUrl(rawUrl)
  const env = options.env ?? Bun.env
  const token = await resolveAuthToken(env)
  const headers = authHeaders(token)
  const deps = {
    fetch: options.deps?.fetch ?? ((input: string, init?: RequestInit) => fetch(input, init)),
    sleep: options.deps?.sleep ?? ((ms: number) => Bun.sleep(ms)),
    now: options.deps?.now ?? (() => Date.now())
  }
  const started = deps.now()

  const format: PullFormat = outputPath.toLowerCase().endsWith('.sqlite') ? 'sqlite' : 'directory'
  const manifest = await fetchJson<ManifestPayload>(baseUrl, headers, deps)
  const availableByName = new Map(manifest.data.tables.map((t) => [t.name, t]))

  let selectedTables: ManifestTable[]
  if (options.tables && options.tables.length > 0) {
    selectedTables = []
    for (const name of options.tables) {
      const found = availableByName.get(name)
      if (!found) {
        const known = manifest.data.tables.map((t) => t.name).join(', ')
        throw new Error(`Table introuvable sur le serveur : « ${name} » (disponibles : ${known}).`)
      }
      selectedTables.push(found)
    }
  } else {
    selectedTables = [...manifest.data.tables]
  }

  let localMeta = new Map<string, string>()
  if (format === 'sqlite' && existsSync(outputPath)) {
    const inspectDb = new Database(outputPath, { readonly: true })
    try {
      localMeta = readLocalMeta(inspectDb)
    } finally {
      inspectDb.close()
    }
  }

  const pulledTables = await Promise.all(
    selectedTables.map(async (table) => {
      const sinceUsed =
        options.since ?? (format === 'sqlite' ? (localMeta.get(table.name) ?? null) : null)
      const rows: Array<Record<string, unknown>> = []
      let columns: string[] = []
      let syncedAt: string
      let after: string | null = null

      while (true) {
        const params = new URLSearchParams({ limit: String(PAGE_LIMIT) })
        if (sinceUsed) params.set('since', sinceUsed)
        if (after !== null) params.set('after', after)
        const pageUrl = `${baseUrl}/${encodeURIComponent(table.name)}?${params.toString()}`
        const page = await fetchJson<TablePagePayload>(pageUrl, headers, deps)
        if (columns.length === 0) columns = page.meta.columns
        syncedAt = page.meta.syncedAt
        rows.push(...page.data)
        if (page.meta.nextAfter === null) break
        after = page.meta.nextAfter
      }

      return {
        name: table.name,
        primaryKey: table.primaryKey,
        columns,
        rows,
        sinceUsed,
        syncedAt
      }
    })
  )

  let documentsDownloaded = 0
  let documentsReused = 0

  if (format === 'sqlite') {
    await mkdir(dirname(outputPath), { recursive: true })
    const db = new Database(outputPath, { create: true })
    try {
      db.run('BEGIN IMMEDIATE')
      try {
        db.run(`CREATE TABLE IF NOT EXISTS _otto_meta (
          table_name TEXT PRIMARY KEY NOT NULL,
          primary_key TEXT NOT NULL,
          synced_at TEXT NOT NULL,
          erp_date_ref TEXT
        )`)

        for (const table of pulledTables) {
          if (table.columns.length > 0) {
            ensureSqliteTable(db, table.name, table.primaryKey, table.columns)
            if (table.rows.length > 0) {
              const colList = table.columns.map(quote).join(', ')
              const marks = table.columns.map(() => '?').join(', ')
              const stmt = db.prepare(
                `INSERT OR REPLACE INTO ${quote(table.name)} (${colList}) VALUES (${marks})`
              )
              try {
                for (const row of table.rows) {
                  stmt.run(...table.columns.map((col) => toSqliteBind(row[col])))
                }
              } finally {
                stmt.finalize()
              }
            }
          }
          db.run(
            `INSERT OR REPLACE INTO _otto_meta (table_name, primary_key, synced_at, erp_date_ref)
             VALUES (?, ?, ?, ?)`,
            [table.name, table.primaryKey, table.syncedAt, manifest.data.erpDateRef]
          )
        }
        db.run('COMMIT')
      } catch (error) {
        db.run('ROLLBACK')
        throw error
      }
    } finally {
      db.close()
    }
  } else {
    await mkdir(outputPath, { recursive: true })
    for (const table of pulledTables) {
      if (table.columns.length === 0) continue
      const csvRows: Row[] = table.rows.map((row) => {
        const out: Row = {}
        for (const col of table.columns) {
          out[col] = toCsvCell(row[col])
        }
        return out
      })
      await writeAtomic(join(outputPath, `${table.name}.csv`), toCsv(table.columns, csvRows))
    }

    const docsTable = pulledTables.find((t) => t.name === 'documents')
    if (docsTable && docsTable.rows.length > 0 && !options.noDocuments) {
      const docsDir = join(outputPath, 'documents')
      await mkdir(docsDir, { recursive: true })
      for (const row of docsTable.rows) {
        const id = typeof row['id_document'] === 'string' ? row['id_document'] : ''
        const filename = typeof row['nom_fichier'] === 'string' ? row['nom_fichier'] : 'document'
        const expectedSha = typeof row['sha256'] === 'string' ? row['sha256'] : ''
        if (!id) continue
        const target = join(docsDir, `${safeLocalFilename(id)}_${safeLocalFilename(filename)}`)
        if (expectedSha && existsSync(target)) {
          const existingBytes = new Uint8Array(await Bun.file(target).arrayBuffer())
          if (sha256Hex(existingBytes) === expectedSha) {
            documentsReused += 1
            continue
          }
        }
        const contentUrl = `${baseUrl}/documents/${encodeURIComponent(id)}/content`
        const res = await fetchWithRetry(
          contentUrl,
          { method: 'GET', headers: { ...headers, Accept: '*/*' } },
          PULL_TIMEOUT_MS,
          deps
        )
        if (!res.ok) {
          const detail = await readErrorExcerpt(res)
          throw new Error(`GET ${contentUrl} a échoué (${res.status})${detail}`)
        }
        const bytes = new Uint8Array(await res.arrayBuffer())
        if (expectedSha && sha256Hex(bytes) !== expectedSha) {
          throw new Error(`Empreinte SHA-256 invalide pour le document ${id}.`)
        }
        await writeAtomic(target, bytes)
        documentsDownloaded += 1
      }
    }
  }

  return {
    pulled: true,
    format,
    url: baseUrl,
    output: outputPath,
    erpDateRef: manifest.data.erpDateRef,
    tables: pulledTables.map((t) => ({
      name: t.name,
      rows: t.rows.length,
      sinceUsed: t.sinceUsed,
      syncedAt: t.syncedAt
    })),
    documentsDownloaded,
    documentsReused,
    durationMs: Math.max(0, deps.now() - started)
  }
}

export function formatPullReport(result: PullResult, options: { color?: boolean } = {}): string {
  const c = createPalette(options.color ?? false)
  const totalRows = result.tables.reduce((acc, t) => acc + t.rows, 0)
  const lines = [
    `  ${statusMark(c, 'ok')}  ${c.bold}SYNCHRONISÉ${c.reset} ${c.dim}(${result.format})${c.reset} → ${result.output}`,
    `     ${c.dim}${result.tables.length} tables · ${totalRows} lignes · ${result.durationMs} ms${c.reset}`
  ]
  for (const t of result.tables) {
    const delta = t.sinceUsed ? ` depuis ${t.sinceUsed}` : ''
    lines.push(`     ${c.cyan}${t.name}${c.reset} ${t.rows} lignes${c.dim}${delta}${c.reset}`)
  }
  if (result.documentsDownloaded > 0 || result.documentsReused > 0) {
    lines.push(
      `     ${c.dim}documents${c.reset} ${result.documentsDownloaded} téléchargé(s), ${result.documentsReused} déjà à jour`
    )
  }
  return `${lines.join('\n')}\n`
}
