import { coreDataContractForFilename } from '../../../shared/core-data'
import { intakeTableNameFromOriginalName } from '../../../shared/intakes'
import {
  isKnowledgeSourceAssigned,
  isKnowledgeSourceConfigured,
  normalizeKnowledgeName
} from '../../../shared/knowledge'
import { version } from '../../package.json' with { type: 'json' }
import {
  isReservedCoreDataTitle,
  type KnowledgeCatalogSnapshot,
  type KnowledgeProjection,
  type KnowledgeSource
} from './catalog-schema'

const PROFILE_BUILD_EPOCH = `${version}:direct-import-5`

function knowledgeOutputName(
  source: Pick<KnowledgeSource, 'fileType' | 'originalName' | 'title'>
): string {
  return source.fileType === 'intake'
    ? (intakeTableNameFromOriginalName(source.originalName) ?? normalizeKnowledgeName(source.title))
    : normalizeKnowledgeName(source.title)
}

export function assertNoOutputCollisions(
  sources: readonly KnowledgeSource[],
  validProfileIds?: ReadonlySet<string>
): void {
  const outputs = new Map<string, string>()
  const sourceKeys = new Set<string>()
  for (const source of sources) {
    const sourceKey = `${source.originalName.toLocaleLowerCase('fr')}:${(source.sheetName ?? '').toLocaleLowerCase('fr')}`
    if (sourceKeys.has(sourceKey)) {
      throw new Error(`Knowledge source already exists: ${source.originalName}`)
    }
    sourceKeys.add(sourceKey)

    const coreContract = coreDataContractForFilename(source.originalName)
    if (
      coreContract &&
      (source.fileType !== 'csv' || normalizeKnowledgeName(source.title) !== coreContract.table)
    ) {
      throw new Error(`Invalid Core Data source: ${source.originalName}`)
    }
    const key = knowledgeOutputName(source)
    if (!key) throw new Error(`Invalid knowledge title: ${source.title}`)
    if (!coreContract && isReservedCoreDataTitle(key)) {
      throw new Error(`Reserved Core Data title ${source.title}; upload core.${key}.csv instead`)
    }
    for (const profileId of source.profileIds) {
      if (validProfileIds && !validProfileIds.has(profileId)) {
        throw new Error(`Unknown knowledge profile: ${profileId}`)
      }
      const output = `${profileId}:${key}`
      if (outputs.has(output)) {
        throw new Error(`Knowledge title already used for profile ${profileId}: ${source.title}`)
      }
      outputs.set(output, source.id)
    }
  }
}

function isCoreDataSource(source: Pick<KnowledgeSource, 'originalName'>): boolean {
  return coreDataContractForFilename(source.originalName) !== null
}

function isPublishableSource(source: KnowledgeSource): boolean {
  return isKnowledgeSourceConfigured(source) && isKnowledgeSourceAssigned(source)
}

function isFingerprintSource(source: KnowledgeSource): boolean {
  return isPublishableSource(source) || isCoreDataSource(source)
}

export function catalogFingerprint(sources: readonly KnowledgeSource[]): string {
  const inputs = sources
    .filter(isFingerprintSource)
    .map((source) => ({
      contentHash: source.contentHash,
      fileType: source.fileType,
      originalName: source.originalName,
      title: source.title,
      description: source.description ?? null,
      sheetName: source.sheetName,
      headerRow: source.headerRow,
      headerHash: source.headerHash,
      profileIds: [...source.profileIds].toSorted()
    }))
    .toSorted((left, right) => {
      const leftValue = JSON.stringify(left)
      const rightValue = JSON.stringify(right)
      return leftValue < rightValue ? -1 : leftValue > rightValue ? 1 : 0
    })
  return String(Bun.hash(JSON.stringify(inputs)))
}

export function assignedKnowledgeItemKeys(snapshot: KnowledgeCatalogSnapshot): string[] {
  return snapshot.sources.filter(isPublishableSource).map((source) => source.id)
}

export function coreDataFingerprint(sources: readonly KnowledgeSource[]): string {
  const inputs = sources
    .flatMap((source) => {
      const contract = coreDataContractForFilename(source.originalName)
      if (!contract || source.fileType !== 'csv') return []
      return [
        {
          table: contract.table,
          originalName: source.originalName,
          contentHash: source.contentHash
        }
      ]
    })
    .toSorted((left, right) => left.table.localeCompare(right.table, 'fr'))
  return String(Bun.hash(JSON.stringify(inputs)))
}

export function knowledgeProjections(
  snapshot: KnowledgeCatalogSnapshot,
  knownIds: Iterable<string> = []
): KnowledgeProjection[] {
  const known = new Set(knownIds)
  return snapshot.sources.flatMap((source) => {
    if (!isKnowledgeSourceConfigured(source)) return []
    const coreDataTable = coreDataContractForFilename(source.originalName)?.table ?? null
    const outputName = knowledgeOutputName(source)
    return source.profileIds
      .filter((id) => known.has(id))
      .toSorted()
      .map((access) => ({
        sourceId: source.id,
        outputName,
        access,
        title: source.title,
        description: source.description ?? null,
        fileType: source.fileType,
        contentHash: source.contentHash,
        headerRow: source.headerRow,
        headerHash: source.headerHash,
        coreDataTable
      }))
  })
}

export function profileBuildFingerprint(
  profile: { id: string; communityKnowledge: boolean },
  projections: readonly KnowledgeProjection[],
  qualifications: Record<string, string> = {}
): string {
  const sources = projections
    .map((projection) => ({
      sourceId: projection.sourceId,
      contentHash: projection.contentHash,
      fileType: projection.fileType,
      title: projection.title,
      description: projection.description,
      headerRow: projection.headerRow,
      headerHash: projection.headerHash
    }))
    .toSorted((left, right) => {
      const leftValue = JSON.stringify(left)
      const rightValue = JSON.stringify(right)
      return leftValue < rightValue ? -1 : leftValue > rightValue ? 1 : 0
    })
  return String(
    Bun.hash(
      JSON.stringify({
        epoch: PROFILE_BUILD_EPOCH,
        profileId: profile.id,
        communityKnowledge: profile.communityKnowledge,
        qualifications,
        sources
      })
    )
  )
}
