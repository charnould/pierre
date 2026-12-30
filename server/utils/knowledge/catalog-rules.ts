import { coreDataContractForFilename } from '../../../shared/core-data'
import { intakeTableNameFromOriginalName } from '../../../shared/intakes'
import { isKnowledgeSourceConfigured, normalizeKnowledgeName } from '../../../shared/knowledge'
import {
  isReservedCoreDataTitle,
  isReservedKnowledgeTitle,
  type KnowledgeSource
} from './catalog-schema'

export function knowledgeOutputName(
  source: Pick<KnowledgeSource, 'fileType' | 'originalName' | 'title'>
): string {
  return source.fileType === 'intake'
    ? (intakeTableNameFromOriginalName(source.originalName) ?? normalizeKnowledgeName(source.title))
    : normalizeKnowledgeName(source.title)
}

export function assertNoOutputCollisions(sources: readonly KnowledgeSource[]): void {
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
    if (!coreContract) {
      if (isReservedCoreDataTitle(key)) {
        throw new Error(`Reserved Core Data title ${source.title}; upload core.${key}.csv instead`)
      }
      if (
        isReservedKnowledgeTitle(key) ||
        isReservedKnowledgeTitle(source.title.trim().toLowerCase())
      ) {
        throw new Error(`Reserved knowledge title: ${source.title}`)
      }
    }
    if (outputs.has(key)) {
      throw new Error(`Knowledge title already used: ${source.title}`)
    }
    outputs.set(key, source.id)
  }
}

export function catalogFingerprint(sources: readonly KnowledgeSource[]): string {
  const inputs = sources
    .filter(
      (source) =>
        isKnowledgeSourceConfigured(source) ||
        coreDataContractForFilename(source.originalName) !== null
    )
    .map((source) => ({
      id: source.id,
      contentHash: source.contentHash,
      fileType: source.fileType,
      originalName: source.originalName,
      title: source.title,
      description: source.description ?? null,
      sheetName: source.sheetName,
      headerRow: source.headerRow,
      headerHash: source.headerHash,
      visibility: source.visibility
    }))
    .toSorted((left, right) => {
      const leftValue = JSON.stringify(left)
      const rightValue = JSON.stringify(right)
      return leftValue < rightValue ? -1 : leftValue > rightValue ? 1 : 0
    })
  return String(Bun.hash(JSON.stringify(inputs)))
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
