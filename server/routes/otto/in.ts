import { basename } from 'node:path'

import type { Context } from 'hono'

import { coreDataContractForFilename, resemblesCoreDataFilename } from '../../../shared/core-data'
import { CoreImportError, importCoreDataSqlite } from '../../utils/knowledge/core-import'
import {
  applyAnnexWrites,
  inferKnowledgeFileType,
  KnowledgeImportError,
  prepareAnnexEntries
} from '../../utils/knowledge/import-files'
import { KnowledgeCsvError } from '../../utils/knowledge/ingest-files'
import {
  findKnowledgeSourcesByFilename,
  listKnowledgeSources,
  readOttoCoreSha256
} from '../../utils/knowledge/knowledge-sources'
import { recordTelemetry } from '../../utils/telemetry'

export const MAX_OTTO_PUT_BYTES = 256 * 1024 * 1024
const MAX_OTTO_RAW_BYTES = 512 * 1024 * 1024

const SHA256_HEX_RE = /^[a-f0-9]{64}$/u
const ZSTD_MAGIC = [0x28, 0xb5, 0x2f, 0xfd] as const

function apiError(c: Context, status: 400 | 404 | 409 | 413 | 500, code: string, message: string) {
  c.header('Cache-Control', 'private, no-store')
  return c.json({ error: { code, message } }, status)
}

function sha256Hex(bytes: Uint8Array): string {
  return new Bun.CryptoHasher('sha256').update(bytes).digest('hex')
}

function isSafeFilename(filename: string): boolean {
  return (
    Boolean(filename) &&
    filename === basename(filename) &&
    !filename.includes('/') &&
    !filename.includes('\\') &&
    filename !== '.' &&
    filename !== '..'
  )
}

/**
 * Reads RFC 8878 §3.1.1.1.4 Zstd Frame_Content_Size before allocating any decompressed buffer.
 * Returns null if the frame is malformed or omits Frame_Content_Size.
 */
function readZstdFrameContentSize(wire: Uint8Array): number | null {
  if (wire.byteLength < 5) return null
  if (
    wire[0] !== ZSTD_MAGIC[0] ||
    wire[1] !== ZSTD_MAGIC[1] ||
    wire[2] !== ZSTD_MAGIC[2] ||
    wire[3] !== ZSTD_MAGIC[3]
  ) {
    return null
  }

  const fhd = wire[4]!
  const fcsFlag = (fhd >> 6) & 0x03
  const singleSegment = ((fhd >> 5) & 0x01) === 1
  const dictIdFlag = fhd & 0x03

  const windowDescSize = singleSegment ? 0 : 1
  const dictIdSize = dictIdFlag === 0 ? 0 : 1 << (dictIdFlag - 1)
  const fcsSize = fcsFlag === 0 ? (singleSegment ? 1 : 0) : 1 << fcsFlag
  if (fcsSize === 0) return null

  const fcsOffset = 5 + windowDescSize + dictIdSize
  if (wire.byteLength < fcsOffset + fcsSize) return null

  const view = new DataView(wire.buffer, wire.byteOffset + fcsOffset, fcsSize)
  if (fcsSize === 1) return view.getUint8(0)
  if (fcsSize === 2) return view.getUint16(0, true) + 256
  if (fcsSize === 4) return view.getUint32(0, true)
  const big = view.getBigUint64(0, true)
  if (big > BigInt(Number.MAX_SAFE_INTEGER)) return Number.MAX_SAFE_INTEGER
  return Number(big)
}

type DecompressResult =
  { ok: true; raw: Uint8Array; sha256: string } | { ok: false; response: Response }

async function decompressOttoBody(c: Context): Promise<DecompressResult> {
  const headerSha = c.req.header('x-content-sha256')?.trim().toLowerCase() ?? ''
  if (!SHA256_HEX_RE.test(headerSha)) {
    return {
      ok: false,
      response: apiError(
        c,
        400,
        'missing_digest',
        'En-tête X-Content-SHA256 obligatoire (64 caractères hexadécimaux).'
      )
    }
  }

  const encoding = (c.req.header('content-encoding') ?? 'identity').trim().toLowerCase()
  if (encoding !== 'zstd' && encoding !== 'identity') {
    return {
      ok: false,
      response: apiError(
        c,
        400,
        'unsupported_encoding',
        `Encodage non pris en charge : ${encoding} (attendu : zstd ou identity).`
      )
    }
  }

  const wire = new Uint8Array(await c.req.arrayBuffer())
  let raw: Uint8Array

  if (encoding === 'zstd') {
    const declaredSize = readZstdFrameContentSize(wire)
    if (declaredSize === null) {
      return {
        ok: false,
        response: apiError(
          c,
          400,
          'invalid_compression',
          'Trame Zstd invalide ou taille Frame_Content_Size absente.'
        )
      }
    }
    if (declaredSize > MAX_OTTO_RAW_BYTES) {
      return {
        ok: false,
        response: apiError(c, 413, 'file_too_large', 'Le fichier décompressé dépasse 512 Mo.')
      }
    }
    try {
      raw = new Uint8Array(Bun.zstdDecompressSync(wire))
    } catch {
      return {
        ok: false,
        response: apiError(
          c,
          400,
          'invalid_compression',
          'Impossible de décompresser la charge Zstd.'
        )
      }
    }
  } else {
    raw = wire
  }

  if (raw.byteLength > MAX_OTTO_RAW_BYTES) {
    return {
      ok: false,
      response: apiError(c, 413, 'file_too_large', 'Le fichier décompressé dépasse 512 Mo.')
    }
  }

  const actualSha = sha256Hex(raw)
  if (actualSha !== headerSha) {
    return {
      ok: false,
      response: apiError(c, 400, 'digest_mismatch', 'Empreinte X-Content-SHA256 incohérente.')
    }
  }

  return { ok: true, raw, sha256: actualSha }
}

