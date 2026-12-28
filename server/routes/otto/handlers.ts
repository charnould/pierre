import type { Context } from 'hono'
import { z } from 'zod'

import {
  CORE_META_FILENAME,
  coreDataContractForFilename,
  isCompatibleCoreSpecVersion,
  REQUIRED_CORE_FILENAMES,
  resemblesCoreDataFilename
} from '../../../shared/core-data'
import { parseJsonBody } from '../../utils/http-body'
import { requestKnowledgeBuild } from '../../utils/knowledge/build-coordinator'
import { CoreImportError } from '../../utils/knowledge/core-import'
import {
  importOttoCoreFiles,
  importOttoFiles,
  inferKnowledgeFileType,
  KnowledgeImportError
} from '../../utils/knowledge/import-files'
import { KnowledgeCsvError } from '../../utils/knowledge/ingest-files'
import { listKnowledgeSources, readOttoCoreMetaHash } from '../../utils/knowledge/knowledge-sources'
import {
  createOttoSession,
  getOttoStagedFilePath,
  isSafeOttoFilename,
  isValidOttoSessionId,
  markOttoSessionCommitted,
  type OttoCommitResult,
  readOttoCommitMarker,
  readOttoSession,
  readOttoStagedFile,
  writeOttoStagedFile
} from '../../utils/knowledge/otto-staging'
import { recordTelemetry } from '../../utils/telemetry'

export const MAX_OTTO_PUT_BYTES = 256 * 1024 * 1024
const MAX_OTTO_RAW_BYTES = 512 * 1024 * 1024

const Sha256HexSchema = z.string().regex(/^[a-f0-9]{64}$/u)

const PlanBodySchema = z
  .object({
    spec_version: z.string().trim().min(1).optional(),
    files: z.record(
      z.string().trim().min(1),
      z
        .object({
          sha256: Sha256HexSchema,
          bytes: z.number().int().positive().max(MAX_OTTO_RAW_BYTES)
        })
        .strict()
    )
  })
  .strict()

function apiError(c: Context, status: 400 | 404 | 409 | 413 | 500, code: string, message: string) {
  return c.json({ error: { code, message } }, status)
}

function sha256Hex(bytes: Uint8Array): string {
  return new Bun.CryptoHasher('sha256').update(bytes).digest('hex')
}

function existingFileHashes(): Map<string, string> {
  const hashes = new Map<string, string>()
  for (const source of listKnowledgeSources()) {
    const hash = source.fileHash ?? source.contentHash
    if (hash) hashes.set(source.originalName.toLocaleLowerCase('fr'), hash)
  }
  const coreMetaHash = readOttoCoreMetaHash()
  if (coreMetaHash) hashes.set(CORE_META_FILENAME, coreMetaHash)
  return hashes
}

function existingCoreFilenames(): Set<string> {
  const names = new Set<string>()
  for (const source of listKnowledgeSources()) {
    const contract = coreDataContractForFilename(source.originalName)
    if (contract) names.add(contract.filename)
  }
  return names
}

function validatePlanFiles(
  rawFiles: Record<string, { sha256: string; bytes: number }>,
  specVersion?: string
): {
  mode: 'core' | 'files'
  files: Record<string, { sha256: string; bytes: number }>
} {
  const entries = Object.entries(rawFiles)
  if (entries.length === 0) {
    throw new KnowledgeImportError(400, 'missing_file', 'Aucun fichier déclaré dans le plan.')
  }

  const normalized: Record<string, { sha256: string; bytes: number }> = {}
  const seenLower = new Set<string>()
  for (const [rawName, meta] of entries) {
    const name = rawName.normalize('NFC')
    if (!isSafeOttoFilename(name)) {
      throw new KnowledgeImportError(400, 'invalid_filename', `Nom de fichier invalide : ${name}`)
    }
    const lower = name.toLocaleLowerCase('fr')
    if (seenLower.has(lower)) {
      throw new KnowledgeImportError(
        409,
        'filename_conflict',
        `${name} est déclaré plusieurs fois.`
      )
    }
    seenLower.add(lower)
    normalized[name] = meta
  }

  const names = Object.keys(normalized)
  const hasCoreMeta = CORE_META_FILENAME in normalized
  const hasAnyCore = names.some((name) => resemblesCoreDataFilename(name))

  if (hasCoreMeta || hasAnyCore) {
    if (specVersion !== undefined && !isCompatibleCoreSpecVersion(specVersion)) {
      throw new KnowledgeImportError(
        400,
        'unsupported_spec_version',
        `Version Core Data HLM non prise en charge : ${specVersion}.`
      )
    }
    if (!hasCoreMeta) {
      throw new KnowledgeImportError(
        400,
        'missing_core_manifest',
        'Un lot Core Data HLM doit inclure core.meta.json (généré par otto build).'
      )
    }
    for (const required of REQUIRED_CORE_FILENAMES) {
      if (!(required in normalized)) {
        throw new KnowledgeImportError(
          400,
          'missing_core_table',
          `Table socle Core Data HLM manquante : ${required}.`
        )
      }
    }
    for (const name of names) {
      if (name === CORE_META_FILENAME) continue
      if (!coreDataContractForFilename(name)) {
        throw new KnowledgeImportError(
          400,
          'invalid_core_filename',
          `Fichier Core Data non reconnu : ${name}`
        )
      }
    }
    return { mode: 'core', files: normalized }
  }

  for (const name of names) {
    if (!inferKnowledgeFileType(name)) {
      throw new KnowledgeImportError(400, 'unsupported_file', `Format non pris en charge : ${name}`)
    }
  }
  return { mode: 'files', files: normalized }
}

