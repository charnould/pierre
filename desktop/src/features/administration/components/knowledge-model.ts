import { intakeTableNameFromOriginalName } from '@pierre/shared/intakes'
import {
  isKnowledgeSourceConfigured,
  type KnowledgeData,
  type KnowledgeSource
} from '@pierre/shared/knowledge'

export type KnowledgeItemState = 'absent' | 'unconfigured' | 'ready'

export function buildKnowledgeBuckets(
  sources: readonly KnowledgeSource[],
  coreDataTables: KnowledgeData['coreDataTables'],
  query = ''
) {
  const coreByTable = new Map(
    sources.filter((s) => s.coreDataTable !== null).map((s) => [s.coreDataTable!, s])
  )
  const q = query.trim().toLocaleLowerCase('fr')
  const nonCore = sources.filter(
    (s) =>
      s.coreDataTable === null &&
      (!q ||
        [s.originalName, s.sheetName ?? '', s.title].some((v) =>
          v.toLocaleLowerCase('fr').includes(q)
        ))
  )
  return {
    coreData: coreDataTables.map((contract) => ({
      contract,
      source: coreByTable.get(contract.table) ?? null
    })),
    intakes: nonCore
      .filter((s) => s.fileType === 'intake')
      .toSorted(
        (a, b) =>
          a.title.localeCompare(b.title, 'fr') || a.originalName.localeCompare(b.originalName, 'fr')
      ),
    other: nonCore
      .filter((s) => s.fileType !== 'intake')
      .toSorted(
        (a, b) =>
          a.originalName.localeCompare(b.originalName, 'fr') ||
          (a.sheetName ?? a.title).localeCompare(b.sheetName ?? b.title, 'fr')
      )
  }
}

export function knowledgeItemState(source: KnowledgeSource | null): KnowledgeItemState {
  if (!source) return 'absent'
  if (!isKnowledgeSourceConfigured(source)) return 'unconfigured'
  return 'ready'
}

export function knowledgeFileKind(
  fileType: KnowledgeSource['fileType'] | undefined
): 'table' | 'document' {
  return fileType === 'md' || fileType === 'docx' ? 'document' : 'table'
}

export function knowledgeRowTitle(source: KnowledgeSource | null, coreData?: { filename: string }) {
  return coreData ? coreData.filename : (source?.title ?? '')
}

export function knowledgeRowDescription(
  source: KnowledgeSource | null,
  coreData?: { label: string }
) {
  return coreData
    ? coreData.label
    : !source
      ? ''
      : source.fileType === 'intake'
        ? (intakeTableNameFromOriginalName(source.originalName) ?? source.originalName)
        : source.originalName
}
