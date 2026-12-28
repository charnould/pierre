import { Database } from 'bun:sqlite'
import { describe, expect, it } from 'bun:test'

import { isKnowledgeSourceAssigned } from '../../../../shared/knowledge'
import { knowledgeProjections } from '../../../utils/knowledge/catalog-rules'
import {
  completeKnowledgeBuild,
  createKnowledgeBuild,
  failInterruptedKnowledgeBuilds,
  getKnowledgeBuild,
  listKnowledgeBuilds,
  purgeOldKnowledgeBuilds
} from '../../../utils/knowledge/knowledge-builds'
import {
  getKnowledgeCatalogSnapshot,
  insertKnowledgeSource,
  listKnowledgeSources,
  setKnowledgeProfileSources,
  updateKnowledgeSourceMetadata
} from '../../../utils/knowledge/knowledge-sources'
import { datastorePaths } from '../../../utils/paths'
import { withTestDatastore } from '../../helpers/with-test-datastore'

withTestDatastore('knowledge_catalog', { scope: 'each', init: 'migrate' })

describe('knowledge catalog', () => {
  it('stores an unassigned flat source as a strict JSON document', () => {
    const source = insertKnowledgeSource({
      originalName: 'Guide.md',
      fileType: 'md',
      sizeBytes: 42,
      title: 'Guide',
      profileIds: []
    })

    expect(listKnowledgeSources()).toEqual([source])
    const db = new Database(datastorePaths().database, { readonly: true })
    const document = JSON.parse(
      db.query<{ payload: string }, []>('SELECT payload FROM knowledge_records').get()!.payload
    )
    db.close()
    expect(document.original_name).toBe('Guide.md')
    expect(document.file_type).toBe('md')
    expect(document.title).toBe('Guide')
    expect(document.originalName).toBeUndefined()
  })

  it('fingerprints only assigned build inputs and preserves the file hash on patch', () => {
    const initialFingerprint = getKnowledgeCatalogSnapshot().fingerprint
    const source = insertKnowledgeSource({
      originalName: 'Guide.md',
      fileType: 'md',
      sizeBytes: 42,
      contentHash: 'a'.repeat(64),
      title: 'Guide',
      profileIds: []
    })

    expect(getKnowledgeCatalogSnapshot().fingerprint).toBe(initialFingerprint)

    const assigned = setKnowledgeProfileSources('default', [source.id], new Set(['default']))
    expect(assigned.changed).toBe(true)
    expect(listKnowledgeSources()[0]?.contentHash).toBe('a'.repeat(64))
    expect(getKnowledgeCatalogSnapshot().fingerprint).not.toBe(initialFingerprint)
  })

  it('fingerprints unassigned Core Data sources', () => {
    const initialFingerprint = getKnowledgeCatalogSnapshot().fingerprint
    insertKnowledgeSource({
      originalName: 'core.prestations_travaux.csv',
      fileType: 'csv',
      sizeBytes: 12,
      contentHash: 'e'.repeat(64),
      title: 'prestations_travaux',
      profileIds: []
    })

    expect(getKnowledgeCatalogSnapshot().fingerprint).not.toBe(initialFingerprint)
  })

  it('persists the fingerprint of the snapshot supplied by the completed build', () => {
    const build = createKnowledgeBuild('manual', null)

    expect(
      completeKnowledgeBuild(build.id, {
        catalogFingerprint: 'built-snapshot',
        diagnostics: [],
        items: [],
        coreFingerprint: null
      })?.catalogFingerprint
    ).toBe('built-snapshot')
    expect(getKnowledgeBuild(build.id)?.catalogFingerprint).toBe('built-snapshot')
  })

  it('rejects output collisions within a profile', () => {
    const first = insertKnowledgeSource({
      originalName: 'A.md',
      fileType: 'md',
      sizeBytes: 1,
      title: 'A',
      profileIds: []
    })
    const second = insertKnowledgeSource({
      originalName: 'B.md',
      fileType: 'md',
      sizeBytes: 1,
      title: 'B',
      profileIds: []
    })
    const profiles = new Set(['default'])

    updateKnowledgeSourceMetadata(first.id, { title: 'Guide CAF' }, profiles)
    updateKnowledgeSourceMetadata(second.id, { title: 'Guide CÀF' }, profiles)

    expect(() => setKnowledgeProfileSources('default', [first.id, second.id], profiles)).toThrow(
      'Knowledge title already used'
    )
  })

  it('rejects a reserved Core Data title on an ordinary source', () => {
    const source = insertKnowledgeSource({
      originalName: 'A.xlsx',
      fileType: 'xlsx',
      sizeBytes: 1,
      title: 'Feuille',
      sheetName: 'Feuille',
      headerRow: 1,
      headerHash: 'a'.repeat(64),
      profileIds: []
    })

    expect(() =>
      updateKnowledgeSourceMetadata(source.id, { title: 'Reclamations' }, new Set(['default']))
    ).toThrow('Reserved Core Data title')
  })

  it('rejects duplicate workbook sheet names case-insensitively', () => {
    insertKnowledgeSource({
      originalName: 'Workbook.xlsx',
      fileType: 'xlsx',
      sizeBytes: 1,
      title: 'Premier',
      sheetName: 'États',
      headerRow: 1,
      headerHash: 'a'.repeat(64),
      profileIds: []
    })
    expect(() =>
      insertKnowledgeSource({
        originalName: 'Workbook.xlsx',
        fileType: 'xlsx',
        sizeBytes: 1,
        title: 'Second',
        sheetName: 'états',
        headerRow: 1,
        headerHash: 'b'.repeat(64),
        profileIds: []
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
        headerHash: 'c'.repeat(64),
        profileIds: []
      })
    ).toThrow(/UNIQUE/)
  })

  it('marks interrupted builds as failed', () => {
    createKnowledgeBuild('startup', null)

    expect(failInterruptedKnowledgeBuilds(new Date(Date.now() + 1000))).toBe(1)
    expect(listKnowledgeBuilds()[0]).toMatchObject({
      status: 'failed',
      diagnostics: [{ code: 'interrupted' }]
    })
  })

  it('allows only one active build lease', () => {
    createKnowledgeBuild('manual', null, 'process-a')
    expect(() => createKnowledgeBuild('cron', null, 'process-b')).toThrow()
  })

  it('purges terminal builds older than 30 days', () => {
    const build = createKnowledgeBuild('manual', 'admin@example.org')
    const db = new Database(datastorePaths().database)
    db.run(
      `UPDATE knowledge_records
       SET created_at = ?, payload = json_set(payload, '$.status', 'succeeded', '$.finished_at', ?)
       WHERE id = ?`,
      ['2020-01-01T00:00:00.000Z', '2020-01-01T00:00:01.000Z', build.id]
    )
    db.close()

    expect(purgeOldKnowledgeBuilds()).toBe(1)
    expect(listKnowledgeBuilds()).toEqual([])
  })

  it('rejects a source document stored with camelCase keys', () => {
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
          origin: 'ui',
          title: 'Guide',
          profileIds: []
        })
      ]
    )
    db.close()

    expect(() => listKnowledgeSources()).toThrow()
  })

  it('projects assigned profiles into known databases and enforces collisions across skills', () => {
    const known = ['default', 'about', 'report', 'replies', 'repayment']
    expect(isKnowledgeSourceAssigned({ profileIds: ['about'] })).toBe(true)

    const first = insertKnowledgeSource({
      originalName: 'A.md',
      fileType: 'md',
      sizeBytes: 1,
      title: 'A',
      profileIds: []
    })
    const second = insertKnowledgeSource({
      originalName: 'B.md',
      fileType: 'md',
      sizeBytes: 1,
      title: 'B',
      profileIds: []
    })
    const profiles = new Set(known)
    updateKnowledgeSourceMetadata(first.id, { title: 'Guide CAF' }, profiles)
    setKnowledgeProfileSources('about', [first.id], profiles)
    setKnowledgeProfileSources('repayment', [first.id], profiles)
    updateKnowledgeSourceMetadata(second.id, { title: 'Guide CÀF' }, profiles)
    expect(() => setKnowledgeProfileSources('about', [first.id, second.id], profiles)).toThrow(
      'Knowledge title already used'
    )
    expect(() =>
      insertKnowledgeSource(
        {
          originalName: 'C.md',
          fileType: 'md',
          sizeBytes: 1,
          title: 'Guide CAF',
          profileIds: ['about']
        },
        profiles
      )
    ).toThrow('Knowledge title already used')

    const snapshot = getKnowledgeCatalogSnapshot()
    expect(knowledgeProjections(snapshot, known).map((entry) => entry.access)).toEqual([
      'about',
      'repayment'
    ])
    expect(
      knowledgeProjections(
        {
          ...snapshot,
          sources: snapshot.sources.map((source) => ({
            ...source,
            profileIds: ['retired-profile']
          }))
        },
        known
      )
    ).toEqual([])
  })

  it('rejects a non-object document at the write boundary', () => {
    expect(() => insertKnowledgeSource([] as never)).toThrow()
  })
})
