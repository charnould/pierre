// Client HTTP ouvert `otto pull` : synchronise un miroir atomique `.sqlite` (GET /db + ETag/304)
// et ses pièces validées dans `<base>.documents/` (SHA-256, auto-réparateur, purge des orphelins).

import { Database } from 'bun:sqlite'
import { existsSync } from 'node:fs'
import { mkdir, readdir, rename, rm, stat } from 'node:fs/promises'
import { dirname, join } from 'node:path'

import { createPalette, statusMark } from '../shared/terminal-ui'
import {
  fetchWithRetry,
  normalizePushUrl,
  type PushDeps,
  readErrorExcerpt,
  resolveAuthToken
} from './push'
import { OTTO_VERSION } from './update'

const PULL_TIMEOUT_MS = 120_000
const ZSTD_MAGIC = [0x28, 0xb5, 0x2f, 0xfd] as const
const SQLITE_HEADER = new TextEncoder().encode('SQLite format 3\0')

export type PullOptions = {
  noDocuments?: boolean
  env?: Record<string, string | undefined>
  deps?: PushDeps
}

export type PullResult = {
  sqlite: string
  documentsDir: string | null
  unchanged: boolean
  etag: string | null
  erpDateRef: string | null
  documentsDownloaded: number
  documentsReused: number
  documentsPruned: number
}

type LocalDocumentMeta = {
  id_document: string
  nom_fichier: string
  taille_octets: number
  sha256: string
}

function sha256Hex(bytes: Uint8Array): string {
  return new Bun.CryptoHasher('sha256').update(bytes).digest('hex')
}

function isZstdCompressed(bytes: Uint8Array): boolean {
  return (
    bytes.byteLength >= 4 &&
    bytes[0] === ZSTD_MAGIC[0] &&
    bytes[1] === ZSTD_MAGIC[1] &&
    bytes[2] === ZSTD_MAGIC[2] &&
    bytes[3] === ZSTD_MAGIC[3]
  )
}

function hasSqliteHeader(bytes: Uint8Array): boolean {
  if (bytes.byteLength < SQLITE_HEADER.byteLength) return false
  for (let i = 0; i < SQLITE_HEADER.byteLength; i++) {
    if (bytes[i] !== SQLITE_HEADER[i]) return false
  }
  return true
}

