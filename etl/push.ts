// Client HTTP ouvert `otto push` : auto-audit local + envoi 1-format `.sqlite` (HEAD/PUT /core)
// ou annexes (GET/PUT /files) compressés en Zstd avec SHA-256.

import { readdir, rm, stat } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { basename, join } from 'node:path'

import { createPalette, statusMark } from '../shared/terminal-ui'
import { auditBundle, type AuditReport, exportBundleToSqlite, formatReport } from './audit'
import { OTTO_VERSION } from './update'

type PushMode = 'core' | 'files'

const ANNEX_CONTENT_TYPES: ReadonlyArray<readonly [extension: string, contentType: string]> = [
  ['.csv', 'text/csv; charset=utf-8'],
  ['.md', 'text/markdown; charset=utf-8'],
  ['.docx', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'],
  ['.xlsx', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'],
  ['.xls', 'application/vnd.ms-excel'],
  ['.xlsm', 'application/vnd.ms-excel.sheet.macroEnabled.12'],
  ['.xlsb', 'application/vnd.ms-excel.sheet.binary.macroEnabled.12']
]

const IGNORED_DIR_ENTRIES = new Set(['.ds_store', 'thumbs.db', 'desktop.ini'])

function contentTypeForFilename(filename: string): string {
  const lower = filename.toLowerCase()
  for (const [ext, mime] of ANNEX_CONTENT_TYPES) {
    if (lower.endsWith(ext)) return mime
  }
  return 'application/octet-stream'
}

function isSupportedAnnexFilename(filename: string): boolean {
  const lower = filename.toLowerCase()
  return ANNEX_CONTENT_TYPES.some(([ext]) => lower.endsWith(ext))
}

function isCoreFilename(filename: string): boolean {
  return filename.toLowerCase().startsWith('core.')
}

function isTextAnnexFilename(filename: string): boolean {
  const lower = filename.toLowerCase()
  return lower.endsWith('.csv') || lower.endsWith('.md')
}

function sha256Hex(bytes: Uint8Array): string {
  return new Bun.CryptoHasher('sha256').update(bytes).digest('hex')
}

function stripEtag(header: string | null): string | null {
  if (!header) return null
  const trimmed = header
    .trim()
    .replace(/^W\//u, '')
    .replace(/^"(.*)"$/u, '$1')
  return trimmed || null
}

export type PushDeps = {
  fetch?: (input: string, init?: RequestInit) => Promise<Response>
  sleep?: (ms: number) => Promise<void>
  now?: () => number
}

export type PushOptions = {
  strict?: boolean
  noPii?: boolean
  env?: Record<string, string | undefined>
  deps?: PushDeps
}

export type PushResult = {
  pushed: boolean
  unchanged: boolean
  mode: PushMode
  url: string
  encoding: 'zstd' | null
  filesSent: number
  filesReused: number
  rawBytes: number
  wireBytes: number
  durationMs: number
  serverResponse?: unknown
  report?: AuditReport
}

const META_TIMEOUT_MS = 30_000
const PUT_TIMEOUT_MS = 120_000
const RETRY_DELAYS_MS = [1_000, 3_000] as const
const RETRYABLE_STATUSES = new Set([429, 502, 503, 504])
const LOOPBACK_HOSTS = new Set(['localhost', '127.0.0.1', '::1', '[::1]'])

export function normalizePushUrl(rawUrl: string): string {
  let parsed: URL
  try {
    parsed = new URL(rawUrl)
  } catch {
    throw new Error(`URL invalide : « ${rawUrl} ».`)
  }
  if (parsed.username || parsed.password) {
    throw new Error('Identifiants interdits dans l’URL : utiliser OTTO_TOKEN ou OTTO_TOKEN_FILE.')
  }
  if (parsed.protocol === 'http:') {
    if (!LOOPBACK_HOSTS.has(parsed.hostname.toLowerCase())) {
      throw new Error(
        `Protocole HTTP refusé hors loopback (« ${parsed.hostname} ») : utiliser HTTPS pour protéger les données.`
      )
    }
  } else if (parsed.protocol !== 'https:') {
    throw new Error(`Protocole non pris en charge (« ${parsed.protocol} ») : HTTPS attendu.`)
  }
  if (parsed.search || parsed.hash) {
    throw new Error('URL cible sans query string ni fragment attendue.')
  }
  return parsed.href.replace(/\/+$/u, '')
}

export async function resolveAuthToken(
  env: Record<string, string | undefined>
): Promise<string | null> {
  const rawToken = env['OTTO_TOKEN']
  const rawTokenFile = env['OTTO_TOKEN_FILE']

  if (rawToken !== undefined && rawTokenFile !== undefined) {
    throw new Error('Définir soit OTTO_TOKEN, soit OTTO_TOKEN_FILE, pas les deux.')
  }

  if (rawToken !== undefined) {
    const token = rawToken.trim()
    if (!token) throw new Error('Variable OTTO_TOKEN vide.')
    return token
  }

  if (rawTokenFile !== undefined) {
    const filePath = rawTokenFile.trim()
    if (!filePath) throw new Error('Variable OTTO_TOKEN_FILE vide.')
    let content: string
    try {
      content = await Bun.file(filePath).text()
    } catch {
      throw new Error(`Impossible de lire OTTO_TOKEN_FILE : ${filePath}`)
    }
    const token = content.trim()
    if (!token) throw new Error(`Le fichier de jeton OTTO_TOKEN_FILE est vide : ${filePath}`)
    return token
  }

  return null
}

export async function readErrorExcerpt(response: Response): Promise<string> {
  try {
    const text = (await response.text()).trim()
    if (!text) return ''
    return text.length > 200 ? ` — ${text.slice(0, 197)}...` : ` — ${text}`
  } catch {
    return ''
  }
}

export async function fetchWithRetry(
  url: string,
  init: Omit<RequestInit, 'signal'>,
  timeoutMs: number,
  deps: Required<Pick<PushDeps, 'fetch' | 'sleep'>>
): Promise<Response> {
  let lastError: unknown

  for (let attempt = 0; attempt <= RETRY_DELAYS_MS.length; attempt++) {
    try {
      const response = await deps.fetch(url, {
        ...init,
        signal: AbortSignal.timeout(timeoutMs)
      })
      if (!RETRYABLE_STATUSES.has(response.status) || attempt === RETRY_DELAYS_MS.length) {
        return response
      }
      await response.body?.cancel().catch(() => {})
    } catch (error) {
      lastError = error
      if (attempt === RETRY_DELAYS_MS.length) break
    }
    await deps.sleep(RETRY_DELAYS_MS[attempt]!)
  }

  const detail = lastError instanceof Error ? lastError.message : String(lastError)
  throw new Error(
    `Échec réseau sur ${url} après ${RETRY_DELAYS_MS.length + 1} tentatives : ${detail}`
  )
}

type PreparedAnnex = {
  name: string
  sha256: string
  bytes: Uint8Array<ArrayBuffer>
}

async function prepareAnnexFiles(
  filePaths: readonly string[],
  noPii: boolean
): Promise<PreparedAnnex[]> {
  if (noPii) {
    throw new Error('Option --no-pii réservée aux lots Core Data HLM.')
  }
  const utf8 = new TextDecoder('utf-8', { fatal: true })
  const items: PreparedAnnex[] = []
  const seenLower = new Set<string>()

  for (const filePath of filePaths) {
    const name = basename(filePath).normalize('NFC')
    if (isCoreFilename(name)) {
      throw new Error(
        `Le fichier Core Data « ${name} » doit être poussé dans un lot complet (dossier, .zip ou .sqlite produit par otto build).`
      )
    }
    if (!isSupportedAnnexFilename(name)) {
      throw new Error(
        `Format non pris en charge : « ${name} » (attendu : lot Core Data, ou .csv, .md, .docx, .xlsx, .xls, .xlsm, .xlsb).`
      )
    }
    const lower = name.toLocaleLowerCase('fr')
    if (seenLower.has(lower)) {
      throw new Error(`Nom de fichier en doublon : « ${name} ».`)
    }
    seenLower.add(lower)

    const bytes = new Uint8Array(await Bun.file(filePath).arrayBuffer())
    if (bytes.byteLength === 0) {
      throw new Error(`Fichier vide : « ${name} ».`)
    }
    if (isTextAnnexFilename(name)) {
      try {
        utf8.decode(bytes)
      } catch {
        throw new Error(`Le fichier « ${name} » n’est pas encodé en UTF-8 valide.`)
      }
    }
    items.push({ name, sha256: sha256Hex(bytes), bytes })
  }

  return items.toSorted((left, right) =>
    left.name < right.name ? -1 : left.name > right.name ? 1 : 0
  )
}

type DetectedSource = { mode: 'core'; isSqlite: boolean } | { mode: 'files'; filePaths: string[] }

async function detectPushSource(sourcePath: string): Promise<DetectedSource> {
  let info
  try {
    info = await stat(sourcePath)
  } catch {
    throw new Error(`Source introuvable : ${sourcePath}`)
  }

  if (info.isFile()) {
    const lower = sourcePath.toLowerCase()
    if (lower.endsWith('.sqlite')) return { mode: 'core', isSqlite: true }
    if (lower.endsWith('.zip')) return { mode: 'core', isSqlite: false }
    return { mode: 'files', filePaths: [sourcePath] }
  }

  if (info.isDirectory()) {
    const entries = await readdir(sourcePath, { withFileTypes: true })
    const fileNames = entries
      .filter(
        (entry) =>
          entry.isFile() &&
          !entry.name.startsWith('.') &&
          !IGNORED_DIR_ENTRIES.has(entry.name.toLowerCase())
      )
      .map((entry) => entry.name)
      .toSorted()

    if (fileNames.length === 0) {
      throw new Error(`Dossier vide : aucun fichier à pousser dans ${sourcePath}.`)
    }

    if (fileNames.some((name) => isCoreFilename(name))) {
      return { mode: 'core', isSqlite: false }
    }
    return {
      mode: 'files',
      filePaths: fileNames.map((name) => join(sourcePath, name))
    }
  }

  throw new Error(`Type de source non pris en charge : ${sourcePath}`)
}

export async function pushBundle(
  sourcePath: string,
  rawUrl: string,
  options: PushOptions = {}
): Promise<PushResult> {
  const strict = options.strict ?? false
  const noPii = options.noPii ?? false
  const env = options.env ?? Bun.env
  const now = options.deps?.now ?? Date.now
  const startedAt = now()

  const url = normalizePushUrl(rawUrl)
  const token = await resolveAuthToken(env)
  const netDeps = {
    fetch:
      options.deps?.fetch ?? ((input: string, init?: RequestInit) => globalThis.fetch(input, init)),
    sleep: options.deps?.sleep ?? ((ms: number) => Bun.sleep(ms))
  }
  const baseHeaders: Record<string, string> = {
    'User-Agent': `otto/${OTTO_VERSION}`,
    ...(token ? { Authorization: `Bearer ${token}` } : {})
  }

  const detected = await detectPushSource(sourcePath)

  if (detected.mode === 'core') {
    const report = await auditBundle(sourcePath, { strict, noPii })
    if (!report.valid) {
      return {
        pushed: false,
        unchanged: false,
        mode: 'core',
        url,
        encoding: null,
        filesSent: 0,
        filesReused: 0,
        rawBytes: 0,
        wireBytes: 0,
        durationMs: Math.max(0, now() - startedAt),
        report
      }
    }

    let tmpSqlitePath: string | null = null
    try {
      let raw: Uint8Array<ArrayBuffer>
      if (detected.isSqlite) {
        raw = new Uint8Array(await Bun.file(sourcePath).arrayBuffer())
      } else {
        tmpSqlitePath = join(tmpdir(), `otto-push-${Bun.randomUUIDv7()}.sqlite`)
        await exportBundleToSqlite(sourcePath, tmpSqlitePath)
        raw = new Uint8Array(await Bun.file(tmpSqlitePath).arrayBuffer())
      }

      const sha256 = sha256Hex(raw)
      const coreUrl = `${url}/core`

      const headResponse = await fetchWithRetry(
        coreUrl,
        { method: 'HEAD', headers: baseHeaders },
        META_TIMEOUT_MS,
        netDeps
      )
      await headResponse.body?.cancel().catch(() => {})

      if (headResponse.status === 200 && stripEtag(headResponse.headers.get('etag')) === sha256) {
        return {
          pushed: true,
          unchanged: true,
          mode: 'core',
          url,
          encoding: null,
          filesSent: 0,
          filesReused: 1,
          rawBytes: 0,
          wireBytes: 0,
          durationMs: Math.max(0, now() - startedAt),
          report
        }
      }
      if (headResponse.status !== 200 && headResponse.status !== 404) {
        const excerpt = await readErrorExcerpt(headResponse)
        throw new Error(`HEAD refusé par ${coreUrl} (HTTP ${headResponse.status})${excerpt}`)
      }

      const wire = Bun.zstdCompressSync(raw) as Uint8Array<ArrayBuffer>
      const putResponse = await fetchWithRetry(
        coreUrl,
        {
          method: 'PUT',
          headers: {
            ...baseHeaders,
            'Content-Type': 'application/vnd.sqlite3',
            'Content-Encoding': 'zstd',
            'X-Content-SHA256': sha256,
            Accept: 'application/json'
          },
          body: wire
        },
        PUT_TIMEOUT_MS,
        netDeps
      )

      if (putResponse.status === 204) {
        return {
          pushed: true,
          unchanged: true,
          mode: 'core',
          url,
          encoding: null,
          filesSent: 0,
          filesReused: 1,
          rawBytes: 0,
          wireBytes: 0,
          durationMs: Math.max(0, now() - startedAt),
          report
        }
      }
      if (!putResponse.ok) {
        const excerpt = await readErrorExcerpt(putResponse)
        throw new Error(`Transfert Core Data refusé (HTTP ${putResponse.status})${excerpt}`)
      }

      let serverResponse: unknown
      try {
        const text = (await putResponse.text()).trim()
        if (text) serverResponse = JSON.parse(text) as unknown
      } catch {
        // Empty or non-JSON 2xx body tolerated.
      }

      return {
        pushed: true,
        unchanged: false,
        mode: 'core',
        url,
        encoding: 'zstd',
        filesSent: 1,
        filesReused: 0,
        rawBytes: raw.byteLength,
        wireBytes: wire.byteLength,
        durationMs: Math.max(0, now() - startedAt),
        ...(serverResponse !== undefined ? { serverResponse } : {}),
        report
      }
    } finally {
      if (tmpSqlitePath) {
        await rm(tmpSqlitePath, { force: true }).catch(() => {})
      }
    }
  }

  // Annex files mode: GET /files -> PUT /files/:filename
  const annexes = await prepareAnnexFiles(detected.filePaths, noPii)
  const filesUrl = `${url}/files`
  const listRes = await fetchWithRetry(
    filesUrl,
    { method: 'GET', headers: { ...baseHeaders, Accept: 'application/json' } },
    META_TIMEOUT_MS,
    netDeps
  )
  if (!listRes.ok) {
    const excerpt = await readErrorExcerpt(listRes)
    throw new Error(`GET ${filesUrl} refusé (HTTP ${listRes.status})${excerpt}`)
  }

  let remoteHashes = new Map<string, string>()
  try {
    const parsed = (await listRes.json()) as { data?: Record<string, unknown> }
    if (parsed?.data && typeof parsed.data === 'object' && !Array.isArray(parsed.data)) {
      remoteHashes = new Map(
        Object.entries(parsed.data)
          .filter((entry): entry is [string, string] => typeof entry[1] === 'string')
          .map(([name, hash]) => [name.normalize('NFC').toLocaleLowerCase('fr'), hash])
      )
    }
  } catch {
    throw new Error(`Réponse JSON invalide sur ${filesUrl}.`)
  }

  let filesSent = 0
  let filesReused = 0
  let rawBytes = 0
  let wireBytes = 0

  for (const annex of annexes) {
    if (remoteHashes.get(annex.name.toLocaleLowerCase('fr')) === annex.sha256) {
      filesReused += 1
      continue
    }
    const wire = Bun.zstdCompressSync(annex.bytes) as Uint8Array<ArrayBuffer>
    const putUrl = `${filesUrl}/${encodeURIComponent(annex.name)}`
    const putRes = await fetchWithRetry(
      putUrl,
      {
        method: 'PUT',
        headers: {
          ...baseHeaders,
          'Content-Type': contentTypeForFilename(annex.name),
          'Content-Encoding': 'zstd',
          'X-Content-SHA256': annex.sha256,
          Accept: 'application/json'
        },
        body: wire
      },
      PUT_TIMEOUT_MS,
      netDeps
    )
    if (putRes.status === 204) {
      filesReused += 1
      continue
    }
    if (!putRes.ok) {
      const excerpt = await readErrorExcerpt(putRes)
      throw new Error(`Transfert refusé pour ${annex.name} (HTTP ${putRes.status})${excerpt}`)
    }
    await putRes.body?.cancel().catch(() => {})
    filesSent += 1
    rawBytes += annex.bytes.byteLength
    wireBytes += wire.byteLength
  }

  return {
    pushed: true,
    unchanged: filesSent === 0,
    mode: 'files',
    url,
    encoding: filesSent > 0 ? 'zstd' : null,
    filesSent,
    filesReused,
    rawBytes,
    wireBytes,
    durationMs: Math.max(0, now() - startedAt)
  }
}

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} o`
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} Ko`
  return `${(bytes / (1024 * 1024)).toFixed(2)} Mo`
}

function formatDuration(ms: number): string {
  return ms < 1000 ? `${ms} ms` : `${(ms / 1000).toFixed(2)} s`
}

export function formatPushReport(result: PushResult, options?: { color?: boolean }): string {
  const c = createPalette(options?.color ?? false)

  if (!result.pushed) {
    const errors = result.report?.summary.errors ?? 0
    const warnings = result.report?.summary.warnings ?? 0
    const lines = [
      `  ${statusMark(c, 'bad')}  ${c.bold}BLOQUÉ${c.reset} — aucun transfert effectué (${errors} erreur(s), ${warnings} avertissement(s))`,
      ...(result.report ? ['', formatReport(result.report, options).trimEnd()] : [])
    ]
    return `${lines.join('\n')}\n`
  }

  if (result.unchanged) {
    return `  ${statusMark(c, 'warn')}  ${c.bold}INCHANGÉ${c.reset} → ${result.url}\n     ${c.dim}Transfert${c.reset}  ${result.filesReused} fichier(s) déjà à jour ${c.dim}·${c.reset} 0 o envoyé ${c.dim}·${c.reset} ${formatDuration(result.durationMs)}\n`
  }

  const ratio = result.rawBytes > 0 ? Math.round((result.wireBytes / result.rawBytes) * 100) : 100
  const encodingLabel = result.encoding ?? 'identity'
  const bytesInfo =
    result.filesSent > 0
      ? `${formatBytes(result.wireBytes)} / ${formatBytes(result.rawBytes)} (${ratio} %)`
      : '0 o'
  return `  ${statusMark(c, 'ok')}  ${c.bold}POUSSÉ${c.reset} ${c.dim}(${encodingLabel})${c.reset} → ${result.url}\n     ${c.dim}Transfert${c.reset}  ${result.filesSent} envoyé(s), ${result.filesReused} réutilisé(s) ${c.dim}·${c.reset} ${bytesInfo} ${c.dim}·${c.reset} ${formatDuration(result.durationMs)}\n`
}
