// Auto-mise à jour SHA-256 multi-OS et notification passive 24 h (exécutable autonome uniquement).

import { chmodSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { dirname, join } from 'node:path'

import { fetchChannel } from '../shared/github-releases.ts'
import { releaseParts, versionGreater } from '../shared/release-tag.ts'
import { createPalette, statusMark } from '../shared/terminal-ui.ts'
import packageJson from './package.json' with { type: 'json' }

const OTTO_SEMVER = packageJson.version
export const OTTO_VERSION = `otto-${OTTO_SEMVER}`

const REPO_DOWNLOAD = 'https://github.com/charnould/pierre/releases/download'
const SHA256_RE = /^[a-f0-9]{64}$/u
const CACHE_TTL_MS = 24 * 60 * 60 * 1000
const PASSIVE_TIMEOUT_MS = 1_500
const ACTIVE_TIMEOUT_MS = 15_000
const BINARY_DOWNLOAD_TIMEOUT_MS = 120_000

type UpdateCache = {
  checkedAt: number
  latestTag: string
}

export type UpdateDeps = {
  currentVersion?: string
  execPath?: string
  platform?: NodeJS.Platform
  arch?: string
  cachePath?: string
  now?: () => number
  loadReleasePage?: (url: string, timeoutMs: number) => Promise<{ status: number; body: string }>
  downloadBytes?: (url: string, timeoutMs: number) => Promise<Uint8Array>
  downloadText?: (url: string, timeoutMs: number) => Promise<string>
  verifyBinaryVersion?: (binaryPath: string) => Promise<string | null>
}

function execBasename(execPath: string): string {
  return execPath.split(/[\\/]/u).at(-1) ?? execPath
}

export function isCompiledBinary(execPath: string = process.execPath): boolean {
  const name = execBasename(execPath).toLowerCase()
  return name !== 'bun' && name !== 'bun.exe'
}

export function assetNameFor(
  platform: NodeJS.Platform = process.platform,
  arch: string = process.arch
): string | null {
  if (platform === 'linux' && arch === 'x64') return 'otto-linux-x64'
  if (platform === 'linux' && arch === 'arm64') return 'otto-linux-arm64'
  if (platform === 'darwin' && arch === 'arm64') return 'otto-macos-arm64'
  if (platform === 'win32' && arch === 'x64') return 'otto-windows-x64.exe'
  return null
}

export function parseChecksumFor(checksums: string, assetName: string): string | null {
  for (const raw of checksums.split(/\r?\n/u)) {
    const line = raw.trim()
    if (!line) continue
    const parts = line.split(/\s+/u)
    const hash = parts[0]?.toLowerCase() ?? ''
    const name = parts[1]?.replace(/^\*/u, '') ?? ''
    if (SHA256_RE.test(hash) && name === assetName) return hash
  }
  return null
}

export function sha256Bytes(bytes: Uint8Array): string {
  const hasher = new Bun.CryptoHasher('sha256')
  hasher.update(bytes)
  return hasher.digest('hex')
}

function defaultCachePath(
  platform: NodeJS.Platform = process.platform,
  env: Record<string, string | undefined> = Bun.env
): string {
  if (platform === 'win32') {
    const localAppData = env['LOCALAPPDATA'] || join(homedir(), 'AppData', 'Local')
    return join(localAppData, 'otto', 'update.json')
  }
  const cacheHome = env['XDG_CACHE_HOME'] || join(homedir(), '.cache')
  return join(cacheHome, 'otto', 'update.json')
}

export function cleanupOldBinary(execPath: string = process.execPath): void {
  if (!isCompiledBinary(execPath)) return
  try {
    rmSync(`${execPath}.old`, { force: true })
  } catch {
    // Best-effort cleanup of previous Windows binary backup.
  }
}

async function defaultLoadReleasePage(
  url: string,
  timeoutMs: number
): Promise<{ status: number; body: string }> {
  const response = await fetch(url, {
    headers: { 'user-agent': OTTO_VERSION },
    redirect: 'follow',
    signal: AbortSignal.timeout(timeoutMs)
  })
  return { status: response.status, body: await response.text() }
}

async function defaultDownloadBytes(url: string, timeoutMs: number): Promise<Uint8Array> {
  const response = await fetch(url, {
    headers: { 'user-agent': OTTO_VERSION },
    redirect: 'follow',
    signal: AbortSignal.timeout(timeoutMs)
  })
  if (!response.ok) throw new Error(`Téléchargement impossible (${response.status}) : ${url}`)
  return new Uint8Array(await response.arrayBuffer())
}

async function defaultDownloadText(url: string, timeoutMs: number): Promise<string> {
  const bytes = await defaultDownloadBytes(url, timeoutMs)
  return new TextDecoder().decode(bytes)
}

async function defaultVerifyBinaryVersion(binaryPath: string): Promise<string | null> {
  const proc = Bun.spawn([binaryPath, '--version'], {
    stdout: 'pipe',
    stderr: 'pipe'
  })
  const [stdout, exitCode] = await Promise.all([new Response(proc.stdout).text(), proc.exited])
  if (exitCode !== 0) return null
  return stdout.trim().split(/\s+/u)[0] ?? null
}

function readCache(path: string): UpdateCache | null {
  try {
    const parsed = JSON.parse(readFileSync(path, 'utf8')) as unknown
    if (!parsed || typeof parsed !== 'object') return null
    const record = parsed as Record<string, unknown>
    if (typeof record['checkedAt'] !== 'number' || typeof record['latestTag'] !== 'string') {
      return null
    }
    return { checkedAt: record['checkedAt'], latestTag: record['latestTag'] }
  } catch {
    return null
  }
}

function writeCache(path: string, cache: UpdateCache): void {
  try {
    mkdirSync(dirname(path), { recursive: true })
    writeFileSync(path, `${JSON.stringify(cache)}\n`, 'utf8')
  } catch {
    // Passive update check must never fail the CLI when cache dir is unwritable.
  }
}

export async function checkPassiveUpdate(options: {
  tty: boolean
  env: Record<string, string | undefined>
  color?: boolean
  deps?: UpdateDeps
}): Promise<string | null> {
  const { tty, env, color = false, deps = {} } = options
  if (!tty) return null
  if (env['CI'] || env['OTTO_NO_UPDATE_CHECK']) return null

  const execPath = deps.execPath ?? process.execPath
  if (!isCompiledBinary(execPath)) return null

  const currentVersion = deps.currentVersion ?? OTTO_VERSION
  const platform = deps.platform ?? process.platform
  const cachePath = deps.cachePath ?? defaultCachePath(platform, env)
  const now = deps.now ?? Date.now
  const loadPage = deps.loadReleasePage ?? defaultLoadReleasePage

  let latestTag: string
  const cached = readCache(cachePath)
  if (cached && now() - cached.checkedAt < CACHE_TTL_MS && now() >= cached.checkedAt) {
    latestTag = cached.latestTag
  } else {
    try {
      const channel = await fetchChannel('otto', (url) => loadPage(url, PASSIVE_TIMEOUT_MS))
      latestTag = channel?.tag ?? ''
      writeCache(cachePath, { checkedAt: now(), latestTag })
    } catch {
      return null
    }
  }

  if (!latestTag || !releaseParts(latestTag) || !versionGreater(latestTag, currentVersion)) {
    return null
  }

  const c = createPalette(color)
  return `  ${statusMark(c, 'warn')}  Mise à jour disponible : ${c.yellow}${latestTag}${c.reset} ${c.dim}(installée : ${currentVersion}) — otto update${c.reset}\n`
}

export async function runUpdate(options: {
  checkOnly: boolean
  color?: boolean
  env?: Record<string, string | undefined>
  stdout: (text: string) => void
  stderr: (text: string) => void
  deps?: UpdateDeps
}): Promise<number> {
  const { checkOnly, color = false, env = Bun.env, stdout, stderr, deps = {} } = options
  const currentVersion = deps.currentVersion ?? OTTO_VERSION
  const execPath = deps.execPath ?? process.execPath
  const platform = deps.platform ?? process.platform
  const arch = deps.arch ?? process.arch
  const cachePath = deps.cachePath ?? defaultCachePath(platform, env)
  const now = deps.now ?? Date.now
  const loadPage = deps.loadReleasePage ?? defaultLoadReleasePage
  const downloadBytes = deps.downloadBytes ?? defaultDownloadBytes
  const downloadText = deps.downloadText ?? defaultDownloadText
  const verifyVersion = deps.verifyBinaryVersion ?? defaultVerifyBinaryVersion
  const c = createPalette(color)

  if (!checkOnly && !isCompiledBinary(execPath)) {
    stderr(
      `  ${statusMark(c, 'bad')}  La mise à jour automatique ne s’applique qu’à l’exécutable compilé (exécuté via ${execBasename(execPath)}). Utiliser « otto update --check » pour vérifier la dernière version.\n`
    )
    return 2
  }

  const latest = await fetchChannel('otto', (url) => loadPage(url, ACTIVE_TIMEOUT_MS))
  if (!latest) {
    stdout(
      `  ${statusMark(c, 'warn')}  Aucune release publique otto disponible ${c.dim}(installée : ${currentVersion})${c.reset}.\n`
    )
    return 0
  }

  writeCache(cachePath, { checkedAt: now(), latestTag: latest.tag })

  if (!versionGreater(latest.tag, currentVersion)) {
    stdout(`  ${statusMark(c, 'ok')}  ${currentVersion} est déjà à jour.\n`)
    return 0
  }

  if (checkOnly) {
    stdout(
      `  ${statusMark(c, 'warn')}  Mise à jour disponible : ${c.yellow}${latest.tag}${c.reset} ${c.dim}(installée : ${currentVersion})${c.reset}.\n`
    )
    return 0
  }

  const asset = assetNameFor(platform, arch)
  if (!asset) {
    throw new Error(
      `Plateforme non prise en charge pour la mise à jour automatique : ${platform}/${arch}.`
    )
  }

  const baseUrl = `${REPO_DOWNLOAD}/${latest.tag}`
  const channelDigest = latest.assets[asset]?.toLowerCase()
  const [checksums, binaryBytes] = await Promise.all([
    channelDigest
      ? Promise.resolve('')
      : downloadText(`${baseUrl}/checksums.txt`, ACTIVE_TIMEOUT_MS),
    downloadBytes(`${baseUrl}/${asset}`, BINARY_DOWNLOAD_TIMEOUT_MS)
  ])

  const expectedHash = channelDigest ?? parseChecksumFor(checksums, asset)
  if (!expectedHash) {
    throw new Error(`Empreinte SHA-256 absente de checksums.txt pour ${asset}.`)
  }
  const actualHash = sha256Bytes(binaryBytes)
  if (actualHash !== expectedHash) {
    throw new Error(
      `Empreinte SHA-256 invalide pour ${asset} (attendu ${expectedHash}, reçu ${actualHash}).`
    )
  }

  const ext = platform === 'win32' ? '.exe' : ''
  const tmpPath = join(dirname(execPath), `.otto-update-${process.pid}-${now()}${ext}`)
  let moved = false
  try {
    await Bun.write(tmpPath, binaryBytes)
    if (platform !== 'win32') chmodSync(tmpPath, 0o755)

    const verified = await verifyVersion(tmpPath)
    if (verified !== latest.tag) {
      throw new Error(
        `L’exécutable téléchargé a renvoyé « ${verified ?? ''} » au lieu de « ${latest.tag} ».`
      )
    }

    if (platform === 'win32') {
      const backupPath = `${execPath}.old`
      rmSync(backupPath, { force: true })
      renameSync(execPath, backupPath)
      try {
        renameSync(tmpPath, execPath)
        moved = true
      } catch (error) {
        try {
          renameSync(backupPath, execPath)
        } catch {
          // Best-effort restore before rethrowing swap failure.
        }
        throw error
      }
    } else {
      renameSync(tmpPath, execPath)
      moved = true
    }
  } finally {
    if (!moved) rmSync(tmpPath, { force: true })
  }

  stdout(`  ${statusMark(c, 'ok')}  Mis à jour : ${currentVersion} → ${latest.tag}\n`)
  return 0
}
