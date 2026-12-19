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
import {
  type ActiviteDbRow,
  parse_details,
  parse_technique,
  serialize_technique
} from '../activities/rows'
import { openDatastore } from '../datastore-db'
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

const campaign_to_report_status = (status: string | null): BulkRunReportStatus => {
  if (status === 'reussi') return 'ok'
  if (status === 'partiel') return 'partial'
  if (status === 'echoue') return 'ko'
  return 'in_progress'
}

const report_to_campaign_status = (status: BulkRunReportStatus): CampaignStatus => {
  if (status === 'ok') return 'reussi'
  if (status === 'partial') return 'partiel'
  if (status === 'ko') return 'echoue'
  return 'en_cours'
}

const parse_run = (row: ActiviteDbRow, items: BulkReportItem[] = []): BulkReportSummary => {
  const details = parse_details('campagne', row.details)
  const technique = parse_technique(row.technique)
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
            .sort()
            .at(-1) ??
          technique.date_heure_modification ??
          row.date_heure)
  } else if (row.statut && row.statut !== 'en_cours') {
    status = campaign_to_report_status(row.statut)
    const ok = details.totaux.reussis ?? 0
    const ko = details.totaux.echecs ?? 0
    reportCounts = { total: ok + ko, inProgress: 0, ok, ko }
    completedAt = technique.date_heure_modification ?? row.date_heure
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

const parse_item = (row: ItemRow): BulkReportItem => ({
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
})

const items_for_execution = (db: Database, executionId: string): BulkReportItem[] =>
  db
    .query<ItemRow, [string]>(
      `SELECT id, execution_id, item_id, source, mode, report_status, outcome,
              activity_id, completed_at, run_at, attempts, last_error, payload
       FROM bulk_jobs
       WHERE execution_id = ?
       ORDER BY item_id`
    )
    .all(executionId)
    .map(parse_item)

const get_bulk_report_with_db = (
  db: Database,
  bulkOperationId: string,
  executionId: string
): BulkReportDetail | null => {
  const run = db
    .query<ActiviteDbRow, [string, string]>(
      `SELECT * FROM activites
       WHERE type = 'campagne' AND id_dossier = ? AND reference_fournisseur = ?
       LIMIT 1`
    )
    .get(bulkOperationId, executionId)
  if (!run) return null
  const items = items_for_execution(db, executionId)
  return { report: parse_run(run, items), items }
}

export const get_bulk_report = (
  bulkOperationId: string,
  executionId: string
): BulkReportDetail | null => {
  const db = openDatastore({ readonly: true })
  try {
    return get_bulk_report_with_db(db, bulkOperationId, executionId)
  } finally {
    db.close()
  }
}

export const list_bulk_reports = (bulkOperationId: string): BulkReportDetail[] => {
  const db = openDatastore({ readonly: true })
  try {
    return db
      .query<ActiviteDbRow, [string]>(
        `SELECT * FROM activites
         WHERE type = 'campagne' AND id_dossier = ?
         ORDER BY date_heure DESC, id_activite DESC`
      )
      .all(bulkOperationId)
      .map((run) => {
        const items = items_for_execution(db, run.reference_fournisseur ?? '')
        return { report: parse_run(run, items), items }
      })
  } finally {
    db.close()
  }
}

export const purge_completed_runs_with_db = (
  db: Database,
  bulkOperationId: string,
  reportsToKeep: number
): string[] => {
  const purged = db
    .query<{ reference_fournisseur: string }, [string, number]>(
      `SELECT reference_fournisseur
       FROM activites
       WHERE type = 'campagne'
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

export const aggregate_bulk_run_with_db = (
  db: Database,
  executionId: string,
  terminalizedAt = activityTimestamp()
): BulkReportSummary | null => {
  const run = db
    .query<ActiviteDbRow, [string]>(
      `SELECT * FROM activites
       WHERE type = 'campagne' AND reference_fournisseur = ?
       LIMIT 1`
    )
    .get(executionId)
  if (!run) return null

  const rows = db
    .query<{ report_status: BulkItemReportStatus; n: number }, [string]>(
      `SELECT report_status, COUNT(*) AS n
       FROM bulk_jobs
       WHERE execution_id = ?
       GROUP BY report_status`
    )
    .all(executionId)
  const counts: BulkReportCounts = { total: 0, inProgress: 0, ok: 0, ko: 0 }
  for (const row of rows) {
    counts[row.report_status === 'in_progress' ? 'inProgress' : row.report_status] = row.n
    counts.total += row.n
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
    const campaignStatus = report_to_campaign_status(status)
    const details = parse_details('campagne', run.details)
    const technique = parse_technique(run.technique)
    const nextDetails = {
      ...details,
      totaux: {
        ...details.totaux,
        reussis: counts.ok,
        echecs: counts.ko
      }
    }
    const nextTechniqueJson = serialize_technique({
      ...technique,
      date_heure_modification: terminalizedAt
    })
    latestRow =
      db
        .query<ActiviteDbRow, [string, string, string | null, number]>(
          `UPDATE activites
           SET statut = ?, details = ?, technique = ?
           WHERE id_activite = ?
           RETURNING *`
        )
        .get(campaignStatus, JSON.stringify(nextDetails), nextTechniqueJson, run.id_activite) ?? run

    const reportsToKeep =
      db
        .query<{ reports_to_keep: number }, [string]>(
          'SELECT reports_to_keep FROM bulk_operations WHERE id = ?'
        )
        .get(run.id_dossier)?.reports_to_keep ?? 10
    purge_completed_runs_with_db(db, run.id_dossier, reportsToKeep)
  }

  return parse_run(latestRow, items_for_execution(db, executionId))
}

export const finalize_bulk_item_with_db = (
  db: Database,
  input: {
    jobId: string
    status: Extract<BulkItemReportStatus, 'ok' | 'ko'>
    outcome: BulkOutcome
    currentActivityId?: number | null
    payload?: BulkJobPayload
    completedAt?: string
  }
): BulkReportSummary | null => {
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
  return aggregate_bulk_run_with_db(db, row.execution_id, completedAt)
}
