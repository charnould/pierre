import { Database } from 'bun:sqlite'
import { describe, expect, it } from 'bun:test'

import { emptyBulkOperationDefinition } from '../../../../../shared/bulk-operations'
import { getActivityByIdempotencyKey } from '../../../../utils/activities/rows'
import {
  aggregateBulkRunWithDb,
  getBulkReport,
  listBulkReports
} from '../../../../utils/bulk/reports'
import {
  drainBulkJobs,
  setBulkClockForTests,
  stopBulkScheduler
} from '../../../../utils/bulk/scheduler/queue'
import { setBulkTransportForTests } from '../../../../utils/bulk/scheduler/transport'
import { executeBulkOperation } from '../../../../utils/bulk/send'
import {
  createBulkOperation,
  deleteBulkOperation,
  getBulkOperation,
  updateBulkOperation
} from '../../../../utils/bulk/store'
import { insertContactIfAbsent } from '../../../../utils/contacts'
import { updateStatus } from '../../../../utils/delivery-status'
import { withTestDatastore } from '../../../helpers/with-test-datastore'
import { seedInstanceSetup } from '../../../seed-setup'

let now = new Date(Date.now() - 60_000)
const paths = withTestDatastore('bulk_reports', {
  scope: 'each',
  afterInit: async () => {
    now = new Date(Date.now() - 60_000)
    setBulkClockForTests({ now: () => now })
    await seedInstanceSetup()
  },
  beforeCleanup: () => {
    stopBulkScheduler()
    setBulkTransportForTests(null)
    setBulkClockForTests(null)
  }
})
const DB_PATH = paths.database

async function drainAll(): Promise<void> {
  for (let index = 0; index < 8; index += 1) {
    now = new Date(now.getTime() + 60_000)
    await drainBulkJobs()
    stopBulkScheduler()
  }
}

function operation(reportsToKeep = 10) {
  return createBulkOperation('alice', {
    name: 'Rapports',
    reportsToKeep,
    definition: {
      ...emptyBulkOperationDefinition(),
      bucketId: 'Amiable',
      delivery: {
        kind: 'fallback',
        steps: [
          {
            medium: 'email',
            subject: 'Relance',
            body: 'Bonjour',
            placeholderBindings: {},
            action: 'Relancer'
          }
        ]
      }
    }
  })
}

function seed(withRows: boolean): void {
  const db = new Database(DB_PATH)
  db.run(`
    CREATE TABLE ecritures_locataires (
      id_bail TEXT,
      id_client TEXT,
      variation_dette_ttc_en_euros REAL,
      exigible_le TEXT
    )
  `)
  db.run(`
    CREATE TABLE baux (
      id_bail TEXT,
      id_client TEXT,
      emails_titulaires TEXT,
      telephones_titulaires TEXT
    )
  `)
  if (withRows) {
    db.run(
      `INSERT INTO ecritures_locataires VALUES
       ('LOC-OK', 'CLI-1', 40, '2026-01-01'),
       ('LOC-NONE', 'CLI-2', 30, '2026-01-01')`
    )
    db.run(
      `INSERT INTO lease_balances VALUES
       ('LOC-OK', 4000),
       ('LOC-NONE', 3000)`
    )
    db.run(
      `INSERT INTO baux VALUES
       ('LOC-OK', 'CLI-1', 'ok@example.org', NULL),
       ('LOC-NONE', 'CLI-2', NULL, NULL)`
    )
    insertContactIfAbsent(db, 'ok@example.org', 'ok')
  }
  db.close()
}

