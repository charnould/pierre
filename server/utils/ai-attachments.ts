import { existsSync, mkdirSync, readdirSync, rmSync, unlinkSync } from 'node:fs'
import { dirname, extname, isAbsolute, relative, resolve, sep } from 'node:path'

import {
  ATTACHMENT_IMAGE_EXTENSIONS,
  ATTACHMENT_TEXT_EXTENSIONS,
  isSupportedAttachment,
  MAX_ATTACHMENT_FILE_BYTES,
  MAX_ATTACHMENT_FILES,
  MAX_ATTACHMENT_TOTAL_BYTES,
  unsupportedAttachmentDescription
} from '../../shared/attachment-extensions'

export {
  MAX_ATTACHMENT_FILES,
  MAX_ATTACHMENT_FILE_BYTES,
  MAX_ATTACHMENT_TOTAL_BYTES
} from '../../shared/attachment-extensions'

/** Pi RPC `ImageContent` — see pi-coding-agent docs/rpc.md */
export type PiImageContent = {
  type: 'image'
  data: string
  mimeType: string
}

export type ProcessedPiAttachments = {
  images: PiImageContent[]
  content: string
  /** Conversation id owning the workspace where files are staged. */
  uploadId: string | null
  /** Authoritative conversation quota after this request. */
  usage?: { files: number; bytes: number }
  /** Transfers ownership of newly staged files to the conversation VM. */
  claim(): void
  /** Removes only files written by this request until ownership is claimed. */
  rollback(): Promise<void>
}

const DEFAULT_ATTACHMENT_PROMPT =
  'Analyse les pièces jointes fournies et réponds en français en t’appuyant sur leur contenu.'

const STAGED_FILES_INSTRUCTION =
  'Les fichiers suivants sont dans ton espace de travail (/work) et restent disponibles pour toute la conversation. Utilise `read` pour les images, `document-extract <chemin>` pour les PDF et documents Office, et `rg`, `jq`, `sqlite3` ou Python pour les fichiers texte, CSV et JSON.'

const MAX_INLINE_IMAGE_BYTES = 4.5 * 1024 * 1024
const MAX_INLINE_TEXT_BYTES = 64 * 1024

export const MAX_MULTIPART_REQUEST_BYTES = 22 * 1024 * 1024

const stagingLocks = new Map<string, Promise<void>>()

const CANONICAL_CONVERSATION_ID =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/

export class AttachmentRequestError extends Error {
  readonly code:
    | 'invalid_conversation_id'
    | 'invalid_multipart'
    | 'too_many_files'
    | 'file_too_large'
    | 'attachments_too_large'
    | 'unsupported_attachment'
    | 'attachments_disabled'
  readonly status: 400 | 403 | 413

  constructor(
    code:
      | 'invalid_conversation_id'
      | 'invalid_multipart'
      | 'too_many_files'
      | 'file_too_large'
      | 'attachments_too_large'
      | 'unsupported_attachment'
      | 'attachments_disabled',
    message: string,
    status: 400 | 403 | 413 = 400
  ) {
    super(message)
    this.code = code
    this.status = status
    this.name = 'AttachmentRequestError'
  }
}

export function assertCanonicalConversationId(value: string): string {
  if (!CANONICAL_CONVERSATION_ID.test(value)) {
    throw new AttachmentRequestError(
      'invalid_conversation_id',
      'conv_id must be a canonical UUID',
      400
    )
  }
  return value
}

export function assertMultipartRequestSize(contentLength: string | undefined): void {
  if (contentLength === undefined) return
  const bytes = Number(contentLength)
  if (!Number.isSafeInteger(bytes) || bytes < 0) {
    throw new AttachmentRequestError('invalid_multipart', 'Invalid Content-Length', 400)
  }
  if (bytes > MAX_MULTIPART_REQUEST_BYTES) {
    throw new AttachmentRequestError('attachments_too_large', 'Multipart request is too large', 413)
  }
}

