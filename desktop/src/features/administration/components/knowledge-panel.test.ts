import { describe, expect, test } from 'bun:test'

import type { KnowledgeSource } from '@pierre/shared/knowledge'

import {
  buildKnowledgeBuckets,
  knowledgeFileKind,
  knowledgeItemState,
  knowledgeRowDescription,
  knowledgeRowTitle
} from './knowledge-model'

function source(id: string, overrides: Partial<KnowledgeSource> = {}): KnowledgeSource {
  return {
    id,
    originalName: `${id}.xlsx`,
    fileType: 'xlsx',
    sizeBytes: 1,
    contentHash: 'a'.repeat(64),
    fileHash: 'a'.repeat(64),
    title: 'Guide',
    sheetName: 'Guide',
    headerRow: 1,
    headerHash: 'b'.repeat(64),
    visibility: 'internal',
    coreDataTable: null,
    createdAt: '2026-09-10T12:00:00.000Z',
    updatedAt: '2026-09-10T12:00:00.000Z',
    ...overrides
  }
}

describe('knowledge item buckets', () => {
  test('always lists every Core Data table and keeps all other sources together', () => {
    const core = source('core', {
      originalName: 'core.reclamations.csv',
      fileType: 'csv',
      title: 'reclamations',
      sheetName: null,
      headerRow: null,
      headerHash: null,
      visibility: 'internal',
      coreDataTable: 'reclamations'
    })
    const ordinary = source('ordinary', {
      title: 'Guide métier',
      sheetName: 'Guide'
    })
    const csv = source('indicateurs', {
      originalName: 'indicateurs.csv',
      fileType: 'csv',
      title: 'Indicateurs',
      sheetName: null,
      headerRow: null,
      headerHash: null
    })
    const intake = source('intake-1', {
      originalName: 'intake:enquete_parc',
      fileType: 'intake',
      title: 'Enquête satisfaction',
      sheetName: null,
      headerRow: null,
      headerHash: null,
      visibility: 'restricted'
    })
    const buckets = buildKnowledgeBuckets(
      [core, intake, ordinary, csv],
      [
        {
          table: 'patrimoine',
          filename: 'core.patrimoine.csv',
          label: 'Patrimoine'
        },
        {
          table: 'reclamations',
          filename: 'core.reclamations.csv',
          label: 'Réclamations'
        }
      ]
    )

    expect(
      buckets.coreData.map(({ contract, source: item }) => [
        contract.table,
        item?.originalName ?? null
      ])
    ).toEqual([
      ['patrimoine', null],
      ['reclamations', 'core.reclamations.csv']
    ])
    expect(buckets.intakes.map((item) => [item.title, item.originalName])).toEqual([
      ['Enquête satisfaction', 'intake:enquete_parc']
    ])
    expect(buckets.other.map((item) => item.originalName)).toEqual([
      'indicateurs.csv',
      'ordinary.xlsx'
    ])
  })

  test('search filters only the other bucket', () => {
    const buckets = buildKnowledgeBuckets(
      [
        source('s1', {
          originalName: 'Carnet.xlsx',
          title: 'Guide',
          sheetName: 'Procédures'
        }),
        source('s2', {
          originalName: 'Carnet.xlsx',
          title: 'Contacts',
          sheetName: 'Contacts',
          visibility: 'public'
        })
      ],
      [
        {
          table: 'reclamations',
          filename: 'core.reclamations.csv',
          label: 'Réclamations'
        }
      ],
      'contacts'
    )

    expect(buckets.coreData).toHaveLength(1)
    expect(buckets.other.map((item) => item.sheetName)).toEqual(['Contacts'])
  })
})

describe('knowledge item state', () => {
  test('derives absent, unconfigured, and ready states', () => {
    const unconfiguredSheet = source('unconfigured', {
      headerRow: null,
      headerHash: null
    })
    expect(knowledgeItemState(null)).toBe('absent')
    expect(knowledgeItemState(unconfiguredSheet)).toBe('unconfigured')
    expect(knowledgeItemState(source('ready'))).toBe('ready')
  })
})

describe('knowledge list identity', () => {
  const ordinary = source('ordinary', {
    title: 'Suivi des indicateurs',
    sheetName: 'Indicateurs'
  })

  test('shows the encyclopedia title and uploaded filename for other sources', () => {
    expect(knowledgeRowTitle(ordinary)).toBe('Suivi des indicateurs')
    expect(knowledgeRowDescription(ordinary)).toBe('ordinary.xlsx')
  })

  test('keeps Core Data identity on the reserved filename and métier label', () => {
    expect(knowledgeRowTitle(null, { filename: 'core.reclamations.csv' })).toBe(
      'core.reclamations.csv'
    )
    expect(knowledgeRowDescription(null, { label: 'Réclamations' })).toBe('Réclamations')
  })

  test('shows the defined intake name as title and raw table name as description', () => {
    const intake = source('intake-1', {
      originalName: 'intake:enquete_parc',
      fileType: 'intake',
      title: 'Enquête satisfaction',
      sheetName: null,
      headerRow: null,
      headerHash: null
    })
    expect(knowledgeRowTitle(intake)).toBe('Enquête satisfaction')
    expect(knowledgeRowDescription(intake)).toBe('enquete_parc')
    expect(knowledgeFileKind('md')).toBe('document')
    expect(knowledgeFileKind('csv')).toBe('table')
  })
})
