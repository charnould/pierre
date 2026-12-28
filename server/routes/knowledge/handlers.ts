import { z } from 'zod'

import { CORE_DATA_CONTRACT, coreDataContractForFilename } from '../../../shared/core-data'
import {
  isKnowledgeSourceAssigned,
  isKnowledgeSourceConfigured,
  type KnowledgeData,
  type KnowledgeSource as KnowledgeSourceDto
} from '../../../shared/knowledge'
import type { AuthContext } from '../../utils/authenticate-user'
import { parseJsonBody } from '../../utils/http-body'
import { requestKnowledgeBuild } from '../../utils/knowledge/build-coordinator'
import { type KnowledgeSource } from '../../utils/knowledge/catalog-schema'
import { importKnowledgeFiles, KnowledgeImportError } from '../../utils/knowledge/import-files'
import { KnowledgeCsvError } from '../../utils/knowledge/ingest-files'
import { listKnowledgeBuilds } from '../../utils/knowledge/knowledge-builds'
import {
  deleteKnowledgeSource,
  getKnowledgeCatalogSnapshot,
  getKnowledgeSource,
  getKnowledgeSourceWithContent,
  KnowledgeSourceError,
  readOttoCoreMeta,
  setKnowledgeProfileSources,
  updateKnowledgeSourceMetadata
} from '../../utils/knowledge/knowledge-sources'
import { previewStoredSheetGrid } from '../../utils/knowledge/parse-upload'
import { listKnowledgeProfiles } from '../../utils/knowledge/profiles'

export const MAX_KNOWLEDGE_UPLOAD_BYTES = 100 * 1024 * 1024

const PatchSourceBodySchema = z
  .object({
    title: z.string().trim().min(1),
    headerRow: z.number().int().positive().optional(),
    updatedAt: z.iso.datetime()
  })
  .strict()

const PutProfileSourcesBodySchema = z
  .object({
    sourceIds: z.array(z.string().trim().min(1))
  })
  .strict()

function apiError(c: AuthContext, status: 400 | 404 | 409 | 500, code: string, message: string) {
  return c.json({ error: { code, message } }, status)
}

function requester(c: AuthContext): string | null {
  return c.get('user')?.email ?? null
}

export function toKnowledgeSourceDto(source: KnowledgeSource): KnowledgeSourceDto {
  return {
    ...source,
    coreDataTable: coreDataContractForFilename(source.originalName)?.table ?? null
  }
}

export async function getKnowledge(c: AuthContext) {
  const profiles = await listKnowledgeProfiles()
  const builds = listKnowledgeBuilds()
  const snapshot = getKnowledgeCatalogSnapshot()
  const lastSuccessfulBuild = builds.find(({ status }) => status === 'succeeded')
  const hasPublishableSources = snapshot.sources.some(
    (source) =>
      (isKnowledgeSourceConfigured(source) && isKnowledgeSourceAssigned(source)) ||
      coreDataContractForFilename(source.originalName) !== null
  )
  const data = {
    sources: snapshot.sources.map(toKnowledgeSourceDto),
    profiles,
    coreDataTables: CORE_DATA_CONTRACT.map(({ table, filename, label }) => ({
      table,
      filename,
      label
    })),
    coreMeta: readOttoCoreMeta(),
    lastBuild: builds[0] ?? null,
    needsRebuild: lastSuccessfulBuild
      ? lastSuccessfulBuild.catalogFingerprint !== snapshot.fingerprint
      : hasPublishableSources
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
  const headerUnchanged =
    parsed.data.headerRow === undefined ||
    (parsed.data.headerRow === previous.headerRow && previous.headerHash !== null)
  if (previous.title === parsed.data.title && headerUnchanged) {
    return c.json({ data: { source: toKnowledgeSourceDto(previous) } })
  }

  try {
    const profiles = await listKnowledgeProfiles()
    const source = updateKnowledgeSourceMetadata(
      id,
      {
        title: parsed.data.title,
        ...(parsed.data.headerRow !== undefined ? { headerRow: parsed.data.headerRow } : {})
      },
      new Set(profiles.map((profile) => profile.id)),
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

export async function putKnowledgeProfileSources(c: AuthContext) {
  const profileId = c.req.param('profileId')
  if (!profileId) return apiError(c, 404, 'profile_not_found', 'Profil introuvable.')
  const parsed = await parseJsonBody(c, PutProfileSourcesBodySchema, {
    code: 'invalid_profile_sources',
    invalidJsonMessage: 'Sélection invalide.',
    validationMessage: 'Sélection invalide.'
  })
  if (!parsed.ok) return parsed.response

  try {
    const profiles = await listKnowledgeProfiles()
    const result = setKnowledgeProfileSources(
      profileId,
      parsed.data.sourceIds,
      new Set(profiles.map((profile) => profile.id))
    )
    if (result.changed) requestKnowledgeBuild('patch', requester(c))
    return c.json({
      data: {
        profileId: result.profileId,
        sourceIds: result.sourceIds,
        buildTriggered: result.changed
      }
    })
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

export function getKnowledgeBuilds(c: AuthContext) {
  return c.json({ data: { builds: listKnowledgeBuilds() } })
}

export function postKnowledgeBuild(c: AuthContext) {
  const build = requestKnowledgeBuild('manual', requester(c))
  return c.json({ data: { build } }, 202)
}
