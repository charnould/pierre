import { Database } from 'bun:sqlite'

import {
  coreDataContractForFilename,
  type CoreMeta,
  parseCoreMeta
} from '../../../shared/core-data'
import { assertNoOutputCollisions, catalogFingerprint } from './catalog-rules'
import {
  type KnowledgeCatalogSnapshot,
  type KnowledgeSource,
  type KnowledgeSourceDocumentInput,
  KnowledgeSourceDocumentSchema
} from './catalog-schema'
import {
  getRecord,
  type KnowledgeRecordRow,
  parseSourceRow,
  sourceRows,
  withKnowledgeDb,
  writeSourceDocument
} from './catalog-store'
import { KnowledgeUploadError, parseStoredSheetGrid } from './parse-upload'
import { dropSourceTable, sourceTableName } from './source-tables'
import { import_rows } from './sqlite-table-import'
import { stringifyStoredSourceDocument } from './stored'

export class KnowledgeSourceError extends Error {
  constructor(
    readonly status: 400 | 404 | 409,
    readonly code: string,
    message: string
  ) {
    super(message)
    this.name = 'KnowledgeSourceError'
  }
}

export const assertKnowledgeCatalogValidInDb = (
  db: Database,
  validProfileIds?: ReadonlySet<string>
): void => {
  assertNoOutputCollisions(sourceRows(db).map(parseSourceRow), validProfileIds)
}

export const listKnowledgeSourcesInDb = (db: Database): KnowledgeSource[] =>
  sourceRows(db).map(parseSourceRow)

export const listKnowledgeSources = (): KnowledgeSource[] =>
  withKnowledgeDb(listKnowledgeSourcesInDb)

export const listKnowledgeSourceContents = (): Array<
  KnowledgeSource & { content: string | null }
> =>
  withKnowledgeDb((db) =>
    db
      .query<KnowledgeRecordRow & { content: string | null }, []>(
        `SELECT id, kind, payload, content, created_at, updated_at
         FROM knowledge_records WHERE kind = 'source' ORDER BY created_at`
      )
      .all()
      .map((row) => ({ ...parseSourceRow(row), content: row.content }))
  )

export const findKnowledgeSourceByOriginalNameInDb = (
  db: Database,
  originalName: string
): KnowledgeSource | null => {
  const row = db
    .query<KnowledgeRecordRow, [string]>(
      `SELECT id, kind, payload, created_at, updated_at
       FROM knowledge_records
       WHERE kind = 'source'
         AND lower(json_extract(payload, '$.original_name')) = ?
       LIMIT 1`
    )
    .get(originalName.normalize('NFC').toLowerCase())
  return row ? parseSourceRow(row) : null
}

export const findKnowledgeSourcesByFilename = (originalName: string): KnowledgeSource[] => {
  const target = originalName.normalize('NFC').toLocaleLowerCase('fr')
  return listKnowledgeSources().filter(
    (source) => source.originalName.toLocaleLowerCase('fr') === target
  )
}

export const getKnowledgeSource = (id: string): KnowledgeSource | null =>
  withKnowledgeDb((db) => {
    const row = getRecord(db, id, 'source')
    return row ? parseSourceRow(row) : null
  })

export const getKnowledgeSourceWithContent = (
  id: string
): (KnowledgeSource & { content: string | null }) | null =>
  withKnowledgeDb((db) => {
    const row = db
      .query<KnowledgeRecordRow & { content: string | null }, [string]>(
        `SELECT id, kind, payload, content, created_at, updated_at
         FROM knowledge_records
         WHERE id = ? AND kind = 'source'`
      )
      .get(id)
    return row ? { ...parseSourceRow(row), content: row.content } : null
  })

const OTTO_CORE_META_KEY = 'otto/core_meta'

export const readOttoCoreMetaBytesInDb = (db: Database): Uint8Array | null => {
  const row = db
    .query<{ value: Uint8Array }, [string]>('SELECT value FROM settings WHERE key = ?')
    .get(OTTO_CORE_META_KEY)
  return row ? new Uint8Array(row.value) : null
}

export const readOttoCoreMetaHash = (): string | null =>
  withKnowledgeDb((db) => {
    const bytes = readOttoCoreMetaBytesInDb(db)
    return bytes ? new Bun.CryptoHasher('sha256').update(bytes).digest('hex') : null
  })

