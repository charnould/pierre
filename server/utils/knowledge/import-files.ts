import { Database } from 'bun:sqlite'

import {
  CORE_META_FILENAME,
  coreDataContractForFilename,
  resemblesCoreDataFilename
} from '../../../shared/core-data'
import {
  isKnowledgeSourceAssigned,
  isKnowledgeSourceConfigured,
  normalizeKnowledgeName
} from '../../../shared/knowledge'
import { openDatastore } from '../datastore-db'
import {
  isReservedCoreDataTitle,
  type KnowledgeSource,
  type KnowledgeSourceDocumentInput
} from './catalog-schema'
import { type CoreCsvInput, CoreImportError, importCoreDataSnapshot } from './core-import'
import { type ParsedTable } from './ingest-files'
import {
  assertKnowledgeCatalogValidInDb,
  findKnowledgeSourcesByFilename,
  insertKnowledgeSourceInDb,
  updateKnowledgeSourceFileInDb
} from './knowledge-sources'
import {
  detectHeaderRowFromGrid,
  extractZipEntries,
  KnowledgeUploadError,
  parseKnowledgeUpload,
  parseStoredSheetGrid,
  type UnmergedWorkbookSheet,
  unmergeWorkbook
} from './parse-upload'
import { listKnowledgeProfiles } from './profiles'
import { dropSourceTable, sourceTableName } from './source-tables'
import { importRows } from './sqlite-table-import'

export class KnowledgeImportError extends Error {
  readonly status: 400 | 409
  readonly code: string

  constructor(status: 400 | 409, code: string, message: string) {
    super(message)
    this.status = status
    this.code = code
    this.name = 'KnowledgeImportError'
  }
}

export type ImportedKnowledgeSource = {
  source: KnowledgeSource
  changed: boolean
}

type FileType = Exclude<KnowledgeSource['fileType'], 'intake'>
type IncomingFile = { name: string; bytes: Uint8Array }

type PreparedSourceWrite =
  | {
      existing: KnowledgeSource
      changed: false
      fileHashUpdate?: { fileHash: string; sizeBytes: number }
    }
  | {
      existing: KnowledgeSource | null
      changed: true
      document: KnowledgeSourceDocumentInput
      content: string | null
      table: ParsedTable | null
      dropTable?: boolean
    }

export function inferKnowledgeFileType(name: string): FileType | null {
  const lower = name.toLowerCase()
  if (lower.endsWith('.csv')) return 'csv'
  if (lower.endsWith('.md')) return 'md'
  if (lower.endsWith('.docx')) return 'docx'
  if (['.xlsx', '.xls', '.xlsm', '.xlsb'].some((extension) => lower.endsWith(extension))) {
    return 'xlsx'
  }
  return null
}

function isZipFilename(name: string): boolean {
  return name.toLowerCase().endsWith('.zip')
}

function hashBytes(bytes: Uint8Array): string {
  return new Bun.CryptoHasher('sha256').update(bytes).digest('hex')
}

function stemWithoutExtension(filename: string): string {
  return filename.replace(/\.[^.]+$/, '')
}

function writeTable(db: Database, sourceId: string, table: ParsedTable): void {
  dropSourceTable(db, sourceId)
  void importRows(db, sourceTableName(sourceId), table.rows, {
    columns: table.columns,
    transaction: false
  })
}

async function prepareSingleAnnexUpload(
  fileType: 'csv' | 'md' | 'docx',
  bytes: Uint8Array,
  originalName: string,
  existing: KnowledgeSource | null
): Promise<PreparedSourceWrite> {
  const contentHash = hashBytes(bytes)
  if (existing && existing.contentHash === contentHash) {
    return { existing, changed: false }
  }
  try {
    const parsed = await parseKnowledgeUpload(fileType, bytes)
    return {
      existing,
      changed: true,
      document: {
        originalName,
        fileType,
        sizeBytes: bytes.byteLength,
        contentHash,
        fileHash: contentHash,
        title: existing?.title ?? stemWithoutExtension(originalName),
        sheetName: null,
        headerRow: null,
        headerHash: null,
        profileIds: existing?.profileIds ?? []
      },
      content: parsed.kind === 'document' ? parsed.markdown : null,
      table: parsed.kind === 'table' ? parsed.table : null
    }
  } catch (error) {
    if (error instanceof KnowledgeUploadError) {
      throw new KnowledgeImportError(400, error.code, error.message)
    }
    throw error
  }
}

function defaultSheetTitle(originalName: string, sheetName: string): string {
  const normalized = normalizeKnowledgeName(sheetName)
  if (!normalized || isReservedCoreDataTitle(normalized)) {
    return `${stemWithoutExtension(originalName)} — ${sheetName}`
  }
  return sheetName
}