export async function postOttoPlan(c: Context) {
  const parsed = await parseJsonBody(c, PlanBodySchema, {
    code: 'invalid_plan',
    invalidJsonMessage: 'Manifeste PLAN invalide.',
    validationMessage: 'Manifeste PLAN invalide.'
  })
  if (!parsed.ok) return parsed.response

  let validated: ReturnType<typeof validatePlanFiles>
  try {
    validated = validatePlanFiles(parsed.data.files, parsed.data.spec_version)
  } catch (error) {
    if (error instanceof KnowledgeImportError) {
      return apiError(c, error.status, error.code, error.message)
    }
    throw error
  }

  const knownHashes = existingFileHashes()
  const missing: string[] = []
  for (const [name, meta] of Object.entries(validated.files)) {
    const existingHash = knownHashes.get(name.toLocaleLowerCase('fr'))
    if (existingHash !== meta.sha256) {
      missing.push(name)
    }
  }

  const hasRemovedCoreTables =
    validated.mode === 'core' &&
    [...existingCoreFilenames()].some((name) => !(name in validated.files))

  if (missing.length === 0 && !hasRemovedCoreTables) {
    return c.body(null, 204)
  }

  const session = await createOttoSession({
    mode: validated.mode,
    files: validated.files,
    missing
  })
  return c.json({ id: session.id, missing: session.missing, encoding: 'zstd' }, 201)
}

export async function putOttoFile(c: Context) {
  const id = c.req.param('id')
  const rawFilename = c.req.param('filename')
  if (!id || !rawFilename || !isValidOttoSessionId(id)) {
    return apiError(c, 404, 'unknown_session', 'Session OTTO introuvable.')
  }
  const filename = rawFilename.normalize('NFC')
  if (!isSafeOttoFilename(filename)) {
    return apiError(c, 400, 'invalid_filename', 'Nom de fichier invalide.')
  }

  const session = await readOttoSession(id)
  const expected = session?.files[filename]
  if (!session || !expected || !session.missing.includes(filename)) {
    return apiError(c, 404, 'unknown_file', 'Fichier ou session OTTO introuvable.')
  }

  const wire = new Uint8Array(await c.req.arrayBuffer())
  const encoding = (c.req.header('content-encoding') ?? 'identity').toLowerCase()
  let raw: Uint8Array
  try {
    if (encoding === 'zstd') raw = new Uint8Array(Bun.zstdDecompressSync(wire))
    else if (encoding === 'gzip') raw = new Uint8Array(Bun.gunzipSync(wire))
    else if (encoding === 'identity') raw = wire
    else {
      return apiError(c, 400, 'unsupported_encoding', `Encodage non pris en charge : ${encoding}`)
    }
  } catch {
    return apiError(c, 400, 'invalid_compression', `Impossible de décompresser ${filename}.`)
  }

  if (raw.byteLength > MAX_OTTO_RAW_BYTES) {
    return apiError(c, 413, 'file_too_large', `Le fichier décompressé dépasse 512 Mo.`)
  }

  const headerSha = c.req.header('x-content-sha256')
  const actualSha = sha256Hex(raw)
  if (
    headerSha !== expected.sha256 ||
    actualSha !== expected.sha256 ||
    raw.byteLength !== expected.bytes
  ) {
    return apiError(
      c,
      400,
      'digest_mismatch',
      `Empreinte SHA-256 ou taille incohérente pour ${filename}.`
    )
  }

  await writeOttoStagedFile(id, filename, raw)
  return c.body(null, 204)
}

