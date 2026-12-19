// Client HTTP ouvert `otto push` : auto-audit local + SHA-256 en une seule passe streaming,
// déduplication par fichier (PLAN -> PUT zstd/gzip/identity -> COMMIT), zéro secret en argument.

import { readdir, stat } from 'node:fs/promises'
import { basename, join } from 'node:path'

import { auditBundleForPush, type AuditReport, type FileDigest, formatReport } from './audit'
import { MANIFEST_FILENAME, SPEC_VERSION } from './schema'
import { OTTO_VERSION } from './update'

export type PushEncoding = 'zstd' | 'gzip' | 'identity'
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

const contentTypeForFilename = (filename: string): string => {
  if (filename === MANIFEST_FILENAME) return 'application/json; charset=utf-8'
  const lower = filename.toLowerCase()
  for (const [ext, mime] of ANNEX_CONTENT_TYPES) {
    if (lower.endsWith(ext)) return mime
  }
  return 'application/octet-stream'
}

const isSupportedAnnexFilename = (filename: string): boolean => {
  const lower = filename.toLowerCase()
  return ANNEX_CONTENT_TYPES.some(([ext]) => lower.endsWith(ext))
}

const isCoreFilename = (filename: string): boolean => filename.toLowerCase().startsWith('core.')

const isTextAnnexFilename = (filename: string): boolean => {
  const lower = filename.toLowerCase()
  return lower.endsWith('.csv') || lower.endsWith('.md')
}

const sha256Hex = (bytes: Uint8Array): string =>
  new Bun.CryptoHasher('sha256').update(bytes).digest('hex')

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
  encoding: PushEncoding | null
  filesSent: number
  filesReused: number
  rawBytes: number
  wireBytes: number
  durationMs: number
  serverResponse?: unknown
  report?: AuditReport
}

const PLAN_TIMEOUT_MS = 30_000
const PUT_TIMEOUT_MS = 120_000
const COMMIT_TIMEOUT_MS = 30_000
const RETRY_DELAYS_MS = [1_000, 3_000] as const
const RETRYABLE_STATUSES = new Set([429, 502, 503, 504])
const VALID_ENCODINGS = new Set<PushEncoding>(['zstd', 'gzip', 'identity'])
const LOOPBACK_HOSTS = new Set(['localhost', '127.0.0.1', '::1', '[::1]'])

