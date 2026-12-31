import { Database } from 'bun:sqlite'

import { resemblesCoreDataFilename } from '../../../shared/core-data'
import { normalizeKnowledgeName } from '../../../shared/knowledge'
import { openDatastore } from '../datastore-db'
import {
  isReservedKnowledgeTitle,
  type KnowledgeSource,
  type KnowledgeSourceDocumentInput
} from './catalog-schema'
import { CoreImportError, importCoreDataSqlite } from './core-import'
import { type ParsedTable } from './ingest-files'
import {
  assertKnowledgeCatalogValidInDb,
  findKnowledgeSourcesByFilename,
  insertKnowledgeSourceInDb,
  updateKnowledgeSourceFileInDb
} from './knowledge-sources'
import {
  detectHeaderRowFromGrid,
  KnowledgeUploadError,
  parseKnowledgeUpload,
  parseStoredSheetGrid,
  type UnmergedWorkbookSheet,
  unmergeWorkbook
} from './parse-upload'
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

function isSqliteFilename(name: string): boolean {
  return name.toLowerCase().endsWith('.sqlite')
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
        visibility: existing?.visibility ?? 'internal'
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
  if (!normalized || isReservedKnowledgeTitle(normalized)) {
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
          visibility: existing.visibility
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
        visibility: existing.visibility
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
        visibility: existing?.visibility ?? 'internal'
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
      visibility: existing?.visibility ?? 'internal'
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

export async function prepareAnnexEntries(
  entries: readonly IncomingFile[]
): Promise<PreparedSourceWrite[]> {
  const writes: PreparedSourceWrite[] = []
  const seen = new Set<string>()

  for (const entry of entries) {
    const originalName = entry.name.normalize('NFC')
    if (resemblesCoreDataFilename(originalName) || isZipFilename(originalName)) {
      throw new KnowledgeImportError(
        400,
        'core_sqlite_required',
        'Déposez une base .sqlite produite par otto (otto build ou otto demo) pour importer Core Data HLM.'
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
    error.message.includes('Reserved knowledge title') ||
    error.message.includes('Knowledge title already used') ||
    error.message.includes('Knowledge source already exists') ||
    error.message.includes('Invalid Core Data source') ||
    error.message.includes('Invalid knowledge title')
  ) {
    return error.message
  }
  if (error.message.includes('UNIQUE')) return 'upload_conflict'
  return null
}

export function applyAnnexWrites(writes: PreparedSourceWrite[]): {
  sources: ImportedKnowledgeSource[]
  removedCount: number
} {
  const hasMetadataRefresh = writes.some((write) => !write.changed && Boolean(write.fileHashUpdate))
  if (!hasMetadataRefresh && writes.every((write) => !write.changed)) {
    return {
      sources: writes.map((write) => ({
        source: write.existing,
        changed: false
      })),
      removedCount: 0
    }
  }

  const db = openDatastore()
  try {
    return db
      .transaction(() => {
        const results: ImportedKnowledgeSource[] = []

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
            const source = updateKnowledgeSourceFileInDb(
              db,
              write.existing.id,
              write.document,
              write.content
            )
            if (!source) throw new Error('Knowledge source disappeared during upload')
            if (write.table) writeTable(db, source.id, write.table)
            else if (write.dropTable) dropSourceTable(db, source.id)
            results.push({ source, changed: true })
            continue
          }

          const source = insertKnowledgeSourceInDb(db, write.document, write.content)
          if (write.table) writeTable(db, source.id, write.table)
          results.push({ source, changed: true })
        }

        assertKnowledgeCatalogValidInDb(db)
        return { sources: results, removedCount: 0 }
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

/** UI Admin upload (`POST /knowledge/sources`): annexes directes ou base `.sqlite` Core Data OTTO. */
export async function importKnowledgeFiles(
  files: File[]
): Promise<{ sources: ImportedKnowledgeSource[] }> {
  if (files.length === 0) {
    throw new KnowledgeImportError(400, 'missing_file', 'Aucun fichier fourni.')
  }

  const sqliteFiles = files.filter((file) => isSqliteFilename(file.name))
  const regularFiles = files.filter((file) => !isSqliteFilename(file.name))

  if (sqliteFiles.length > 0 && (sqliteFiles.length > 1 || regularFiles.length > 0)) {
    throw new KnowledgeImportError(
      400,
      'invalid_sqlite_batch',
      'Déposez une base Core Data .sqlite seule, sans la mélanger à d’autres fichiers.'
    )
  }

  if (sqliteFiles.length === 1) {
    const bytes = new Uint8Array(await sqliteFiles[0]!.arrayBuffer())
    try {
      const { sources } = await importCoreDataSqlite({ bytes })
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
  const { sources } = applyAnnexWrites(writes)
  return { sources }
}
