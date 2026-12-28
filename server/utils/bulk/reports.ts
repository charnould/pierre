import { Database } from 'bun:sqlite'

import { activityTimestamp, type CampaignStatus } from '../../../shared/activities'
import type {
  BulkExecutionMode,
  BulkItemReportStatus,
  BulkJobPayload,
  BulkOutcome,
  BulkReportCounts,
  BulkReportDetail,
  BulkReportItem,
  BulkReportSummary,
  BulkRunReportStatus,
  BulkSource
} from '../../../shared/bulk-operations'
import { type ActiviteDbRow, parseDetails } from '../activities/rows'
import { readDatastore } from '../datastore-db'
import {
  parseStoredOutcome,
  parseStoredPayload,
  storedOutcome,
  stringifyStoredPayload
} from './stored-job'

type ItemRow = {
  id: string
  execution_id: string
  item_id: string
  source: BulkSource
  mode: BulkExecutionMode
  report_status: BulkItemReportStatus
  outcome: string | null
  activity_id: number | null
  completed_at: string | null
  run_at: string | null
  attempts: number
  last_error: string | null
  payload: string
}

function campaignToReportStatus(status: string | null): BulkRunReportStatus {
  if (status === 'reussi') return 'ok'
  if (status === 'partiel') return 'partial'
  if (status === 'echoue') return 'ko'
  return 'in_progress'
}

function reportToCampaignStatus(status: BulkRunReportStatus): CampaignStatus {
  if (status === 'ok') return 'reussi'
  if (status === 'partial') return 'partiel'
  if (status === 'ko') return 'echoue'
  return 'en_cours'
}

function parseRun(row: ActiviteDbRow, items: BulkReportItem[] = []): BulkReportSummary {
  const details = parseDetails('campagne', row.details)
  const executionId = row.reference_fournisseur ?? ''
  const counts: BulkReportCounts = { total: 0, inProgress: 0, ok: 0, ko: 0 }
  for (const item of items) {
    counts[item.reportStatus === 'in_progress' ? 'inProgress' : item.reportStatus] += 1
    counts.total += 1
  }

  let status: BulkRunReportStatus
  let reportCounts = counts
  let completedAt: string | null

  if (items.length > 0) {
    status =
      counts.inProgress > 0
        ? 'in_progress'
        : counts.ok === counts.total
          ? 'ok'
          : counts.ko === counts.total
            ? 'ko'
            : 'partial'
    completedAt =
      status === 'in_progress'
        ? null
        : (items
            .map((item) => item.completedAt)
            .filter((value): value is string => value !== null)
            .toSorted()
            .at(-1) ?? row.modifie_le)
  } else if (row.statut && row.statut !== 'en_cours') {
    status = campaignToReportStatus(row.statut)
    const ok = details.totaux.reussis ?? 0
    const ko = details.totaux.echecs ?? 0
    reportCounts = { total: ok + ko, inProgress: 0, ok, ko }
    completedAt = row.modifie_le
  } else if (details.totaux.total === 0) {
    status = 'ok'
    completedAt = row.date_heure
  } else {
    throw new Error(`Bulk run ${executionId} has no jobs or stored summary`)
  }

  return {
    bulkOperationId: row.id_dossier,
    executionId,
    source: details.source as BulkSource,
    mode: details.mode === 'envoi' ? 'send' : 'apply_without_send',
    status,
    counts: reportCounts,
    confirmedAt: row.date_heure,
    completedAt,
    actor: row.auteur,
    result: {
      executionId,
      totals: {
        total: details.totaux.total,
        queued: details.totaux.en_file ?? 0,
        noUsableRoute: details.totaux.sans_canal ?? 0,
        applied: details.totaux.appliques ?? 0
      }
    }
  }
}

function parseItem(row: ItemRow): BulkReportItem {
  return {
    id: row.id,
    executionId: row.execution_id,
    itemId: row.item_id,
    source: row.source,
    mode: row.mode,
    reportStatus: row.report_status,
    outcome: row.outcome ? parseStoredOutcome(JSON.parse(row.outcome)) : null,
    currentActivityId: row.activity_id,
    completedAt: row.completed_at,
    runAt: row.run_at,
    attempts: row.attempts,
    lastError: row.last_error,
    payload: parseStoredPayload(JSON.parse(row.payload))
  }
}