const pendingOttoCommits = new Map<
  string,
  Promise<{ status: 200 | 400 | 404 | 409 | 500; body: unknown }>
>()

async function runOttoCommit(
  id: string
): Promise<{ status: 200 | 400 | 404 | 409 | 500; body: unknown }> {
  const alreadyCommitted = await readOttoCommitMarker(id)
  if (alreadyCommitted) {
    return { status: 200, body: alreadyCommitted }
  }

  const session = await readOttoSession(id)
  if (!session) {
    return {
      status: 404,
      body: {
        error: {
          code: 'unknown_session',
          message: 'Session OTTO introuvable ou expirée.'
        }
      }
    }
  }

  try {
    const allFilenames = Object.keys(session.files)
    let shouldBuild = false
    let removedCount = 0

    if (session.mode === 'core') {
      let manifestBytes: Uint8Array | null = null
      const stagedCsvs: Array<{
        name: string
        path: string
        sha256: string
        bytes: number
      }> = []
      for (const filename of session.missing) {
        if (filename === CORE_META_FILENAME) {
          const bytes = await readOttoStagedFile(id, filename)
          if (!bytes) {
            return {
              status: 400,
              body: {
                error: {
                  code: 'incomplete_session',
                  message: `Fichier manquant avant commit : ${filename}.`
                }
              }
            }
          }
          manifestBytes = bytes
          continue
        }
        const path = await getOttoStagedFilePath(id, filename)
        if (!path) {
          return {
            status: 400,
            body: {
              error: {
                code: 'incomplete_session',
                message: `Fichier manquant avant commit : ${filename}.`
              }
            }
          }
        }
        const meta = session.files[filename]!
        stagedCsvs.push({
          name: filename,
          path,
          sha256: meta.sha256,
          bytes: meta.bytes
        })
      }
      const outcome = await importOttoCoreFiles({
        delivered: stagedCsvs,
        manifestBytes,
        allFilenames
      })
      shouldBuild = outcome.shouldBuild
      removedCount = outcome.removedCount
    } else {
      const delivered: Array<{ name: string; bytes: Uint8Array }> = []
      for (const filename of session.missing) {
        const bytes = await readOttoStagedFile(id, filename)
        if (!bytes) {
          return {
            status: 400,
            body: {
              error: {
                code: 'incomplete_session',
                message: `Fichier manquant avant commit : ${filename}.`
              }
            }
          }
        }
        delivered.push({ name: filename, bytes })
      }
      const outcome = await importOttoFiles({ delivered })
      shouldBuild = outcome.shouldBuild
      removedCount = outcome.removedCount
    }

    const build = shouldBuild ? requestKnowledgeBuild('otto', 'otto') : null
    const result: OttoCommitResult = {
      snapshot_id: id,
      mode: session.mode,
      files_updated: session.missing.length,
      files_reused: allFilenames.length - session.missing.length,
      files_removed: removedCount,
      build_id: build?.id ?? null
    }
    await markOttoSessionCommitted(id, result)
    recordTelemetry('donnees.otto_entrant')
    return { status: 200, body: result }
  } catch (error) {
    if (error instanceof KnowledgeImportError || error instanceof CoreImportError) {
      return {
        status: error.status,
        body: { error: { code: error.code, message: error.message } }
      }
    }
    if (error instanceof KnowledgeCsvError) {
      return {
        status: 400,
        body: { error: { code: error.code, message: error.message } }
      }
    }
    console.error(error)
    return {
      status: 500,
      body: {
        error: {
          code: 'commit_failed',
          message: 'Impossible de valider l’import OTTO.'
        }
      }
    }
  }
}

export async function postOttoCommit(c: Context) {
  const id = c.req.param('id')
  if (!id || !isValidOttoSessionId(id)) {
    return apiError(c, 404, 'unknown_session', 'Session OTTO introuvable.')
  }
  const idempotencyKey = c.req.header('idempotency-key')
  if (idempotencyKey && idempotencyKey !== id) {
    return apiError(c, 400, 'invalid_idempotency_key', 'Idempotency-Key incohérente.')
  }

  let inflight = pendingOttoCommits.get(id)
  if (!inflight) {
    inflight = runOttoCommit(id).finally(() => {
      pendingOttoCommits.delete(id)
    })
    pendingOttoCommits.set(id, inflight)
  }
  const outcome = await inflight
  return c.json(outcome.body, outcome.status)
}
