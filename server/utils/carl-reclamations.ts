import { Database } from 'bun:sqlite'

import { FIELDS, type Mention } from './carl'
import { openDatastore } from './datastore-db'
import { migrate_datastore } from './migrations'
import { datastorePaths } from './paths'

const BATCH = 100

export class CarlReclamationsError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'CarlReclamationsError'
  }
}

type Classify = (text: string) => Promise<Mention>
type MissingRow = { id_reclamation: string; message_initial: string | null }
type FreshQualification = { id: string; mention: Mention }

const tableExists = (db: Database, name: string): boolean =>
  db
    .query<{ n: number }, [string]>(
      "SELECT COUNT(*) AS n FROM sqlite_master WHERE type = 'table' AND name = ?"
    )
    .get(name)?.n === 1

const tableColumns = (db: Database, name: string): Set<string> =>
  new Set(
    db
      .query<{ name: string }, []>(`PRAGMA table_info("${name}")`)
      .all()
      .map((row) => row.name)
  )

/**
 * Delta-only CARL qualification: reads only `reclamations` absent from `carl_qualifications`,
 * classifies them in batches, and inserts into `carl_qualifications` without rewriting `reclamations`.
 */
export const qualifyMissingReclamations = async (classifyText?: Classify): Promise<number> => {
  await migrate_datastore(datastorePaths().database)
  const db = openDatastore()
  try {
    if (!tableExists(db, 'reclamations')) return 0
    const cols = tableColumns(db, 'reclamations')
    for (const required of ['id_reclamation', 'message_initial'] as const) {
      if (!cols.has(required)) {
        throw new CarlReclamationsError(`La colonne ${required} est absente.`)
      }
    }

    const total =
      db.query<{ n: number }, []>('SELECT COUNT(*) AS n FROM reclamations').get()?.n ?? 0
    const missing = db
      .query<MissingRow, []>(
        `SELECT r.id_reclamation, r.message_initial
         FROM reclamations r
         LEFT JOIN carl_qualifications q ON q.id_reclamation = r.id_reclamation
         WHERE q.id_reclamation IS NULL
           AND r.id_reclamation IS NOT NULL
           AND TRIM(r.id_reclamation) != ''`
      )
      .all()

    if (missing.length === 0) {
      console.info(`CARL réclamations : ${total}/${total} déjà qualifiées`)
      return 0
    }

    console.info(`CARL réclamations : ${total} au total, ${missing.length} à qualifier`)
    const session = classifyText ? null : await import('./carl-session')
    const insert = db.prepare(
      `INSERT OR REPLACE INTO carl_qualifications (
         id_reclamation, ${FIELDS.join(', ')}
       ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
    )
    const commit = db.transaction((batch: readonly FreshQualification[]) => {
      for (const item of batch) {
        insert.run(
          item.id,
          item.mention.domaine,
          item.mention.sous_domaine,
          item.mention.motif,
          item.mention.integrite_physique,
          item.mention.lieu,
          item.mention.obligation_reglementaire,
          item.mention.ton
        )
      }
    })

    const pending: FreshQualification[] = []
    let qualified = 0
    const started = performance.now()
    const flush = () => {
      if (pending.length === 0) return
      commit(pending)
      qualified += pending.length
      pending.length = 0
      console.info(`CARL réclamations : ${qualified}/${missing.length} qualifiées`)
    }

    try {
      if (classifyText) {
        for (const row of missing) {
          pending.push({
            id: row.id_reclamation,
            mention: await classifyText(row.message_initial ?? '')
          })
          if (pending.length === BATCH) flush()
        }
        flush()
      } else {
        for (let offset = 0; offset < missing.length; offset += BATCH) {
          const chunk = missing.slice(offset, offset + BATCH)
          const batchMentions = await session!.classifyBatch(
            chunk.map((row) => row.message_initial ?? '')
          )
          for (let i = 0; i < chunk.length; i++) {
            pending.push({ id: chunk[i]!.id_reclamation, mention: batchMentions[i]! })
          }
          flush()
        }
      }
    } finally {
      insert.finalize()
    }

    const seconds = Math.round((performance.now() - started) / 1000)
    console.info(
      `CARL réclamations : ${missing.length}/${missing.length} qualifiées en ${seconds}s`
    )
    return missing.length
  } finally {
    db.close()
  }
}