function safeLocalFilename(name: string): string {
  const replaced = name.replaceAll(/[\\/:*?"<>|]/g, '_').replaceAll('..', '_')
  let out = ''
  for (const ch of replaced) {
    if (ch.charCodeAt(0) >= 32) out += ch
  }
  return out.trim() || 'document'
}

async function writeAtomic(targetPath: string, data: Uint8Array): Promise<void> {
  const tmpPath = `${targetPath}.${Bun.randomUUIDv7()}.tmp`
  try {
    await Bun.write(tmpPath, data)
    await rename(tmpPath, targetPath)
  } catch (error) {
    await rm(tmpPath, { force: true }).catch(() => {})
    throw error
  }
}

function readLocalOttoMeta(sqlitePath: string): { etag: string | null; erpDateRef: string | null } {
  if (!existsSync(sqlitePath)) return { etag: null, erpDateRef: null }
  let db: Database | null = null
  try {
    db = new Database(sqlitePath, { readonly: true })
    const row = db
      .query<{ etag: string | null; erp_date_ref: string | null }, []>(
        'SELECT etag, erp_date_ref FROM "_otto_meta" LIMIT 1'
      )
      .get()
    return { etag: row?.etag ?? null, erpDateRef: row?.erp_date_ref ?? null }
  } catch {
    return { etag: null, erpDateRef: null }
  } finally {
    db?.close()
  }
}

function readLocalDocuments(sqlitePath: string): LocalDocumentMeta[] {
  using db = new Database(sqlitePath, { readonly: true })
  const hasTable =
    db
      .query<{ n: number }, []>(
        "SELECT COUNT(*) AS n FROM sqlite_master WHERE type = 'table' AND name = 'documents'"
      )
      .get()?.n === 1
  if (!hasTable) return []
  return db
    .query<LocalDocumentMeta, []>(
      'SELECT id_document, nom_fichier, taille_octets, sha256 FROM "documents" ORDER BY id_document'
    )
    .all()
}

export async function pullBundle(
  rawUrl: string,
  outputPath: string,
  options: PullOptions = {}
): Promise<PullResult> {
  if (!outputPath.toLowerCase().endsWith('.sqlite')) {
    throw new Error(`La sortie doit être un fichier .sqlite : « ${outputPath} ».`)
  }

  const baseUrl = normalizePushUrl(rawUrl)
  const token = await resolveAuthToken(options.env ?? Bun.env)
  const deps = {
    fetch: options.deps?.fetch ?? ((input: string, init?: RequestInit) => fetch(input, init)),
    sleep: options.deps?.sleep ?? ((ms: number) => Bun.sleep(ms))
  }
  const baseHeaders: Record<string, string> = {
    'User-Agent': `otto/${OTTO_VERSION}`,
    ...(token ? { Authorization: `Bearer ${token}` } : {})
  }

  const localBefore = readLocalOttoMeta(outputPath)
  const dbUrl = `${baseUrl}/db`
  const dbHeaders: Record<string, string> = {
    ...baseHeaders,
    Accept: 'application/vnd.sqlite3',
    'Accept-Encoding': 'zstd',
    ...(localBefore.etag ? { 'If-None-Match': `"${localBefore.etag}"` } : {})
  }

  const dbRes = await fetchWithRetry(
    dbUrl,
    { method: 'GET', headers: dbHeaders },
    PULL_TIMEOUT_MS,
    deps
  )
  let unchanged = false

  if (dbRes.status === 304) {
    unchanged = true
    await dbRes.body?.cancel().catch(() => {})
  } else if (!dbRes.ok) {
    const detail = await readErrorExcerpt(dbRes)
    throw new Error(`GET ${dbUrl} a échoué (HTTP ${dbRes.status})${detail}`)
  } else {
    let bytes: Uint8Array = new Uint8Array(await dbRes.arrayBuffer())
    if (isZstdCompressed(bytes)) {
      bytes = new Uint8Array(Bun.zstdDecompressSync(bytes))
    }
    if (!hasSqliteHeader(bytes)) {
      throw new Error(`Réponse invalide sur ${dbUrl} : fichier SQLite attendu.`)
    }
    await mkdir(dirname(outputPath), { recursive: true })
    await writeAtomic(outputPath, bytes)
  }

  const meta = readLocalOttoMeta(outputPath)
  let documentsDir: string | null = null
  let documentsDownloaded = 0
  let documentsReused = 0
  let documentsPruned = 0

  if (!options.noDocuments) {
    documentsDir = `${outputPath.slice(0, -'.sqlite'.length)}.documents`
    const docs = readLocalDocuments(outputPath)
    const expectedNames = new Set<string>()

    for (const doc of docs) {
      if (!doc.id_document) continue
      const localName = `${safeLocalFilename(doc.id_document)}_${safeLocalFilename(doc.nom_fichier || 'document')}`
      expectedNames.add(localName)
      const target = join(documentsDir, localName)
      const info = await stat(target).catch(() => null)

      if (info?.isFile() && info.size === doc.taille_octets) {
        if (unchanged) {
          documentsReused += 1
          continue
        }
        const existingBytes = new Uint8Array(await Bun.file(target).arrayBuffer())
        if (sha256Hex(existingBytes) === doc.sha256) {
          documentsReused += 1
          continue
        }
      }

      const contentUrl = `${baseUrl}/documents/${encodeURIComponent(doc.id_document)}/content`
      const contentRes = await fetchWithRetry(
        contentUrl,
        { method: 'GET', headers: { ...baseHeaders, Accept: '*/*' } },
        PULL_TIMEOUT_MS,
        deps
      )
      if (!contentRes.ok) {
        const detail = await readErrorExcerpt(contentRes)
        throw new Error(`GET ${contentUrl} a échoué (HTTP ${contentRes.status})${detail}`)
      }
      const bytes = new Uint8Array(await contentRes.arrayBuffer())
      if (doc.sha256 && sha256Hex(bytes) !== doc.sha256) {
        throw new Error(`Empreinte SHA-256 invalide pour le document ${doc.id_document}.`)
      }
      await mkdir(documentsDir, { recursive: true })
      await writeAtomic(target, bytes)
      documentsDownloaded += 1
    }

    if (existsSync(documentsDir)) {
      for (const entry of await readdir(documentsDir)) {
        if (!expectedNames.has(entry)) {
          await rm(join(documentsDir, entry), { force: true, recursive: true })
          documentsPruned += 1
        }
      }
    }
  }

  return {
    sqlite: outputPath,
    documentsDir,
    unchanged,
    etag: meta.etag,
    erpDateRef: meta.erpDateRef,
    documentsDownloaded,
    documentsReused,
    documentsPruned
  }
}

export function formatPullReport(result: PullResult, options: { color?: boolean } = {}): string {
  const c = createPalette(options.color ?? false)
  const label = result.unchanged ? 'INCHANGÉ' : 'SYNCHRONISÉ'
  const mark = statusMark(c, result.unchanged ? 'warn' : 'ok')
  const lines = [`  ${mark}  ${c.bold}${label}${c.reset} → ${result.sqlite}`]
  if (result.erpDateRef || result.etag) {
    const parts = [
      result.erpDateRef ? `ERP ${result.erpDateRef}` : null,
      result.etag ? `ETag ${result.etag.slice(0, 12)}` : null
    ].filter(Boolean)
    lines.push(`     ${c.dim}${parts.join(' · ')}${c.reset}`)
  }
  if (result.documentsDir !== null) {
    lines.push(
      `     ${c.dim}documents${c.reset} ${result.documentsDownloaded} téléchargé(s), ${result.documentsReused} réutilisé(s), ${result.documentsPruned} purgé(s)`
    )
  }
  return `${lines.join('\n')}\n`
}