function itemsForExecution(db: Database, executionId: string): BulkReportItem[] {
  return db
    .query<ItemRow, [string]>(
      `SELECT id, execution_id, item_id, source, mode, report_status, outcome,
              activity_id, completed_at, run_at, attempts, last_error, payload
       FROM bulk_jobs
       WHERE execution_id = ?
       ORDER BY item_id`
    )
    .all(executionId)
    .map(parseItem)
}

function itemsForExecutions(
  db: Database,
  executionIds: readonly string[]
): Map<string, BulkReportItem[]> {
  const byExecution = new Map<string, BulkReportItem[]>()
  if (executionIds.length === 0) return byExecution
  const chunkSize = 500
  for (let offset = 0; offset < executionIds.length; offset += chunkSize) {
    const chunk = executionIds.slice(offset, offset + chunkSize)
    const placeholders = chunk.map(() => '?').join(', ')
    const rows = db
      .query<ItemRow, string[]>(
        `SELECT id, execution_id, item_id, source, mode, report_status, outcome,
                activity_id, completed_at, run_at, attempts, last_error, payload
         FROM bulk_jobs
         WHERE execution_id IN (${placeholders})
         ORDER BY item_id`
      )
      .all(...chunk)
    for (const row of rows) {
      const list = byExecution.get(row.execution_id)
      const parsed = parseItem(row)
      if (list) list.push(parsed)
      else byExecution.set(row.execution_id, [parsed])
    }
  }
  return byExecution
}

function getBulkReportWithDb(
  db: Database,
  bulkOperationId: string,
  executionId: string
): BulkReportDetail | null {
  const run = db
    .query<ActiviteDbRow, [string, string]>(
      `SELECT * FROM activites
       WHERE module = 'campagnes' AND type = 'campagne' AND id_dossier = ? AND reference_fournisseur = ?
       LIMIT 1`
    )
    .get(bulkOperationId, executionId)
  if (!run) return null
  const items = itemsForExecution(db, executionId)
  return { report: parseRun(run, items), items }
}

export function getBulkReport(
  bulkOperationId: string,
  executionId: string
): BulkReportDetail | null {
  const { db } = readDatastore()
  return getBulkReportWithDb(db, bulkOperationId, executionId)
}

export function listBulkReports(bulkOperationId: string): BulkReportDetail[] {
  const { db } = readDatastore()
  const runs = db
    .query<ActiviteDbRow, [string]>(
      `SELECT * FROM activites
       WHERE module = 'campagnes' AND type = 'campagne' AND id_dossier = ?
       ORDER BY date_heure DESC, id_activite DESC`
    )
    .all(bulkOperationId)
  const executionIds = runs
    .map((run) => run.reference_fournisseur)
    .filter((id): id is string => Boolean(id))
  const byExecution = itemsForExecutions(db, executionIds)
  return runs.map((run) => {
    const items = byExecution.get(run.reference_fournisseur ?? '') ?? []
    return { report: parseRun(run, items), items }
  })
}

export function purgeCompletedRunsWithDb(
  db: Database,
  bulkOperationId: string,
  reportsToKeep: number
): string[] {
  const purged = db
    .query<{ reference_fournisseur: string }, [string, number]>(
      `SELECT reference_fournisseur
       FROM activites
       WHERE module = 'campagnes'
         AND type = 'campagne'
         AND id_dossier = ?
         AND statut IN ('reussi', 'partiel', 'echoue')
         AND reference_fournisseur IS NOT NULL
       ORDER BY date_heure DESC, id_activite DESC
       LIMIT -1 OFFSET ?`
    )
    .all(bulkOperationId, reportsToKeep)
    .map((row) => row.reference_fournisseur)
  for (const executionId of purged) {
    db.run('DELETE FROM bulk_jobs WHERE execution_id = ?', [executionId])
  }
  return purged
}

function buildRunSummary(
  row: ActiviteDbRow,
  counts: BulkReportCounts,
  status: BulkRunReportStatus,
  maxCompletedAt: string | null
): BulkReportSummary {
  const details = parseDetails('campagne', row.details)
  const executionId = row.reference_fournisseur ?? ''
  const completedAt =
    status === 'in_progress'
      ? null
      : counts.total > 0
        ? (maxCompletedAt ?? row.modifie_le)
        : row.date_heure
  return {
    bulkOperationId: row.id_dossier,
    executionId,
    source: details.source as BulkSource,
    mode: details.mode === 'envoi' ? 'send' : 'apply_without_send',
    status,
    counts,
    confirmedAt: row.date_heure,
    completedAt,
    actor: row.auteur,
    result: {
      executionId,
      totals: {
        total: details.totaux.total,
        queued: details.totaux.en_file ?? 0,
        noUsableRoute: details.totaux.sans_canal ?? 0,
        applied: details.totaux.appliques ?? 0
      }
    }
  }
}

