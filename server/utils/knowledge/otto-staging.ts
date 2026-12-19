import { mkdir, readdir, rm, stat } from 'node:fs/promises'
import { basename, join } from 'node:path'

import { datastorePaths } from '../paths'

const SESSION_TTL_MS = 15 * 60 * 1000
const SESSION_ID_RE = /^[a-z0-9][a-z0-9_-]{0,63}$/iu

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

const ottoStagingRoot = (): string => join(datastorePaths().knowledge, '.otto')

const isSafeSegment = (value: string): boolean =>
  Boolean(value) &&
  value === basename(value) &&
  !value.includes('/') &&
  !value.includes('\\') &&
  value !== '.' &&
  value !== '..'

export const isValidOttoSessionId = (id: string): boolean => SESSION_ID_RE.test(id)

export const isSafeOttoFilename = (filename: string): boolean => isSafeSegment(filename)

const sessionDir = (id: string): string => join(ottoStagingRoot(), id)
const planFilePath = (id: string): string => join(sessionDir(id), 'plan.json')
const stagedFilePath = (id: string, filename: string): string =>
  join(sessionDir(id), 'files', filename)
const committedMarkerPath = (id: string): string => join(ottoStagingRoot(), `${id}.committed.json`)

export const pruneExpiredOttoSessions = async (now = Date.now()): Promise<void> => {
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

export const createOttoSession = async (
  plan: Omit<OttoSessionPlan, 'id' | 'createdAt'>
): Promise<OttoSessionPlan> => {
  await pruneExpiredOttoSessions()
  const id = Bun.randomUUIDv7()
  const record: OttoSessionPlan = { id, createdAt: Date.now(), ...plan }
  await mkdir(join(sessionDir(id), 'files'), { recursive: true })
  await Bun.write(planFilePath(id), JSON.stringify(record))
  return record
}

export const readOttoSession = async (id: string): Promise<OttoSessionPlan | null> => {
  if (!isValidOttoSessionId(id)) return null
  const file = Bun.file(planFilePath(id))
  if (!(await file.exists())) return null
  try {
    return (await file.json()) as OttoSessionPlan
  } catch {
    return null
  }
}

export const writeOttoStagedFile = async (
  id: string,
  filename: string,
  bytes: Uint8Array
): Promise<void> => {
  await Bun.write(stagedFilePath(id, filename), bytes)
}

export const getOttoStagedFilePath = async (
  id: string,
  filename: string
): Promise<string | null> => {
  const path = stagedFilePath(id, filename)
  return (await Bun.file(path).exists()) ? path : null
}

export const readOttoStagedFile = async (
  id: string,
  filename: string
): Promise<Uint8Array | null> => {
  const file = Bun.file(stagedFilePath(id, filename))
  if (!(await file.exists())) return null
  return new Uint8Array(await file.arrayBuffer())
}

export const readOttoCommitMarker = async (id: string): Promise<OttoCommitResult | null> => {
  if (!isValidOttoSessionId(id)) return null
  const file = Bun.file(committedMarkerPath(id))
  if (!(await file.exists())) return null
  try {
    return (await file.json()) as OttoCommitResult
  } catch {
    return null
  }
}

export const markOttoSessionCommitted = async (
  id: string,
  result: OttoCommitResult
): Promise<void> => {
  await mkdir(ottoStagingRoot(), { recursive: true })
  await Bun.write(committedMarkerPath(id), JSON.stringify(result))
  await rm(sessionDir(id), { recursive: true, force: true })
}
