import {
  type KnowledgeBuild,
  type KnowledgeBuildDocument,
  KnowledgeBuildDocumentSchema,
  type KnowledgeBuildTrigger
} from './catalog-schema'
import {
  getRecord,
  type KnowledgeRecordRow,
  parseBuildRow,
  withKnowledgeDb,
  writeBuild
} from './catalog-store'
import { stringifyStoredBuildDocument } from './stored'

export function createKnowledgeBuild(
  trigger: KnowledgeBuildTrigger,
  requestedBy: string | null,
  ownerId = 'local',
  items: KnowledgeBuildDocument['items'] = []
): KnowledgeBuild {
  const now = new Date().toISOString()
  const document = KnowledgeBuildDocumentSchema.parse({
    status: 'queued',
    trigger,
    requestedBy,
    catalogFingerprint: null,
    startedAt: null,
    finishedAt: null,
    coreFingerprint: null,
    ownerId,
    heartbeatAt: now,
    items,
    diagnostics: []
  })
  const id = Bun.randomUUIDv7()
  return withKnowledgeDb((db) => {
    db.run(
      "INSERT INTO knowledge_records (id, kind, created_at, updated_at, payload) VALUES (?, 'build', ?, ?, ?)",
      [id, now, now, stringifyStoredBuildDocument(document)]
    )
    return { id, ...document, createdAt: now, updatedAt: now }
  })
}

export function getKnowledgeBuild(id: string): KnowledgeBuild | null {
  return withKnowledgeDb((db) => {
    const row = getRecord(db, id, 'build')
    return row ? parseBuildRow(row) : null
  })
}

export function getActiveKnowledgeBuild(): KnowledgeBuild | null {
  return withKnowledgeDb((db) => {
    const row = db
      .query<KnowledgeRecordRow, []>(
        `SELECT id, kind, payload, created_at, updated_at
         FROM knowledge_records
         WHERE kind = 'build'
           AND json_extract(payload, '$.status') IN ('queued', 'running')
         LIMIT 1`
      )
      .get()
    return row ? parseBuildRow(row) : null
  })
}

export function updateKnowledgeBuild(
  id: string,
  update: Partial<KnowledgeBuildDocument>
): KnowledgeBuild | null {
  return withKnowledgeDb((db) =>
    db
      .transaction(() => {
        const row = getRecord(db, id, 'build')
        if (!row) return null
        return writeBuild(db, parseBuildRow(row), update)
      })
      .immediate()
  )
}

export function completeKnowledgeBuild(
  id: string,
  update: Pick<
    KnowledgeBuildDocument,
    'catalogFingerprint' | 'diagnostics' | 'items' | 'coreFingerprint'
  >
): KnowledgeBuild | null {
  return withKnowledgeDb((db) =>
    db
      .transaction(() => {
        const row = getRecord(db, id, 'build')
        if (!row) return null
        const current = parseBuildRow(row)
        return writeBuild(db, current, {
          status: 'succeeded',
          finishedAt: new Date().toISOString(),
          heartbeatAt: new Date().toISOString(),
          ...update
        })
      })
      .immediate()
  )
}

export function listKnowledgeBuilds(): KnowledgeBuild[] {
  return withKnowledgeDb((db) =>
    db
      .query<KnowledgeRecordRow, []>(
        "SELECT id, kind, payload, created_at, updated_at FROM knowledge_records WHERE kind = 'build' ORDER BY created_at DESC"
      )
      .all()
      .map(parseBuildRow)
  )
}

export function purgeOldKnowledgeBuilds(now = new Date()): number {
  const cutoff = new Date(now.getTime() - 30 * 24 * 60 * 60 * 1000).toISOString()
  return withKnowledgeDb((db) => {
    return db.run(
      `DELETE FROM knowledge_records
       WHERE kind = 'build'
         AND created_at < ?
         AND json_extract(payload, '$.status') IN ('succeeded', 'failed')`,
      [cutoff]
    ).changes
  })
}

export function failInterruptedKnowledgeBuilds(
  staleBefore = new Date(Date.now() - 5 * 60 * 1000)
): number {
  const now = new Date().toISOString()
  const cutoff = staleBefore.toISOString()
  return withKnowledgeDb((db) => {
    const rows = db
      .query<KnowledgeRecordRow, []>(
        `SELECT id, kind, payload, created_at, updated_at
         FROM knowledge_records
         WHERE kind = 'build'
           AND json_extract(payload, '$.status') IN ('queued', 'running')`
      )
      .all()
      .filter((row) => parseBuildRow(row).heartbeatAt < cutoff)
    db.transaction(() => {
      for (const row of rows) {
        const current = parseBuildRow(row)
        writeBuild(db, current, {
          status: 'failed',
          finishedAt: now,
          heartbeatAt: now,
          diagnostics: [
            ...current.diagnostics,
            {
              level: 'error',
              code: 'interrupted',
              message: 'La reconstruction a été interrompue.',
              subject: null
            }
          ]
        })
      }
    }).immediate()
    return rows.length
  })
}