function prepareWorkbookSheetWrite(
  meta: { originalName: string; sizeBytes: number; fileHash: string },
  sheet: UnmergedWorkbookSheet,
  existing: KnowledgeSource | null
): PreparedSourceWrite {
  const nextTitle = existing?.title ?? defaultSheetTitle(meta.originalName, sheet.name)

  if (existing && existing.headerRow !== null && existing.headerHash !== null) {
    if (
      existing.contentHash === sheet.contentHash &&
      existing.fileHash === meta.fileHash &&
      existing.originalName === meta.originalName &&
      existing.sheetName === sheet.name
    ) {
      return { existing, changed: false }
    }

    let parsed: ReturnType<typeof parseStoredSheetGrid> | null = null
    try {
      const candidate = parseStoredSheetGrid(sheet.grid, existing.headerRow, meta.originalName)
      if (candidate.headerHash === existing.headerHash) parsed = candidate
    } catch {
      parsed = null
    }

    if (parsed) {
      const contentChanged = existing.contentHash !== sheet.contentHash
      if (!contentChanged) {
        return {
          existing,
          changed: false,
          fileHashUpdate: {
            fileHash: meta.fileHash,
            sizeBytes: meta.sizeBytes
          }
        }
      }
      return {
        existing,
        changed: true,
        document: {
          originalName: meta.originalName,
          fileType: 'xlsx',
          sizeBytes: meta.sizeBytes,
          contentHash: sheet.contentHash,
          fileHash: meta.fileHash,
          title: nextTitle,
          sheetName: sheet.name,
          headerRow: parsed.headerRow,
          headerHash: parsed.headerHash,
          profileIds: existing.profileIds
        },
        content: sheet.serializedGrid,
        table: { columns: parsed.columns, rows: parsed.rows }
      }
    }

    return {
      existing,
      changed: true,
      document: {
        originalName: meta.originalName,
        fileType: 'xlsx',
        sizeBytes: meta.sizeBytes,
        contentHash: sheet.contentHash,
        fileHash: meta.fileHash,
        title: nextTitle,
        sheetName: sheet.name,
        headerRow: null,
        headerHash: null,
        profileIds: existing.profileIds
      },
      content: sheet.serializedGrid,
      table: null,
      dropTable: true
    }
  }

  if (
    existing &&
    existing.contentHash === sheet.contentHash &&
    existing.fileHash === meta.fileHash &&
    existing.headerRow === null
  ) {
    return { existing, changed: false }
  }

  const autoHeaderRow = detectHeaderRowFromGrid(sheet.grid)
  if (autoHeaderRow !== null) {
    const parsed = parseStoredSheetGrid(sheet.grid, autoHeaderRow, meta.originalName)
    return {
      existing,
      changed: true,
      document: {
        originalName: meta.originalName,
        fileType: 'xlsx',
        sizeBytes: meta.sizeBytes,
        contentHash: sheet.contentHash,
        fileHash: meta.fileHash,
        title: nextTitle,
        sheetName: sheet.name,
        headerRow: parsed.headerRow,
        headerHash: parsed.headerHash,
        profileIds: existing?.profileIds ?? []
      },
      content: sheet.serializedGrid,
      table: { columns: parsed.columns, rows: parsed.rows }
    }
  }

  return {
    existing,
    changed: true,
    document: {
      originalName: meta.originalName,
      fileType: 'xlsx',
      sizeBytes: meta.sizeBytes,
      contentHash: sheet.contentHash,
      fileHash: meta.fileHash,
      title: nextTitle,
      sheetName: sheet.name,
      headerRow: null,
      headerHash: null,
      profileIds: existing?.profileIds ?? []
    },
    content: sheet.serializedGrid,
    table: null,
    dropTable: existing !== null
  }
}

function prepareWorkbookUpload(
  bytes: Uint8Array,
  originalName: string,
  existingSources: readonly KnowledgeSource[]
): PreparedSourceWrite[] {
  const meta = {
    originalName,
    sizeBytes: bytes.byteLength,
    fileHash: hashBytes(bytes)
  }
  const existingBySheet = new Map(
    existingSources
      .filter((source) => source.sheetName !== null)
      .map((source) => [source.sheetName!.toLocaleLowerCase('fr'), source])
  )

  try {
    const sheets = unmergeWorkbook(bytes, originalName)
    return sheets.map((sheet) =>
      prepareWorkbookSheetWrite(
        meta,
        sheet,
        existingBySheet.get(sheet.name.toLocaleLowerCase('fr')) ?? null
      )
    )
  } catch (error) {
    if (error instanceof KnowledgeUploadError) {
      throw new KnowledgeImportError(400, error.code, error.message)
    }
    throw error
  }
}

