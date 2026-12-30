import { Database } from 'bun:sqlite'
import { describe, expect, it } from 'bun:test'

import {
  getKnowledgeCatalogSnapshot,
  insertKnowledgeSource,
  listKnowledgeSources,
  updateKnowledgeSourceMetadata
} from '../../../utils/knowledge/knowledge-sources'
import { datastorePaths } from '../../../utils/paths'
import { withTestDatastore } from '../../helpers/with-test-datastore'

withTestDatastore('knowledge_catalog', { scope: 'each', init: 'migrate' })

describe('knowledge catalog', () => {
  it('stores a flat source with snake_case payload and default internal visibility', () => {
    const source = insertKnowledgeSource({
      originalName: 'Guide.md',
      fileType: 'md',
      sizeBytes: 42,
      title: 'Guide'
    })

    expect(source.visibility).toBe('internal')
    expect(listKnowledgeSources()).toEqual([source])
    const db = new Database(datastorePaths().database, { readonly: true })
    const document = JSON.parse(
      db.query<{ payload: string }, []>('SELECT payload FROM knowledge_records').get()!.payload
    )
    db.close()
    expect(document.original_name).toBe('Guide.md')
    expect(document.file_type).toBe('md')
    expect(document.title).toBe('Guide')
    expect(document.visibility).toBe('internal')
    expect(document.originalName).toBeUndefined()
  })

  it('fingerprints visibility changes and preserves contentHash on metadata patch', () => {
    const source = insertKnowledgeSource({
      originalName: 'Guide.md',
      fileType: 'md',
      sizeBytes: 42,
      contentHash: 'a'.repeat(64),
      title: 'Guide',
      visibility: 'internal'
    })
    const initialFingerprint = getKnowledgeCatalogSnapshot().fingerprint

    const updated = updateKnowledgeSourceMetadata(source.id, { visibility: 'public' })
    expect(updated?.visibility).toBe('public')
    expect(listKnowledgeSources()[0]?.contentHash).toBe('a'.repeat(64))
    expect(getKnowledgeCatalogSnapshot().fingerprint).not.toBe(initialFingerprint)
  })

  it('locks Core Data sources against visibility changes', () => {
    const core = insertKnowledgeSource({
      originalName: 'core.prestations_travaux.csv',
      fileType: 'csv',
      sizeBytes: 12,
      contentHash: 'e'.repeat(64),
      title: 'prestations_travaux',
      visibility: 'internal'
    })

    expect(() => updateKnowledgeSourceMetadata(core.id, { visibility: 'public' })).toThrow(
      'visibilité des tables Core Data'
    )
  })

  it('rejects global output collisions across sources regardless of visibility', () => {
    const first = insertKnowledgeSource({
      originalName: 'A.md',
      fileType: 'md',
      sizeBytes: 1,
      title: 'Guide CAF',
      visibility: 'public'
    })
    const second = insertKnowledgeSource({
      originalName: 'B.md',
      fileType: 'md',
      sizeBytes: 1,
      title: 'Autre',
      visibility: 'restricted'
    })

    expect(first.title).toBe('Guide CAF')
    expect(() => updateKnowledgeSourceMetadata(second.id, { title: 'Guide CÀF' })).toThrow(
      'Knowledge title already used'
    )
    expect(() =>
      insertKnowledgeSource({
        originalName: 'C.csv',
        fileType: 'csv',
        sizeBytes: 1,
        title: 'Guide CAF',
        visibility: 'internal'
      })
    ).toThrow('Knowledge title already used')
  })

  it('rejects reserved Core Data and system titles on ordinary sources', () => {
    const source = insertKnowledgeSource({
      originalName: 'A.xlsx',
      fileType: 'xlsx',
      sizeBytes: 1,
      title: 'Feuille',
      sheetName: 'Feuille',
      headerRow: 1,
      headerHash: 'a'.repeat(64)
    })

    expect(() => updateKnowledgeSourceMetadata(source.id, { title: 'Reclamations' })).toThrow(
      'Reserved Core Data title'
    )
    for (const reserved of [
      'activites',
      'documents',
      '_readme',
      '_build',
      '_sources',
      '_core_meta'
    ]) {
      expect(() =>
        insertKnowledgeSource({
          originalName: `${reserved}.md`,
          fileType: 'md',
          sizeBytes: 1,
          title: reserved
        })
      ).toThrow('Reserved knowledge title')
    }
  })

  it('rejects duplicate workbook sheet names case-insensitively', () => {
    insertKnowledgeSource({
      originalName: 'Workbook.xlsx',
      fileType: 'xlsx',
      sizeBytes: 1,
      title: 'Premier',
      sheetName: 'États',
      headerRow: 1,
      headerHash: 'a'.repeat(64)
    })
    expect(() =>
      insertKnowledgeSource({
        originalName: 'Workbook.xlsx',
        fileType: 'xlsx',
        sizeBytes: 1,
        title: 'Second',
        sheetName: 'états',
        headerRow: 1,
        headerHash: 'b'.repeat(64)
      })
    ).toThrow('Knowledge source already exists')
    expect(() =>
      insertKnowledgeSource({
        originalName: 'workbook.xlsx',
        fileType: 'xlsx',
        sizeBytes: 1,
        title: 'Troisième',
        sheetName: 'États',
        headerRow: 1,
        headerHash: 'c'.repeat(64)
      })
    ).toThrow(/UNIQUE/)
  })

  it('rejects a source document stored with camelCase keys or legacy profile_ids', () => {
    const now = new Date().toISOString()
    const db = new Database(datastorePaths().database)
    db.run(
      "INSERT INTO knowledge_records (id, kind, created_at, updated_at, payload) VALUES (?, 'source', ?, ?, ?)",
      [
        'legacy-doc',
        now,
        now,
        JSON.stringify({
          originalName: 'Guide.md',
          fileType: 'md',
          sizeBytes: 1,
          contentHash: null,
          title: 'Guide',
          profileIds: []
        })
      ]
    )
    db.close()

    expect(() => listKnowledgeSources()).toThrow()
  })

  it('rejects a non-object document at the write boundary', () => {
    expect(() => insertKnowledgeSource([] as never)).toThrow()
  })
})