export const normalizePushUrl = (rawUrl: string): string => {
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

export const resolveAuthToken = async (
  env: Record<string, string | undefined>
): Promise<string | null> => {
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

const readErrorExcerpt = async (response: Response): Promise<string> => {
  try {
    const text = (await response.text()).trim()
    if (!text) return ''
    return text.length > 200 ? ` — ${text.slice(0, 197)}...` : ` — ${text}`
  } catch {
    return ''
  }
}

const fetchWithRetry = async (
  url: string,
  init: Omit<RequestInit, 'signal'>,
  timeoutMs: number,
  deps: Required<Pick<PushDeps, 'fetch' | 'sleep'>>
): Promise<Response> => {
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

const parsePlanPayload = (
  raw: unknown,
  knownFiles: ReadonlyMap<string, FileDigest>
): { id: string; missing: string[]; encoding: PushEncoding } => {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    throw new Error('Réponse PLAN invalide : objet JSON attendu.')
  }
  const obj = raw as Record<string, unknown>
  const id = obj['id']
  if (
    typeof id !== 'string' ||
    id.trim() === '' ||
    id.includes('/') ||
    id.includes('\\') ||
    id.includes('..')
  ) {
    const label = typeof id === 'string' ? id : id == null ? '' : JSON.stringify(id)
    throw new Error(`Identifiant de session PLAN invalide : « ${label} ».`)
  }

  const rawMissing = obj['missing']
  if (!Array.isArray(rawMissing)) {
    throw new Error('Réponse PLAN invalide : tableau « missing » attendu.')
  }
  const missing: string[] = []
  const seen = new Set<string>()
  for (const item of rawMissing) {
    if (typeof item !== 'string' || !knownFiles.has(item)) {
      throw new Error(`Fichier inconnu demandé dans PLAN.missing : « ${String(item)} ».`)
    }
    if (!seen.has(item)) {
      seen.add(item)
      missing.push(item)
    }
  }

  const rawEncoding = obj['encoding'] ?? 'zstd'
  if (typeof rawEncoding !== 'string' || !VALID_ENCODINGS.has(rawEncoding as PushEncoding)) {
    const label = typeof rawEncoding === 'string' ? rawEncoding : JSON.stringify(rawEncoding)
    throw new Error(
      `Encodage non pris en charge dans PLAN.encoding : « ${label} » (attendu : zstd, gzip ou identity).`
    )
  }

  return { id, missing, encoding: rawEncoding as PushEncoding }
}

const compressPayload = (
  bytes: Uint8Array<ArrayBuffer>,
  encoding: PushEncoding
): Uint8Array<ArrayBuffer> => {
  if (encoding === 'zstd') return Bun.zstdCompressSync(bytes) as Uint8Array<ArrayBuffer>
  if (encoding === 'gzip') return Bun.gzipSync(bytes)
  return bytes
}

type PreparedPushSource =
  | {
      mode: 'core'
      valid: boolean
      specVersion: string
      digests: ReadonlyMap<string, FileDigest>
      readFileBytes: (filename: string) => Promise<Uint8Array<ArrayBuffer>>
      close: () => void
      report: AuditReport
    }
  | {
      mode: 'files'
      valid: true
      digests: ReadonlyMap<string, FileDigest>
      readFileBytes: (filename: string) => Promise<Uint8Array<ArrayBuffer>>
      close: () => void
    }

const prepareAnnexFiles = async (
  filePaths: readonly string[],
  noPii: boolean
): Promise<PreparedPushSource> => {
  if (noPii) {
    throw new Error('Option --no-pii réservée aux lots Core Data HLM.')
  }
  const utf8 = new TextDecoder('utf-8', { fatal: true })
  const digests = new Map<string, FileDigest>()
  const pathByName = new Map<string, string>()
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
    digests.set(name, { sha256: sha256Hex(bytes), bytes: bytes.byteLength })
    pathByName.set(name, filePath)
  }

  const sorted = new Map<string, FileDigest>(
    [...digests.entries()].sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
  )

  return {
    mode: 'files',
    valid: true,
    digests: sorted,
    readFileBytes: async (filename: string) => {
      const target = pathByName.get(filename)
      if (!target) throw new Error(`Fichier introuvable : ${filename}`)
      return new Uint8Array(await Bun.file(target).arrayBuffer())
    },
    close: () => {}
  }
}

const preparePushSource = async (
  sourcePath: string,
  options: { strict: boolean; noPii: boolean }
): Promise<PreparedPushSource> => {
  let info
  try {
    info = await stat(sourcePath)
  } catch {
    throw new Error(`Source introuvable : ${sourcePath}`)
  }

  if (info.isFile()) {
    const lower = sourcePath.toLowerCase()
    if (lower.endsWith('.zip') || lower.endsWith('.sqlite')) {
      const audit = await auditBundleForPush(sourcePath, options)
      return {
        mode: 'core',
        valid: audit.report.valid,
        specVersion: audit.report.specVersion ?? SPEC_VERSION,
        digests: audit.digests,
        readFileBytes: audit.readFileBytes,
        close: audit.close,
        report: audit.report
      }
    }
    return prepareAnnexFiles([sourcePath], options.noPii)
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
      .sort()

    if (fileNames.length === 0) {
      throw new Error(`Dossier vide : aucun fichier à pousser dans ${sourcePath}.`)
    }

    const hasCoreFiles = fileNames.some((name) => isCoreFilename(name))
    if (hasCoreFiles) {
      const audit = await auditBundleForPush(sourcePath, options)
      return {
        mode: 'core',
        valid: audit.report.valid,
        specVersion: audit.report.specVersion ?? SPEC_VERSION,
        digests: audit.digests,
        readFileBytes: audit.readFileBytes,
        close: audit.close,
        report: audit.report
      }
    }

    return prepareAnnexFiles(
      fileNames.map((name) => join(sourcePath, name)),
      options.noPii
    )
  }

  throw new Error(`Type de source non pris en charge : ${sourcePath}`)
}

export const pushBundle = async (
  sourcePath: string,
  rawUrl: string,
  options: PushOptions = {}
): Promise<PushResult> => {
  const strict = options.strict ?? false
  const noPii = options.noPii ?? false
  const env = options.env ?? process.env
  const now = options.deps?.now ?? Date.now
  const startedAt = now()

  const url = normalizePushUrl(rawUrl)
  const token = await resolveAuthToken(env)

  // 1. Gatekeeper local + SHA-256 canonique avant le moindre octet réseau.
  const prepared = await preparePushSource(sourcePath, { strict, noPii })
  try {
    if (!prepared.valid) {
      return {
        pushed: false,
        unchanged: false,
        mode: prepared.mode,
        url,
        encoding: null,
        filesSent: 0,
        filesReused: 0,
        rawBytes: 0,
        wireBytes: 0,
        durationMs: Math.max(0, now() - startedAt),
        report: prepared.report
      }
    }

    const manifestFiles: Record<string, { sha256: string; bytes: number }> = {}
    for (const [name, digest] of prepared.digests) {
      manifestFiles[name] = digest
    }

    const netDeps = {
      fetch:
        options.deps?.fetch ??
        ((input: string, init?: RequestInit) => globalThis.fetch(input, init)),
      sleep:
        options.deps?.sleep ??
        ((ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms)))
    }

    const baseHeaders: Record<string, string> = {
      'User-Agent': OTTO_VERSION,
      ...(token ? { Authorization: `Bearer ${token}` } : {})
    }

    // 2. Étape PLAN : POST <url>
    const planPayload =
      prepared.mode === 'core'
        ? { spec_version: prepared.specVersion, files: manifestFiles }
        : { files: manifestFiles }

    const planResponse = await fetchWithRetry(
      url,
      {
        method: 'POST',
        headers: {
          ...baseHeaders,
          'Content-Type': 'application/json',
          Accept: 'application/json'
        },
        body: JSON.stringify(planPayload)
      },
      PLAN_TIMEOUT_MS,
      netDeps
    )

    if (planResponse.status === 204 || planResponse.status === 304) {
      return {
        pushed: true,
        unchanged: true,
        mode: prepared.mode,
        url,
        encoding: null,
        filesSent: 0,
        filesReused: prepared.digests.size,
        rawBytes: 0,
        wireBytes: 0,
        durationMs: Math.max(0, now() - startedAt),
        ...(prepared.mode === 'core' ? { report: prepared.report } : {})
      }
    }

    if (planResponse.status !== 200 && planResponse.status !== 201) {
      const excerpt = await readErrorExcerpt(planResponse)
      throw new Error(`PLAN refusé par ${url} (HTTP ${planResponse.status})${excerpt}`)
    }

    let planJson: unknown
    try {
      planJson = await planResponse.json()
    } catch {
      throw new Error(`Réponse PLAN non JSON de ${url}.`)
    }
    const plan = parsePlanPayload(planJson, prepared.digests)

    // 3. Étape PUT : lecture & envoi séquentiel uniquement pour les fichiers manquants.
    let rawBytes = 0
    let wireBytes = 0
    for (const filename of plan.missing) {
      const raw = await prepared.readFileBytes(filename)
      const sha256 = prepared.digests.get(filename)!.sha256
      const wire = compressPayload(raw, plan.encoding)
      const putUrl = `${url}/${encodeURIComponent(plan.id)}/${encodeURIComponent(filename)}`
      const putHeaders: Record<string, string> = {
        ...baseHeaders,
        'Content-Type': contentTypeForFilename(filename),
        'X-Content-SHA256': sha256,
        ...(plan.encoding !== 'identity' ? { 'Content-Encoding': plan.encoding } : {})
      }

      const putResponse = await fetchWithRetry(
        putUrl,
        {
          method: 'PUT',
          headers: putHeaders,
          body: wire
        },
        PUT_TIMEOUT_MS,
        netDeps
      )
      if (!putResponse.ok) {
        const excerpt = await readErrorExcerpt(putResponse)
        throw new Error(`Transfert refusé pour ${filename} (HTTP ${putResponse.status})${excerpt}`)
      }
      await putResponse.body?.cancel().catch(() => {})
      rawBytes += raw.byteLength
      wireBytes += wire.byteLength
    }

    // 4. Étape COMMIT : POST <url>/<id>/commit
    const commitUrl = `${url}/${encodeURIComponent(plan.id)}/commit`
    const commitResponse = await fetchWithRetry(
      commitUrl,
      {
        method: 'POST',
        headers: {
          ...baseHeaders,
          Accept: 'application/json',
          'Idempotency-Key': plan.id
        }
      },
      COMMIT_TIMEOUT_MS,
      netDeps
    )

    if (!commitResponse.ok) {
      const excerpt = await readErrorExcerpt(commitResponse)
      throw new Error(`COMMIT refusé par ${commitUrl} (HTTP ${commitResponse.status})${excerpt}`)
    }

    let serverResponse: unknown
    try {
      const text = (await commitResponse.text()).trim()
      if (text) serverResponse = JSON.parse(text) as unknown
    } catch {
      // Corps non JSON ou vide autorisé sur COMMIT 2xx.
    }

    const filesSent = plan.missing.length
    const filesReused = prepared.digests.size - filesSent

    return {
      pushed: true,
      unchanged: false,
      mode: prepared.mode,
      url,
      encoding: plan.encoding,
      filesSent,
      filesReused,
      rawBytes,
      wireBytes,
      durationMs: Math.max(0, now() - startedAt),
      ...(serverResponse !== undefined ? { serverResponse } : {}),
      ...(prepared.mode === 'core' ? { report: prepared.report } : {})
    }
  } finally {
    prepared.close()
  }
}

