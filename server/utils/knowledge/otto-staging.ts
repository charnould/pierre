import { chmod, mkdir, readdir, rm, stat } from 'node:fs/promises'
import { basename, join } from 'node:path'

import { randomToken } from '../../../shared/crypto'
import { datastorePaths } from '../paths'

const SESSION_TTL_MS = 15 * 60 * 1000
const SESSION_ID_RE = /^[A-Za-z0-9_-]{16,64}$/u

type OttoPlanFile = {
  sha256: string
  bytes: number
}

export type OttoSessionPlan = {
  id: string
  mode: 'core' | 'files'
  createdAt: number
  files: Record<string, OttoPlanFile>
  missing: string[]
}

export type OttoCommitResult = {
  snapshot_id: string
  mode: 'core' | 'files'
  files_updated: number
  files_reused: number
  files_removed: number
  build_id: string | null
}

function ottoStagingRoot(): string {
  return join(datastorePaths().knowledge, '.otto')
}

function isSafeSegment(value: string): boolean {
  return (
    Boolean(value) &&
    value === basename(value) &&
    !value.includes('/') &&
    !value.includes('\\') &&
    value !== '.' &&
    value !== '..'
  )
}

export function isValidOttoSessionId(id: string): boolean {
  return SESSION_ID_RE.test(id)
}

export function isSafeOttoFilename(filename: string): boolean {
  return isSafeSegment(filename)
}

function sessionDir(id: string): string {
  return join(ottoStagingRoot(), id)
}
function planFilePath(id: string): string {
  return join(sessionDir(id), 'plan.json')
}
function stagedFilePath(id: string, filename: string): string {
  return join(sessionDir(id), 'files', filename)
}
function committedMarkerPath(id: string): string {
  return join(ottoStagingRoot(), `${id}.committed.json`)
}

async function ensurePrivateDir(dir: string): Promise<void> {
  await mkdir(dir, { recursive: true, mode: 0o700 })
  await chmod(dir, 0o700)
}

async function writePrivateFile(path: string, data: string | Uint8Array): Promise<void> {
  await Bun.write(path, data)
  await chmod(path, 0o600)
}

export async function pruneExpiredOttoSessions(now = Date.now()): Promise<void> {
  const root = ottoStagingRoot()
  const entries = await readdir(root, { withFileTypes: true }).catch(
    (error: NodeJS.ErrnoException) => {
      if (error.code === 'ENOENT') return []
      throw error
    }
  )
  await Promise.all(
    entries.map(async (entry) => {
      const target = join(root, entry.name)
      const info = await stat(target).catch(() => null)
      if (!info || now - info.mtimeMs <= SESSION_TTL_MS) return
      await rm(target, { recursive: true, force: true })
    })
  )
}

export async function createOttoSession(
  plan: Omit<OttoSessionPlan, 'id' | 'createdAt'>
): Promise<OttoSessionPlan> {
  await pruneExpiredOttoSessions()
  const id = randomToken(32)
  const record: OttoSessionPlan = { id, createdAt: Date.now(), ...plan }
  await ensurePrivateDir(ottoStagingRoot())
  await ensurePrivateDir(sessionDir(id))
  await ensurePrivateDir(join(sessionDir(id), 'files'))
  await writePrivateFile(planFilePath(id), JSON.stringify(record))
  return record
}

export async function readOttoSession(id: string): Promise<OttoSessionPlan | null> {
  if (!isValidOttoSessionId(id)) return null
  const file = Bun.file(planFilePath(id))
  if (!(await file.exists())) return null
  try {
    return (await file.json()) as OttoSessionPlan
  } catch {
    return null
  }
}

export async function writeOttoStagedFile(
  id: string,
  filename: string,
  bytes: Uint8Array
): Promise<void> {
  await writePrivateFile(stagedFilePath(id, filename), bytes)
}

export async function getOttoStagedFilePath(id: string, filename: string): Promise<string | null> {
  const path = stagedFilePath(id, filename)
  return (await Bun.file(path).exists()) ? path : null
}

export async function readOttoStagedFile(id: string, filename: string): Promise<Uint8Array | null> {
  const file = Bun.file(stagedFilePath(id, filename))
  if (!(await file.exists())) return null
  return new Uint8Array(await file.arrayBuffer())
}

export async function readOttoCommitMarker(id: string): Promise<OttoCommitResult | null> {
  if (!isValidOttoSessionId(id)) return null
  const file = Bun.file(committedMarkerPath(id))
  if (!(await file.exists())) return null
  try {
    return (await file.json()) as OttoCommitResult
  } catch {
    return null
  }
}

export async function markOttoSessionCommitted(
  id: string,
  result: OttoCommitResult
): Promise<void> {
  await ensurePrivateDir(ottoStagingRoot())
  await writePrivateFile(committedMarkerPath(id), JSON.stringify(result))
  await rm(sessionDir(id), { recursive: true, force: true })
}