export function aggregateBulkRunWithDb(
  db: Database,
  executionId: string,
  terminalizedAt = activityTimestamp()
): BulkReportSummary | null {
  const run = db
    .query<ActiviteDbRow, [string]>(
      `SELECT * FROM activites
       WHERE module = 'campagnes' AND type = 'campagne' AND reference_fournisseur = ?
       LIMIT 1`
    )
    .get(executionId)
  if (!run) return null

  const rows = db
    .query<
      {
        report_status: BulkItemReportStatus
        n: number
        max_completed_at: string | null
      },
      [string]
    >(
      `SELECT report_status, COUNT(*) AS n, MAX(completed_at) AS max_completed_at
       FROM bulk_jobs
       WHERE execution_id = ?
       GROUP BY report_status`
    )
    .all(executionId)
  const counts: BulkReportCounts = { total: 0, inProgress: 0, ok: 0, ko: 0 }
  let maxCompletedAt: string | null = null
  for (const row of rows) {
    counts[row.report_status === 'in_progress' ? 'inProgress' : row.report_status] = row.n
    counts.total += row.n
    if (row.max_completed_at && (!maxCompletedAt || row.max_completed_at > maxCompletedAt)) {
      maxCompletedAt = row.max_completed_at
    }
  }
  const status: BulkRunReportStatus =
    counts.inProgress > 0
      ? 'in_progress'
      : counts.total === 0 || counts.ok === counts.total
        ? 'ok'
        : counts.ko === counts.total
          ? 'ko'
          : 'partial'

  let latestRow = run
  if (status !== 'in_progress') {
    const campaignStatus = reportToCampaignStatus(status)
    const details = parseDetails('campagne', run.details)
    const nextDetails = {
      ...details,
      totaux: {
        ...details.totaux,
        reussis: counts.ok,
        echecs: counts.ko
      }
    }
    latestRow =
      db
        .query<ActiviteDbRow, [string, string, string, number]>(
          `UPDATE activites
           SET statut = ?, details = ?, modifie_le = ?
           WHERE id_activite = ?
           RETURNING *`
        )
        .get(campaignStatus, JSON.stringify(nextDetails), terminalizedAt, run.id_activite) ?? run

    const reportsToKeep =
      db
        .query<{ reports_to_keep: number }, [string]>(
          'SELECT reports_to_keep FROM bulk_operations WHERE id = ?'
        )
        .get(run.id_dossier)?.reports_to_keep ?? 10
    purgeCompletedRunsWithDb(db, run.id_dossier, reportsToKeep)
  }

  return buildRunSummary(latestRow, counts, status, maxCompletedAt)
}

export function finalizeBulkItemWithDb(
  db: Database,
  input: {
    jobId: string
    status: Extract<BulkItemReportStatus, 'ok' | 'ko'>
    outcome: BulkOutcome
    currentActivityId?: number | null
    payload?: BulkJobPayload
    completedAt?: string
    skipAggregate?: boolean
  }
): BulkReportSummary | null {
  const completedAt = input.completedAt
    ? activityTimestamp(new Date(input.completedAt))
    : activityTimestamp()
  const row = db
    .query<{ execution_id: string }, [string]>('SELECT execution_id FROM bulk_jobs WHERE id = ?')
    .get(input.jobId)
  if (!row) return null
  db.run(
    `UPDATE bulk_jobs
     SET report_status = ?, outcome = ?, activity_id = COALESCE(?, activity_id),
         completed_at = ?, run_at = NULL, last_error = NULL,
         payload = COALESCE(?, payload)
     WHERE id = ?`,
    [
      input.status,
      JSON.stringify(storedOutcome(input.outcome)),
      input.currentActivityId ?? null,
      completedAt,
      input.payload ? stringifyStoredPayload(input.payload) : null,
      input.jobId
    ]
  )
  if (input.skipAggregate) return null
  return aggregateBulkRunWithDb(db, row.execution_id, completedAt)
}