export const readOttoCoreMeta = (): CoreMeta | null =>
  withKnowledgeDb((db) => {
    const bytes = readOttoCoreMetaBytesInDb(db)
    if (!bytes) return null
    const parsed = parseCoreMeta(bytes)
    return parsed.ok ? parsed.meta : null
  })

export const writeOttoCoreMetaInDb = (db: Database, bytes: Uint8Array): void => {
  db.run(
    `INSERT INTO settings (key, value) VALUES (?, ?)
     ON CONFLICT(key) DO UPDATE SET value = excluded.value`,
    [OTTO_CORE_META_KEY, bytes]
  )
}

export const insertKnowledgeSourceInDb = (
  db: Database,
  document: KnowledgeSourceDocumentInput,
  content: string | null,
  id = Bun.randomUUIDv7()
): KnowledgeSource => {
  const parsed = KnowledgeSourceDocumentSchema.parse(document)
  const now = new Date().toISOString()
  db.run(
    "INSERT INTO knowledge_records (id, kind, created_at, updated_at, payload, content) VALUES (?, 'source', ?, ?, ?, ?)",
    [id, now, now, stringifyStoredSourceDocument(parsed), content]
  )
  return { id, ...parsed, createdAt: now, updatedAt: now }
}

export const insertKnowledgeSource = (
  document: KnowledgeSourceDocumentInput,
  validProfileIds?: ReadonlySet<string>,
  content: string | null = null
): KnowledgeSource =>
  withKnowledgeDb((db) =>
    db
      .transaction(() => {
        const source = insertKnowledgeSourceInDb(db, document, content)
        assertKnowledgeCatalogValidInDb(db, validProfileIds)
        return source
      })
      .immediate()
  )

export const updateKnowledgeSourceFileInDb = (
  db: Database,
  id: string,
  update: Partial<KnowledgeSourceDocumentInput>,
  content?: string | null
): KnowledgeSource | null => {
  const row = getRecord(db, id, 'source')
  if (!row) return null
  const current = parseSourceRow(row)
  const { id: _id, createdAt: _createdAt, updatedAt: _updatedAt, ...currentDoc } = current
  return writeSourceDocument(
    db,
    id,
    KnowledgeSourceDocumentSchema.parse({
      ...currentDoc,
      ...update
    }),
    current.createdAt,
    content
  )
}

export const deleteKnowledgeSourceInDb = (db: Database, id: string): KnowledgeSource | null => {
  const row = getRecord(db, id, 'source')
  if (!row) return null
  const parsed = parseSourceRow(row)
  dropSourceTable(db, id)
  const coreContract = coreDataContractForFilename(parsed.originalName)
  if (coreContract) {
    db.run(`DROP TABLE IF EXISTS "${coreContract.table}"`)
    if (coreContract.table === 'ecritures_locataires') {
      const hasBalances =
        db
          .query<{ n: number }, []>(
            "SELECT COUNT(*) AS n FROM sqlite_master WHERE type = 'table' AND name = 'lease_balances'"
          )
          .get()?.n === 1
      if (hasBalances) db.run('DELETE FROM lease_balances')
    }
  }
  db.run('DELETE FROM knowledge_records WHERE id = ?', [id])
  return parsed
}