export function assertAttachmentLimits(
  files: File[],
  existing: { files: number; bytes: number } = { files: 0, bytes: 0 }
): void {
  if (existing.files + files.length > MAX_ATTACHMENT_FILES) {
    throw new AttachmentRequestError(
      'too_many_files',
      `At most ${MAX_ATTACHMENT_FILES} files are allowed`,
      413
    )
  }

  let totalBytes = existing.bytes
  for (const file of files) {
    if (file.size > MAX_ATTACHMENT_FILE_BYTES) {
      throw new AttachmentRequestError(
        'file_too_large',
        `Each file must be at most ${MAX_ATTACHMENT_FILE_BYTES} bytes`,
        413
      )
    }
    totalBytes += file.size
    if (totalBytes > MAX_ATTACHMENT_TOTAL_BYTES) {
      throw new AttachmentRequestError(
        'attachments_too_large',
        `Attachments must total at most ${MAX_ATTACHMENT_TOTAL_BYTES} bytes`,
        413
      )
    }
  }
}

async function withStagingLock<T>(key: string, operation: () => T | Promise<T>): Promise<T> {
  const previous = stagingLocks.get(key) ?? Promise.resolve()
  let release!: () => void
  const current = new Promise<void>((resolveLock) => {
    release = resolveLock
  })
  stagingLocks.set(key, current)
  await previous
  try {
    return await operation()
  } finally {
    release()
    if (stagingLocks.get(key) === current) stagingLocks.delete(key)
  }
}

export function activeAttachmentStagingLocks(): number {
  return stagingLocks.size
}

export function bindAttachmentReservation(
  attachments: ProcessedPiAttachments,
  releaseReservation: () => void
): ProcessedPiAttachments {
  let released = false
  function release() {
    if (released) return
    released = true
    releaseReservation()
  }
  return {
    ...attachments,
    claim() {
      attachments.claim()
      release()
    },
    async rollback() {
      try {
        await attachments.rollback()
      } finally {
        release()
      }
    }
  }
}

function sanitizeFilename(name: string): string {
  const base = name.split(/[/\\]/).pop() ?? 'file'
  const cleaned = base.replace(/[^\w.\-() ]+/g, '_').trim()
  return cleaned.replace(/^\.+/, '_').slice(0, 200) || 'file'
}

type SniffedImageMime = 'image/png' | 'image/jpeg' | 'image/gif' | 'image/webp'

const IMAGE_MAGICK_CODER: Record<SniffedImageMime, string> = {
  'image/png': 'png',
  'image/jpeg': 'jpeg',
  'image/gif': 'gif',
  'image/webp': 'webp'
}

/** Sniffs raster image MIME type from binary magic bytes instead of trusting file extensions. */
function sniffImageMime(bytes: Uint8Array): SniffedImageMime | null {
  if (bytes.byteLength >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) {
    return 'image/jpeg'
  }
  if (
    bytes.byteLength >= 8 &&
    bytes[0] === 0x89 &&
    bytes[1] === 0x50 &&
    bytes[2] === 0x4e &&
    bytes[3] === 0x47 &&
    bytes[4] === 0x0d &&
    bytes[5] === 0x0a &&
    bytes[6] === 0x1a &&
    bytes[7] === 0x0a
  ) {
    return 'image/png'
  }
  if (
    bytes.byteLength >= 6 &&
    bytes[0] === 0x47 &&
    bytes[1] === 0x49 &&
    bytes[2] === 0x46 &&
    bytes[3] === 0x38 &&
    (bytes[4] === 0x37 || bytes[4] === 0x39) &&
    bytes[5] === 0x61
  ) {
    return 'image/gif'
  }
  if (
    bytes.byteLength >= 12 &&
    bytes[0] === 0x52 &&
    bytes[1] === 0x49 &&
    bytes[2] === 0x46 &&
    bytes[3] === 0x46 &&
    bytes[8] === 0x57 &&
    bytes[9] === 0x45 &&
    bytes[10] === 0x42 &&
    bytes[11] === 0x50
  ) {
    return 'image/webp'
  }
  return null
}

function fileExtension(name: string): string {
  return name.split('.').pop()?.toLowerCase() ?? 'bin'
}

function assertSupportedAttachments(rawFiles: File[]): void {
  const rejected = rawFiles.filter((file) => !isSupportedAttachment(file))
  if (rejected.length === 0) return
  throw new AttachmentRequestError(
    'unsupported_attachment',
    rejected.map((file) => unsupportedAttachmentDescription(file.name)).join(' ')
  )
}

function containedPath(root: string, ...segments: string[]): string {
  const canonicalRoot = resolve(root)
  const candidate = resolve(canonicalRoot, ...segments)
  const rel = relative(canonicalRoot, candidate)
  if (rel === '' || (rel !== '..' && !rel.startsWith(`..${sep}`) && !isAbsolute(rel))) {
    return candidate
  }
  throw new AttachmentRequestError('invalid_conversation_id', 'Upload path escapes its root')
}