describe('bulk reports', () => {
  it('conserve un rapport vide terminal sans item', async () => {
    seed(false)
    const bulk = operation()
    const result = await executeBulkOperation('alice@example.org', bulk.id, {
      mode: 'send',
      clientCommandId: 'empty'
    })
    const reports = listBulkReports(bulk.id)
    expect(reports).toHaveLength(1)
    expect(reports[0]?.report.status).toBe('ok')
    expect(reports[0]?.report.counts).toEqual({
      total: 0,
      inProgress: 0,
      ok: 0,
      ko: 0
    })
    expect(reports[0]?.items).toEqual([])
    expect(getBulkReport(bulk.id, result.executionId)?.items).toEqual([])
  })

  it('agrège un rapport mixte et expose tous ses items', async () => {
    seed(true)
    const bulk = operation()
    setBulkTransportForTests(async () => 'accepted')
    const result = await executeBulkOperation('alice@example.org', bulk.id, {
      mode: 'send',
      clientCommandId: 'mixed'
    })
    stopBulkScheduler()
    await drainAll()
    const detail = getBulkReport(bulk.id, result.executionId)
    expect(detail?.report.status).toBe('partial')
    expect(detail?.report.counts).toEqual({
      total: 2,
      inProgress: 0,
      ok: 1,
      ko: 1
    })
    expect(detail?.items).toHaveLength(2)
    expect(detail?.items.every((item) => item.runAt === null)).toBe(true)
    const listed = listBulkReports(bulk.id)
    expect(listed).toHaveLength(1)
    expect(listed[0]?.items).toHaveLength(2)
    expect(listed[0]?.report.executionId).toBe(result.executionId)
  })

  it('retourne tous les items sans limite fonctionnelle', async () => {
    seed(false)
    const bulk = operation()
    const result = await executeBulkOperation('alice@example.org', bulk.id, {
      mode: 'send',
      clientCommandId: 'large-report'
    })
    const db = new Database(DB_PATH)
    db.run(
      `WITH RECURSIVE ids(n) AS (
         SELECT 1 UNION ALL SELECT n + 1 FROM ids WHERE n < 2501
       )
       INSERT INTO bulk_jobs (
         id, bulk_operation_id, execution_id, item_id, source, mode,
         report_status, outcome, completed_at, run_at, payload
       )
       SELECT 'item-' || n, ?, ?, 'LOC-' || n, 'ecritures_locataires',
              'apply_without_send', 'ok',
              json_object('code', 'applied', 'activity_id', n, 'created', json('true')),
              '2026-08-28T12:00:00Z', NULL,
              '{"kind":"fallback","row":{"id_bail":"LOC","id_client":null,"nom":null,"email":null,"telephone":null,"adresse":null,"gestionnaire":null,"values":{},"status":"eligible","route":null,"skipped_steps":[]},"stage":"attempt","step_index":0}'
       FROM ids`,
      [bulk.id, result.executionId]
    )
    aggregateBulkRunWithDb(db, result.executionId, '2026-08-28T12:00:00Z')
    db.close()
    const detail = getBulkReport(bulk.id, result.executionId)
    expect(detail?.items).toHaveLength(2501)
    expect(detail?.report.counts.ok).toBe(2501)
  })

  it('conserve les runs append-only et rejoue durablement une clé idempotente', async () => {
    seed(true)
    const bulk = operation(2)
    const first = await executeBulkOperation('alice@example.org', bulk.id, {
      mode: 'apply_without_send',
      clientCommandId: 'first'
    })
    const second = await executeBulkOperation('alice@example.org', bulk.id, {
      mode: 'apply_without_send',
      clientCommandId: 'second'
    })
    const third = await executeBulkOperation('alice@example.org', bulk.id, {
      mode: 'apply_without_send',
      clientCommandId: 'third'
    })
    expect(listBulkReports(bulk.id).map((detail) => detail.report.executionId)).toEqual(
      [first.executionId, second.executionId, third.executionId].toSorted().toReversed()
    )
    expect(getBulkReport(bulk.id, first.executionId)).not.toBeNull()
    const db = new Database(DB_PATH, { readonly: true })
    expect(
      db
        .query<{ n: number }, [string]>(
          'SELECT COUNT(*) AS n FROM bulk_jobs WHERE execution_id = ?'
        )
        .get(first.executionId)?.n
    ).toBe(0)
    db.close()

    const replay = await executeBulkOperation('alice@example.org', bulk.id, {
      mode: 'apply_without_send',
      clientCommandId: 'first'
    })
    expect(replay.executionId).toBe(first.executionId)
    expect(listBulkReports(bulk.id)).toHaveLength(3)
  })

  it('ne supprime pas le journal après réduction de rétention', async () => {
    seed(true)
    const bulk = operation(3)
    const inProgress = await executeBulkOperation('alice@example.org', bulk.id, {
      mode: 'send',
      clientCommandId: 'in-progress'
    })
    stopBulkScheduler()
    await executeBulkOperation('alice@example.org', bulk.id, {
      mode: 'apply_without_send',
      clientCommandId: 'done-1'
    })
    await executeBulkOperation('alice@example.org', bulk.id, {
      mode: 'apply_without_send',
      clientCommandId: 'done-2'
    })
    updateBulkOperation(bulk.id, 'alice', { reportsToKeep: 1 })
    const reports = listBulkReports(bulk.id)
    expect(reports.filter((detail) => detail.report.status !== 'in_progress')).toHaveLength(2)
    expect(
      reports.find((detail) => detail.report.executionId === inProgress.executionId)?.report.status
    ).toBe('in_progress')
  })

  it('supprime transactionnellement rapports et travaux mais conserve les activités visibles', async () => {
    seed(true)
    const bulk = operation()
    setBulkTransportForTests(async () => 'accepted')
    const result = await executeBulkOperation('alice@example.org', bulk.id, {
      mode: 'send',
      clientCommandId: 'delete'
    })
    stopBulkScheduler()
    const queuedKey = `bulk:${result.executionId}:recipient:LOC-OK:attempt:0`
    let queued: ReturnType<typeof getActivityByIdempotencyKey> = null
    for (let attempt = 0; attempt < 5 && !queued; attempt += 1) {
      now = new Date(Date.now() + 1_000)
      await drainBulkJobs()
      stopBulkScheduler()
      queued = getActivityByIdempotencyKey(queuedKey)
    }
    expect(queued).not.toBeNull()
    if (!queued) throw new Error('Bulk attempt was not queued')
    updateStatus({
      activity_id: queued.id,
      type: 'email',
      statut: 'sent',
      occurred_at: new Date(Date.now() + 60_000).toISOString()
    })

    deleteBulkOperation(bulk.id)

    expect(getBulkOperation(bulk.id)).toBeNull()
    const db = new Database(DB_PATH, { readonly: true })
    expect(db.query<{ n: number }, []>('SELECT COUNT(*) AS n FROM bulk_jobs').get()?.n).toBe(0)
    expect(
      db
        .query<{ n: number }, []>(`SELECT COUNT(*) AS n FROM activites WHERE type = 'campagne'`)
        .get()?.n
    ).toBe(1)
    const queuedRow = db
      .query<{ type: string; statut: string; details: string }, [number]>(
        'SELECT type, statut, details FROM activites WHERE id_activite = ?'
      )
      .get(queued.id)
    db.close()
    expect(queuedRow?.type).toBe('message_sortant')
    expect(queuedRow?.statut).toBe('echoue')
    const details = JSON.parse(queuedRow!.details) as {
      motif_echec?: string
      historique_statuts?: Array<{ statut: string }>
    }
    expect(details.motif_echec).toBe('Opération bulk supprimée')
    expect(details.historique_statuts?.map((entry) => entry.statut)).toEqual([
      'soumis',
      'envoye',
      'echoue'
    ])
  })
})