async function prepareAnnexEntries(
  entries: readonly IncomingFile[]
): Promise<PreparedSourceWrite[]> {
  const writes: PreparedSourceWrite[] = []
  const seen = new Set<string>()

  for (const entry of entries) {
    const originalName = entry.name.normalize('NFC')
    if (resemblesCoreDataFilename(originalName)) {
      throw new KnowledgeImportError(
        400,
        'core_zip_required',
        'Déposez une archive .zip produite par otto (otto build ou otto demo) pour importer Core Data HLM.'
      )
    }

    const fileType = inferKnowledgeFileType(originalName)
    if (!fileType) {
      throw new KnowledgeImportError(
        400,
        'unsupported_file',
        `Format non pris en charge : ${originalName}`
      )
    }

    const key = originalName.toLocaleLowerCase('fr')
    if (seen.has(key)) {
      throw new KnowledgeImportError(
        409,
        'filename_conflict',
        `${originalName} est envoyé plusieurs fois.`
      )
    }
    seen.add(key)

    const existingSources = findKnowledgeSourcesByFilename(originalName)
    if (fileType === 'xlsx') {
      writes.push(...prepareWorkbookUpload(entry.bytes, originalName, existingSources))
    } else {
      writes.push(
        await prepareSingleAnnexUpload(
          fileType,
          entry.bytes,
          originalName,
          existingSources[0] ?? null
        )
      )
    }
  }

  return writes
}

function conflictMessage(error: unknown): string | null {
  if (!(error instanceof Error)) return null
  if (
    error.message.includes('Reserved Core Data title') ||
    error.message.includes('Knowledge title already used') ||
    error.message.includes('Knowledge source already exists') ||
    error.message.includes('Unknown knowledge profile') ||
    error.message.includes('Invalid Core Data source') ||
    error.message.includes('Invalid knowledge title')
  ) {
    return error.message
  }
  if (error.message.includes('UNIQUE')) return 'upload_conflict'
  return null
}

function applyAnnexWrites(options: {
  writes: PreparedSourceWrite[]
  validProfileIds: ReadonlySet<string>
  autoBuild: boolean
}): {
  sources: ImportedKnowledgeSource[]
  shouldBuild: boolean
  removedCount: number
} {
  const { writes, validProfileIds, autoBuild } = options
  const hasMetadataRefresh = writes.some((write) => !write.changed && Boolean(write.fileHashUpdate))
  if (!hasMetadataRefresh && writes.every((write) => !write.changed)) {
    return {
      sources: writes.map((write) => ({
        source: write.existing,
        changed: false
      })),
      shouldBuild: false,
      removedCount: 0
    }
  }

  const db = openDatastore()
  try {
    return db
      .transaction(() => {
        const results: ImportedKnowledgeSource[] = []
        let shouldBuild = false

        for (const write of writes) {
          if (!write.changed) {
            if (write.fileHashUpdate) {
              const refreshed = updateKnowledgeSourceFileInDb(db, write.existing.id, {
                fileHash: write.fileHashUpdate.fileHash,
                sizeBytes: write.fileHashUpdate.sizeBytes
              })
              results.push({
                source: refreshed ?? write.existing,
                changed: false
              })
            } else {
              results.push({ source: write.existing, changed: false })
            }
            continue
          }
          if (write.existing) {
            const wasPublishable =
              isKnowledgeSourceConfigured(write.existing) &&
              isKnowledgeSourceAssigned(write.existing)
            const source = updateKnowledgeSourceFileInDb(
              db,
              write.existing.id,
              write.document,
              write.content
            )
            if (!source) throw new Error('Knowledge source disappeared during upload')
            if (write.table) writeTable(db, source.id, write.table)
            else if (write.dropTable) dropSourceTable(db, source.id)
            const isPublishable =
              isKnowledgeSourceConfigured(source) && isKnowledgeSourceAssigned(source)
            if (autoBuild && (wasPublishable || isPublishable)) {
              shouldBuild = true
            }
            results.push({ source, changed: true })
            continue
          }

          const source = insertKnowledgeSourceInDb(db, write.document, write.content)
          if (write.table) writeTable(db, source.id, write.table)
          if (
            autoBuild &&
            isKnowledgeSourceConfigured(source) &&
            isKnowledgeSourceAssigned(source)
          ) {
            shouldBuild = true
          }
          results.push({ source, changed: true })
        }

        assertKnowledgeCatalogValidInDb(db, validProfileIds)
        return { sources: results, shouldBuild, removedCount: 0 }
      })
      .immediate()
  } catch (error) {
    if (error instanceof KnowledgeImportError) throw error
    const message = conflictMessage(error)
    if (message === 'upload_conflict') {
      throw new KnowledgeImportError(
        409,
        'upload_conflict',
        'Un fichier est déjà en cours d’import.'
      )
    }
    if (message) throw new KnowledgeImportError(409, 'source_conflict', message)
    throw error
  } finally {
    db.close()
  }
}