function conversationStagingDir(uploadRoot: string, convId: string): string {
  return containedPath(uploadRoot, assertCanonicalConversationId(convId), '_uploads')
}

function uniqueStagedName(stagingDir: string, requestedName: string): string {
  if (!existsSync(containedPath(stagingDir, requestedName))) return requestedName
  const extension = extname(requestedName)
  const stem = requestedName.slice(0, requestedName.length - extension.length)
  let suffix = 2
  while (existsSync(containedPath(stagingDir, `${stem}-${suffix}${extension}`))) suffix++
  return `${stem}-${suffix}${extension}`
}

function isStagedVersion(name: string, requestedName: string): boolean {
  if (name === requestedName) return true
  const extension = extname(requestedName)
  const stem = requestedName.slice(0, requestedName.length - extension.length)
  if (!name.startsWith(`${stem}-`) || !name.endsWith(extension)) return false
  const suffix = name.slice(stem.length + 1, name.length - extension.length)
  return /^\d+$/.test(suffix)
}

function attachmentDigest(buffer: ArrayBuffer): string {
  const hasher = new Bun.CryptoHasher('sha256')
  hasher.update(new Uint8Array(buffer))
  return hasher.digest('hex')
}

async function matchingStagedName(
  stagingDir: string,
  requestedName: string,
  size: number,
  digest: string,
  digestCache: Map<string, string>
): Promise<string | null> {
  const names = existsSync(stagingDir)
    ? readdirSync(stagingDir, { withFileTypes: true })
        .filter((entry) => entry.isFile())
        .map((entry) => entry.name)
    : []
  for (const name of names) {
    if (!isStagedVersion(name, requestedName)) continue
    const path = containedPath(stagingDir, name)
    const existing = Bun.file(path)
    if ((await existing.stat()).size !== size) continue
    let existingDigest = digestCache.get(name)
    if (!existingDigest) {
      existingDigest = attachmentDigest(await existing.arrayBuffer())
      digestCache.set(name, existingDigest)
    }
    if (existingDigest === digest) return name
  }
  return null
}

function listConversationUploads(uploadRoot: string, convId: string): string[] {
  const dir = conversationStagingDir(uploadRoot, convId)
  if (!existsSync(dir)) return []
  return readdirSync(dir, { withFileTypes: true })
    .filter((entry) => entry.isFile())
    .map((entry) => entry.name)
}

async function existingAttachmentUsage(
  uploadRoot: string,
  convId: string
): Promise<{ files: number; bytes: number }> {
  const stagingDir = conversationStagingDir(uploadRoot, convId)
  const names = listConversationUploads(uploadRoot, convId)
  let bytes = 0
  for (const name of names) {
    bytes += (await Bun.file(containedPath(stagingDir, name)).stat()).size
  }
  return { files: names.length, bytes }
}

const MAX_CONCURRENT_IMAGE_RESIZES = 2
let activeImageResizes = 0
const imageResizeWaiters: Array<() => void> = []

async function withImageResizeSlot<T>(task: () => Promise<T>): Promise<T> {
  if (activeImageResizes >= MAX_CONCURRENT_IMAGE_RESIZES) {
    await new Promise<void>((done) => imageResizeWaiters.push(done))
  } else {
    activeImageResizes += 1
  }
  try {
    return await task()
  } finally {
    const next = imageResizeWaiters.shift()
    if (next) next()
    else activeImageResizes = Math.max(0, activeImageResizes - 1)
  }
}

async function resizeRasterWithImageMagick(
  inputPath: string,
  outputPath: string,
  mimeType: SniffedImageMime
): Promise<void> {
  await withImageResizeSlot(async () => {
    const bin = Bun.which('magick') ?? 'convert'
    const typedInput = `${IMAGE_MAGICK_CODER[mimeType]}:${inputPath}`
    const proc = Bun.spawn(
      [
        bin,
        '-limit',
        'memory',
        '128MiB',
        '-limit',
        'map',
        '256MiB',
        '-limit',
        'width',
        '8192',
        '-limit',
        'height',
        '8192',
        '-limit',
        'time',
        '10',
        typedInput,
        '-resize',
        '2000x2000>',
        '-quality',
        '85',
        outputPath
      ],
      {
        stderr: 'pipe',
        env: { PATH: Bun.env['PATH'] ?? '/usr/local/bin:/usr/bin:/bin' },
        timeout: 15_000
      }
    )

    const exitCode = await proc.exited
    if (exitCode !== 0) {
      const errText = await new Response(proc.stderr).text()
      throw new Error(`ImageMagick resize failed (exit ${exitCode}): ${errText}`)
    }
  })
}