const formatBytes = (bytes: number): string => {
  if (bytes < 1024) return `${bytes} o`
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} Ko`
  return `${(bytes / (1024 * 1024)).toFixed(2)} Mo`
}

const formatDuration = (ms: number): string =>
  ms < 1000 ? `${ms} ms` : `${(ms / 1000).toFixed(2)} s`

export const formatPushReport = (result: PushResult, options?: { color?: boolean }): string => {
  const color = options?.color ?? false
  const bold = color ? '\u001b[1m' : ''
  const dim = color ? '\u001b[2m' : ''
  const green = color ? '\u001b[32m' : ''
  const red = color ? '\u001b[31m' : ''
  const cyan = color ? '\u001b[36m' : ''
  const reset = color ? '\u001b[0m' : ''

  if (!result.pushed) {
    const errors = result.report?.summary.errors ?? 0
    const warnings = result.report?.summary.warnings ?? 0
    const lines = [
      `${bold}${red}BLOQUÉ${reset} — aucun transfert effectué (${errors} erreur(s), ${warnings} avertissement(s))`,
      ...(result.report ? ['', formatReport(result.report, options).trimEnd()] : [])
    ]
    return `${lines.join('\n')}\n`
  }

  if (result.unchanged) {
    return `${bold}${cyan}INCHANGÉ${reset} → ${result.url}\n${dim}Transfert :${reset} ${result.filesReused} fichier(s) déjà à jour · 0 o envoyé · ${formatDuration(result.durationMs)}\n`
  }

  const ratio = result.rawBytes > 0 ? Math.round((result.wireBytes / result.rawBytes) * 100) : 100
  const encodingLabel = result.encoding ?? 'identity'
  const bytesInfo =
    result.filesSent > 0
      ? `${formatBytes(result.wireBytes)} / ${formatBytes(result.rawBytes)} (${ratio} %)`
      : '0 o'
  return `${bold}${green}POUSSÉ${reset} ${dim}(${encodingLabel})${reset} → ${result.url}\n${dim}Transfert :${reset} ${result.filesSent} envoyé(s), ${result.filesReused} réutilisé(s) · ${bytesInfo} · ${formatDuration(result.durationMs)}\n`
}