export function headOttoCoreHandler(c: Context) {
  c.header('Cache-Control', 'private, no-store')
  if (c.req.method !== 'HEAD') {
    c.header('Allow', 'HEAD, PUT')
    return c.json(
      { error: { code: 'method_not_allowed', message: 'Utiliser HEAD ou PUT sur /otto/core.' } },
      405
    )
  }
  const sha = readOttoCoreSha256()
  if (!sha) return c.body(null, 404)
  c.header('ETag', `"${sha}"`)
  return c.body(null, 200)
}

export async function putOttoCoreHandler(c: Context) {
  c.header('Cache-Control', 'private, no-store')
  const decompressed = await decompressOttoBody(c)
  if (!decompressed.ok) return decompressed.response

  if (readOttoCoreSha256() === decompressed.sha256) {
    return c.body(null, 204)
  }

  try {
    const result = await importCoreDataSqlite({
      bytes: decompressed.raw,
      sha256: decompressed.sha256
    })
    recordTelemetry('donnees.otto_entrant')
    return c.json({ data: { tables: result.tables, changed: result.changed } }, 200)
  } catch (error) {
    if (error instanceof CoreImportError) {
      return apiError(c, error.status, error.code, error.message)
    }
    console.error(error)
    return apiError(c, 500, 'import_failed', 'Impossible d’importer la base Core Data HLM.')
  }
}

export function getOttoFilesHandler(c: Context) {
  c.header('Cache-Control', 'private, no-store')
  const files: Record<string, string> = {}
  for (const source of listKnowledgeSources()) {
    if (source.fileType === 'intake') continue
    if (coreDataContractForFilename(source.originalName) !== null) continue
    const hash = source.fileHash ?? source.contentHash
    if (hash) files[source.originalName] = hash
  }
  return c.json({ data: files })
}

export async function putOttoFileHandler(c: Context) {
  c.header('Cache-Control', 'private, no-store')
  const rawFilename = c.req.param('filename')
  if (!rawFilename) {
    return apiError(c, 400, 'invalid_filename', 'Nom de fichier requis.')
  }
  const filename = rawFilename.normalize('NFC')
  if (!isSafeFilename(filename)) {
    return apiError(c, 400, 'invalid_filename', `Nom de fichier invalide : ${filename}`)
  }
  if (resemblesCoreDataFilename(filename)) {
    return apiError(
      c,
      400,
      'core_sqlite_required',
      'Les tables Core Data HLM doivent être poussées en .sqlite sur PUT /otto/core.'
    )
  }
  if (!inferKnowledgeFileType(filename)) {
    return apiError(c, 400, 'unsupported_file', `Format non pris en charge : ${filename}`)
  }

  const decompressed = await decompressOttoBody(c)
  if (!decompressed.ok) return decompressed.response

  const existing = findKnowledgeSourcesByFilename(filename)
  if (
    existing.length > 0 &&
    existing.every((source) => (source.fileHash ?? source.contentHash) === decompressed.sha256)
  ) {
    return c.body(null, 204)
  }

  try {
    const writes = await prepareAnnexEntries([{ name: filename, bytes: decompressed.raw }])
    const { sources } = applyAnnexWrites(writes)
    recordTelemetry('donnees.otto_entrant')
    return c.json(
      {
        data: {
          filename,
          changed: sources.some((item) => item.changed)
        }
      },
      200
    )
  } catch (error) {
    if (error instanceof KnowledgeImportError) {
      return apiError(c, error.status, error.code, error.message)
    }
    if (error instanceof KnowledgeCsvError) {
      return apiError(c, 400, error.code, error.message)
    }
    console.error(error)
    return apiError(c, 500, 'upload_failed', `Impossible d’importer ${filename}.`)
  }
}