async function readImageForPi(
  inputPath: string,
  detectedMime: SniffedImageMime
): Promise<PiImageContent> {
  let pathToRead = inputPath
  let mimeType: string = detectedMime
  let resizedPath: string | null = null

  const size = (await Bun.file(inputPath).stat()).size
  if (size > MAX_INLINE_IMAGE_BYTES) {
    resizedPath = `${inputPath}.resized.jpg`
    await resizeRasterWithImageMagick(inputPath, resizedPath, detectedMime)
    pathToRead = resizedPath
    mimeType = 'image/jpeg'
  }

  try {
    const bytes = new Uint8Array(await Bun.file(pathToRead).arrayBuffer())
    return {
      type: 'image',
      data: bytes.toBase64(),
      mimeType
    }
  } finally {
    if (resizedPath) {
      try {
        unlinkSync(resizedPath)
      } catch {
        // Best-effort temp file cleanup.
      }
    }
  }
}

function buildAttachmentPrompt(
  userMessage: string,
  fileBlocks: string[],
  hasStagedFiles: boolean
): string {
  const trimmed = userMessage.trim()
  const intro = trimmed || (fileBlocks.length > 0 ? DEFAULT_ATTACHMENT_PROMPT : '')

  const parts: string[] = []
  if (intro) parts.push(intro)
  if (hasStagedFiles) parts.push(STAGED_FILES_INSTRUCTION)
  if (fileBlocks.length > 0) parts.push(fileBlocks.join('\n'))

  return parts.join('\n\n')
}

function buildExistingUploadsPrompt(
  uploadRoot: string,
  convId: string,
  userMessage: string
): ProcessedPiAttachments | null {
  const convKey = assertCanonicalConversationId(convId)
  const staged = listConversationUploads(uploadRoot, convKey)
  if (staged.length === 0) return null

  const fileBlocks = staged.map((name) => `<file name="_uploads/${name}"></file>`)

  return {
    images: [],
    content: buildAttachmentPrompt(userMessage, fileBlocks, true),
    uploadId: convKey,
    claim() {},
    async rollback() {}
  }
}

function emptyProcessedAttachments(content: string): ProcessedPiAttachments {
  return {
    images: [],
    content,
    uploadId: null,
    claim() {},
    async rollback() {}
  }
}

/**
 * Prepares uploaded files for Pi RPC:
 * - raster images (png/jpeg/gif/webp) → `images` (base64, Pi vision format)
 * - text files → inlined in the prompt (`<file>…</file>`)
 * - PDF / Office → staged under the conversation workspace `_uploads/` for Pi tools
 *
 * Files persist for the lifetime of the conversation VM and are removed when the VM is released.
 */