function wrapCoreImportError(error: unknown): never {
  if (error instanceof CoreImportError) {
    throw new KnowledgeImportError(error.status, error.code, error.message)
  }
  const message = conflictMessage(error)
  if (message === 'upload_conflict') {
    throw new KnowledgeImportError(409, 'upload_conflict', 'Un fichier est déjà en cours d’import.')
  }
  if (message) throw new KnowledgeImportError(409, 'source_conflict', message)
  throw error
}

/** UI Admin upload (`POST /knowledge/sources`): annexes directes ou archive `.zip` Core Data OTTO. */
export async function importKnowledgeFiles(
  files: File[]
): Promise<{ sources: ImportedKnowledgeSource[] }> {
  if (files.length === 0) {
    throw new KnowledgeImportError(400, 'missing_file', 'Aucun fichier fourni.')
  }

  const zipFiles = files.filter((file) => isZipFilename(file.name))
  const regularFiles = files.filter((file) => !isZipFilename(file.name))

  if (zipFiles.length > 0 && (zipFiles.length > 1 || regularFiles.length > 0)) {
    throw new KnowledgeImportError(
      400,
      'invalid_zip_batch',
      'Déposez une archive Core Data .zip seule, sans la mélanger à d’autres fichiers.'
    )
  }

  const validProfileIds = new Set((await listKnowledgeProfiles()).map((profile) => profile.id))

  if (zipFiles.length === 1) {
    const zipFile = zipFiles[0]!
    const bytes = new Uint8Array(await zipFile.arrayBuffer())
    let entries: IncomingFile[]
    try {
      entries = await extractZipEntries(bytes, zipFile.name.normalize('NFC'))
    } catch (error) {
      if (error instanceof KnowledgeUploadError) {
        throw new KnowledgeImportError(400, error.code, error.message)
      }
      throw error
    }

    let manifestBytes: Uint8Array | null = null
    const expectedCoreFilenames = new Set<string>()
    const delivered: CoreCsvInput[] = []
    for (const entry of entries) {
      const name = entry.name.normalize('NFC')
      if (name === CORE_META_FILENAME) {
        manifestBytes = entry.bytes
        continue
      }
      const contract = coreDataContractForFilename(name)
      if (!contract) {
        throw new KnowledgeImportError(
          400,
          'invalid_core_filename',
          `Fichier Core Data non reconnu : ${name}`
        )
      }
      expectedCoreFilenames.add(contract.filename)
      delivered.push({ name: contract.filename, bytes: entry.bytes })
    }

    if (manifestBytes === null) {
      throw new KnowledgeImportError(
        400,
        'missing_core_manifest',
        'L’archive Core Data HLM doit inclure core.meta.json (généré par otto build ou otto demo).'
      )
    }

    try {
      const { sources } = await importCoreDataSnapshot({
        delivered,
        expectedCoreFilenames,
        manifestBytes,
        validProfileIds,
        autoBuild: false
      })
      return { sources }
    } catch (error) {
      return wrapCoreImportError(error)
    }
  }

  const entries: IncomingFile[] = []
  for (const file of regularFiles) {
    entries.push({
      name: file.name.normalize('NFC'),
      bytes: new Uint8Array(await file.arrayBuffer())
    })
  }
  const writes = await prepareAnnexEntries(entries)
  const { sources } = applyAnnexWrites({
    writes,
    validProfileIds,
    autoBuild: false
  })
  return { sources }
}

/** Récepteur `/otto` (`COMMIT`, mode `core`): streaming direct sur disque, zéro copie double. */
export async function importOttoCoreFiles(options: {
  delivered: readonly CoreCsvInput[]
  manifestBytes: Uint8Array | null
  allFilenames: readonly string[]
}): Promise<{
  sources: ImportedKnowledgeSource[]
  shouldBuild: boolean
  removedCount: number
}> {
  const validProfileIds = new Set((await listKnowledgeProfiles()).map((profile) => profile.id))
  const expectedCoreFilenames = new Set(
    options.allFilenames.filter((name) => name !== CORE_META_FILENAME)
  )
  try {
    return await importCoreDataSnapshot({
      delivered: options.delivered,
      expectedCoreFilenames,
      manifestBytes: options.manifestBytes,
      validProfileIds,
      autoBuild: true
    })
  } catch (error) {
    return wrapCoreImportError(error)
  }
}

/** Récepteur `/otto` (`COMMIT`, mode `files`): upsert annexes. */
export async function importOttoFiles(options: { delivered: readonly IncomingFile[] }): Promise<{
  sources: ImportedKnowledgeSource[]
  shouldBuild: boolean
  removedCount: number
}> {
  const validProfileIds = new Set((await listKnowledgeProfiles()).map((profile) => profile.id))
  const writes = await prepareAnnexEntries(options.delivered)
  return applyAnnexWrites({ writes, validProfileIds, autoBuild: true })
}
