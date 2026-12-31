import { z } from 'zod'

import { CORE_DATA_CONTRACT, coreDataContractForFilename } from '../../../shared/core-data'
import {
  type KnowledgeData,
  type KnowledgeSource as KnowledgeSourceDto
} from '../../../shared/knowledge'
import type { AuthContext } from '../../utils/authenticate-user'
import { parseJsonBody } from '../../utils/http-body'
import {
  type KnowledgeSource,
  KnowledgeVisibilitySchema
} from '../../utils/knowledge/catalog-schema'
import { importKnowledgeFiles, KnowledgeImportError } from '../../utils/knowledge/import-files'
import { KnowledgeCsvError } from '../../utils/knowledge/ingest-files'
import {
  deleteKnowledgeSource,
  getKnowledgeCatalogSnapshot,
  getKnowledgeSource,
  getKnowledgeSourceWithContent,
  KnowledgeSourceError,
  readOttoCoreMeta,
  updateKnowledgeSourceMetadata
} from '../../utils/knowledge/knowledge-sources'
import { previewStoredSheetGrid } from '../../utils/knowledge/parse-upload'

export const MAX_KNOWLEDGE_UPLOAD_BYTES = 256 * 1024 * 1024

const PatchSourceBodySchema = z
  .object({
    title: z.string().trim().min(1).optional(),
    visibility: KnowledgeVisibilitySchema.optional(),
    headerRow: z.number().int().positive().optional(),
    updatedAt: z.iso.datetime()
  })
  .strict()
  .refine(
    (data) =>
      data.title !== undefined || data.visibility !== undefined || data.headerRow !== undefined,
    { message: 'Aucune modification fournie.' }
  )

function apiError(c: AuthContext, status: 400 | 404 | 409 | 500, code: string, message: string) {
  return c.json({ error: { code, message } }, status)
}

export function toKnowledgeSourceDto(source: KnowledgeSource): KnowledgeSourceDto {
  return {
    ...source,
    coreDataTable: coreDataContractForFilename(source.originalName)?.table ?? null
  }
}

export function getKnowledge(c: AuthContext) {
  const snapshot = getKnowledgeCatalogSnapshot()
  const data = {
    sources: snapshot.sources.map(toKnowledgeSourceDto),
    coreDataTables: CORE_DATA_CONTRACT.map(({ table, filename, label }) => ({
      table,
      filename,
      label
    })),
    coreMeta: readOttoCoreMeta()
  } satisfies KnowledgeData
  return c.json({ data })
}

export async function postKnowledgeSources(c: AuthContext) {
  try {
    const body = await c.req.parseBody({ all: true })
    const rawFiles = body['files[]'] ?? body['files']
    const files = (Array.isArray(rawFiles) ? rawFiles : [rawFiles]).filter(
      (value): value is File => value instanceof File
    )
    const { sources } = await importKnowledgeFiles(files)
    return c.json(
      {
        data: {
          sources: sources.map((item) => ({
            ...item,
            source: toKnowledgeSourceDto(item.source)
          }))
        }
      },
      201
    )
  } catch (error) {
    if (error instanceof KnowledgeImportError) {
      return apiError(c, error.status, error.code, error.message)
    }
    if (error instanceof KnowledgeCsvError) return apiError(c, 400, error.code, error.message)
    console.error(error)
    return apiError(c, 500, 'upload_failed', 'Impossible d’importer le fichier.')
  }
}

export function getKnowledgeSourcePreview(c: AuthContext) {
  const id = c.req.param('id')
  if (!id) return apiError(c, 404, 'source_not_found', 'Source introuvable.')
  const source = getKnowledgeSourceWithContent(id)
  if (!source) return apiError(c, 404, 'source_not_found', 'Source introuvable.')
  if (source.fileType !== 'xlsx') {
    return apiError(c, 400, 'unsupported_file', 'L’aperçu ne s’applique qu’aux onglets Excel.')
  }
  if (!source.content) {
    return apiError(
      c,
      404,
      'missing_sheet_grid',
      'La grille source de cet onglet est indisponible ; redéposez le classeur.'
    )
  }
  const rawMaxRows = c.req.query('maxRows')
  const parsedMaxRows = rawMaxRows ? Number(rawMaxRows) : undefined
  const maxRows =
    parsedMaxRows !== undefined && Number.isInteger(parsedMaxRows) && parsedMaxRows > 0
      ? parsedMaxRows
      : undefined
  try {
    const sheet = previewStoredSheetGrid(source.content, { maxRows })
    return c.json({ data: { originalName: source.originalName, sheet } })
  } catch {
    return apiError(c, 500, 'preview_failed', 'Impossible de lire l’aperçu de cet onglet.')
  }
}

export async function patchKnowledgeSource(c: AuthContext) {
  const id = c.req.param('id')
  if (!id) return apiError(c, 404, 'source_not_found', 'Source introuvable.')
  const previous = getKnowledgeSource(id)
  if (!previous) return apiError(c, 404, 'source_not_found', 'Source introuvable.')
  const parsed = await parseJsonBody(c, PatchSourceBodySchema, {
    code: 'invalid_source',
    invalidJsonMessage: 'Configuration invalide.',
    validationMessage: 'Configuration invalide.'
  })
  if (!parsed.ok) return parsed.response
  const titleUnchanged = parsed.data.title === undefined || previous.title === parsed.data.title
  const visibilityUnchanged =
    parsed.data.visibility === undefined || previous.visibility === parsed.data.visibility
  const headerUnchanged =
    parsed.data.headerRow === undefined ||
    (parsed.data.headerRow === previous.headerRow && previous.headerHash !== null)
  if (titleUnchanged && visibilityUnchanged && headerUnchanged) {
    return c.json({ data: { source: toKnowledgeSourceDto(previous) } })
  }

  try {
    const source = updateKnowledgeSourceMetadata(
      id,
      {
        ...(parsed.data.title !== undefined ? { title: parsed.data.title } : {}),
        ...(parsed.data.visibility !== undefined ? { visibility: parsed.data.visibility } : {}),
        ...(parsed.data.headerRow !== undefined ? { headerRow: parsed.data.headerRow } : {})
      },
      parsed.data.updatedAt
    )
    if (!source) return apiError(c, 404, 'source_not_found', 'Source introuvable.')
    return c.json({ data: { source: toKnowledgeSourceDto(source) } })
  } catch (error) {
    if (error instanceof KnowledgeSourceError) {
      return apiError(c, error.status, error.code, error.message)
    }
    return apiError(
      c,
      409,
      'source_conflict',
      error instanceof Error ? error.message : 'Configuration incompatible.'
    )
  }
}

export function deleteKnowledgeSourceController(c: AuthContext) {
  const id = c.req.param('id')
  if (!id) return apiError(c, 404, 'source_not_found', 'Source introuvable.')

  try {
    const deleted = deleteKnowledgeSource(id)
    if (!deleted) return apiError(c, 404, 'source_not_found', 'Source introuvable.')
    return c.json({ data: { id: deleted.id } })
  } catch (error) {
    if (error instanceof KnowledgeSourceError) {
      return apiError(c, error.status, error.code, error.message)
    }
    return apiError(c, 500, 'delete_failed', 'La source ne peut pas être supprimée.')
  }
}