export async function processUploadedAttachments(
  rawFiles: File[],
  uploadRoot: string,
  userMessage: string,
  convId?: string
): Promise<ProcessedPiAttachments> {
  const convKey = convId ? assertCanonicalConversationId(convId) : null

  if (rawFiles.length === 0) {
    if (convKey) {
      const stagingDir = conversationStagingDir(uploadRoot, convKey)
      return withStagingLock(stagingDir, () => {
        const existing = buildExistingUploadsPrompt(uploadRoot, convKey, userMessage)
        return existing ?? emptyProcessedAttachments(userMessage)
      })
    }
    return emptyProcessedAttachments(userMessage)
  }

  assertAttachmentLimits(rawFiles)
  assertSupportedAttachments(rawFiles)

  const stagingKey = convKey ?? Bun.randomUUIDv7()
  const stagingDir = conversationStagingDir(uploadRoot, stagingKey)
  return withStagingLock(stagingDir, async () => {
    const stagingDirExisted = existsSync(stagingDir)
    const digestCache = new Map<string, string>()
    const preparedFiles = []
    for (const file of rawFiles) {
      const requestedName = sanitizeFilename(file.name)
      const buffer = await file.arrayBuffer()
      const digest = attachmentDigest(buffer)
      preparedFiles.push({
        file,
        buffer,
        requestedName,
        existingName: await matchingStagedName(
          stagingDir,
          requestedName,
          file.size,
          digest,
          digestCache
        )
      })
    }
    const existingUsage = await existingAttachmentUsage(uploadRoot, stagingKey)
    const newFiles = preparedFiles
      .filter(({ existingName }) => !existingName)
      .map(({ file }) => file)
    assertAttachmentLimits(newFiles, existingUsage)
    const usage = {
      files: existingUsage.files + newFiles.length,
      bytes: existingUsage.bytes + newFiles.reduce((total, file) => total + file.size, 0)
    }
    mkdirSync(stagingDir, { recursive: true })

    const images: PiImageContent[] = []
    const fileBlocks: string[] = []
    const writtenPaths: string[] = []
    let hasStagedFiles = false

    function removeWrittenFiles() {
      for (const path of writtenPaths) {
        try {
          unlinkSync(path)
        } catch {
          // Best-effort rollback of staged file.
        }
        try {
          unlinkSync(`${path}.resized.jpg`)
        } catch {
          // Resized derivative may not exist.
        }
      }
      if (!stagingDirExisted && existsSync(stagingDir) && readdirSync(stagingDir).length === 0) {
        try {
          rmSync(stagingDir, { recursive: true, force: true })
        } catch {
          // Best-effort empty directory cleanup.
        }
        const workspace = dirname(stagingDir)
        if (existsSync(workspace) && readdirSync(workspace).length === 0) {
          try {
            rmSync(workspace, { recursive: true, force: true })
          } catch {
            // Best-effort empty workspace cleanup.
          }
        }
      }
    }

    try {
      for (const { file, buffer, requestedName, existingName } of preparedFiles) {
        const safeName = existingName ?? uniqueStagedName(stagingDir, requestedName)
        const stagedPath = containedPath(stagingDir, safeName)
        const vmRelativePath = `_uploads/${safeName}`
        const ext = fileExtension(safeName)
        const isText = ATTACHMENT_TEXT_EXTENSIONS.has(ext) || file.type.startsWith('text/')
        const isPiImage =
          !isText &&
          (ATTACHMENT_IMAGE_EXTENSIONS.has(ext) ||
            (file.type.startsWith('image/') &&
              ['image/png', 'image/jpeg', 'image/gif', 'image/webp'].includes(file.type)))
        const detectedImageMime = isPiImage ? sniffImageMime(new Uint8Array(buffer)) : null
        if (isPiImage && !detectedImageMime) {
          throw new AttachmentRequestError(
            'unsupported_attachment',
            unsupportedAttachmentDescription(file.name)
          )
        }

        if (!existingName) {
          writtenPaths.push(stagedPath)
          await Bun.write(stagedPath, buffer)
        }

        if (isText) {
          if (file.size <= MAX_INLINE_TEXT_BYTES) {
            const text = await Bun.file(stagedPath).text()
            fileBlocks.push(`<file name="${vmRelativePath}">\n${text}\n</file>`)
          } else {
            hasStagedFiles = true
            fileBlocks.push(`<file name="${vmRelativePath}"></file>`)
          }
          continue
        }

        if (detectedImageMime) {
          images.push(await readImageForPi(stagedPath, detectedImageMime))
          fileBlocks.push(`<file name="${vmRelativePath}"></file>`)
          continue
        }

        hasStagedFiles = true
        fileBlocks.push(`<file name="${vmRelativePath}"></file>`)
      }
    } catch (error) {
      removeWrittenFiles()
      throw error
    }

    let claimed = false
    let rolledBack = false
    return {
      images,
      content: buildAttachmentPrompt(userMessage, fileBlocks, hasStagedFiles),
      uploadId: stagingKey,
      usage,
      claim() {
        claimed = true
      },
      async rollback() {
        if (claimed || rolledBack) return
        rolledBack = true
        await withStagingLock(stagingDir, () => removeWrittenFiles())
      }
    }
  })
}

/** Removes all staged uploads for a conversation. Called when the conversation VM is destroyed. */
export async function cleanupConversationWorkspace(
  workspacesRoot: string,
  convId: string
): Promise<void> {
  const workspace = containedPath(workspacesRoot, assertCanonicalConversationId(convId))
  const stagingDir = conversationStagingDir(workspacesRoot, convId)
  await withStagingLock(stagingDir, () => {
    if (!existsSync(workspace)) return
    try {
      rmSync(workspace, { recursive: true, force: true })
    } catch {
      // Best-effort workspace cleanup.
    }
  })
}