export const updateKnowledgeSourceMetadata = (
  id: string,
  patch: { title: string; headerRow?: number },
  validProfileIds: ReadonlySet<string>,
  expectedUpdatedAt?: string
): KnowledgeSource | null =>
  withKnowledgeDb((db) =>
    db
      .transaction(() => {
        const row = db
          .query<KnowledgeRecordRow & { content: string | null }, [string]>(
            `SELECT id, kind, payload, content, created_at, updated_at
             FROM knowledge_records
             WHERE id = ? AND kind = 'source'`
          )
          .get(id)
        if (!row) return null
        const current = parseSourceRow(row)
        if (current.fileType === 'intake' && patch.title !== current.title) {
          throw new KnowledgeSourceError(
            400,
            'invalid_source',
            'Le nom d’une collecte ne peut pas être modifié depuis l’Encyclopédie.'
          )
        }
        if (patch.headerRow !== undefined && current.fileType !== 'xlsx') {
          throw new KnowledgeSourceError(
            400,
            'invalid_source',
            'La ligne d’en-tête ne s’applique qu’à un onglet Excel.'
          )
        }
        if (expectedUpdatedAt && current.updatedAt !== expectedUpdatedAt) {
          throw new Error('Knowledge source was modified by another administrator')
        }

        let nextHeaderRow = current.headerRow
        let nextHeaderHash = current.headerHash
        if (
          current.fileType === 'xlsx' &&
          patch.headerRow !== undefined &&
          (patch.headerRow !== current.headerRow || current.headerHash === null)
        ) {
          if (!row.content) {
            throw new KnowledgeSourceError(
              400,
              'missing_sheet_grid',
              'La grille source de cet onglet est indisponible ; redéposez le classeur.'
            )
          }
          try {
            const parsed = parseStoredSheetGrid(row.content, patch.headerRow, current.originalName)
            dropSourceTable(db, id)
            void import_rows(db, sourceTableName(id), parsed.rows, {
              columns: parsed.columns,
              transaction: false
            })
            nextHeaderRow = parsed.headerRow
            nextHeaderHash = parsed.headerHash
          } catch (error) {
            if (error instanceof KnowledgeUploadError) {
              throw new KnowledgeSourceError(400, error.code, error.message)
            }
            throw error
          }
        }

        const { id: _id, createdAt: _createdAt, updatedAt: _updatedAt, ...currentDoc } = current
        const updated = writeSourceDocument(
          db,
          id,
          KnowledgeSourceDocumentSchema.parse({
            ...currentDoc,
            title: patch.title,
            headerRow: nextHeaderRow,
            headerHash: nextHeaderHash
          }),
          current.createdAt
        )
        assertKnowledgeCatalogValidInDb(db, validProfileIds)
        return updated
      })
      .immediate()
  )

export const setKnowledgeProfileSources = (
  profileId: string,
  sourceIds: readonly string[],
  validProfileIds: ReadonlySet<string>
): { profileId: string; sourceIds: string[]; changed: boolean } => {
  if (!validProfileIds.has(profileId)) {
    throw new KnowledgeSourceError(404, 'profile_not_found', 'Profil introuvable.')
  }
  const requested = [...new Set(sourceIds)]
  const requestedSet = new Set(requested)

  return withKnowledgeDb((db) =>
    db
      .transaction(() => {
        const all = listKnowledgeSourcesInDb(db)
        const byId = new Map(all.map((source) => [source.id, source]))
        for (const sourceId of requested) {
          if (!byId.has(sourceId)) {
            throw new KnowledgeSourceError(404, 'source_not_found', 'Source introuvable.')
          }
        }

        let changed = false
        for (const source of all) {
          const shouldHave = requestedSet.has(source.id)
          const has = source.profileIds.includes(profileId)
          if (shouldHave) {
            if (
              profileId === 'default' &&
              coreDataContractForFilename(source.originalName) !== null
            ) {
              throw new KnowledgeSourceError(
                400,
                'core_data_public_forbidden',
                'Les tables Core Data HLM ne peuvent pas être affectées à l’agent public.'
              )
            }
            if (source.fileType === 'xlsx' && source.headerRow === null) {
              throw new KnowledgeSourceError(
                400,
                'sheet_not_configured',
                'Choisissez la ligne d’en-tête avant d’affecter cet onglet.'
              )
            }
          }
          if (shouldHave === has) continue
          const nextProfileIds = shouldHave
            ? [...source.profileIds, profileId]
            : source.profileIds.filter((id) => id !== profileId)
          const { id: _id, createdAt: _createdAt, updatedAt: _updatedAt, ...currentDoc } = source
          writeSourceDocument(
            db,
            source.id,
            KnowledgeSourceDocumentSchema.parse({
              ...currentDoc,
              profileIds: nextProfileIds
            }),
            source.createdAt
          )
          changed = true
        }

        if (changed) assertKnowledgeCatalogValidInDb(db, validProfileIds)
        return { profileId, sourceIds: requested, changed }
      })
      .immediate()
  )
}

export const deleteKnowledgeSource = (id: string): KnowledgeSource | null =>
  withKnowledgeDb((db) =>
    db
      .transaction(() => {
        const row = getRecord(db, id, 'source')
        if (!row) return null
        if (parseSourceRow(row).fileType === 'intake') {
          throw new KnowledgeSourceError(
            409,
            'intake_managed',
            'Une collecte doit être retirée ou supprimée depuis le module Collectes.'
          )
        }
        return deleteKnowledgeSourceInDb(db, id)
      })
      .immediate()
  )

export const getKnowledgeCatalogSnapshot = (): KnowledgeCatalogSnapshot => {
  const sources = listKnowledgeSources()
  return { sources, fingerprint: catalogFingerprint(sources) }
}
