import type { Activity } from '@/shared/types/activities'

import {
  type Automation,
  automationMaxReports,
  isReportAutomation,
  type ReportAutomation,
  type ReportRun
} from './automation-types'

export type AutomationRunTarget = {
  kind: 'automation'
  activityId: number | string
  automationId: string
  title?: string
  content?: string
  date?: string
}

function trimRunsToLimit<T extends { date: string }>(runs: T[], max: number): T[] {
  return [...runs]
    .sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime())
    .slice(0, max)
}

export type AutomationRunMenuEntry = {
  id: number | string
  date: string
  label: string
  subtitle: string
  target: AutomationRunTarget
}

function formatRunMenuDate(dateStr: string): string {
  return new Date(dateStr).toLocaleDateString('fr-FR', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit'
  })
}

function activityRowToReaderTarget(row: Activity, automation: Automation): AutomationRunTarget {
  const title = row.subject || automation.name
  const content = row.content || undefined

  return {
    kind: 'automation',
    activityId: row.id,
    automationId: automation.id,
    title,
    content,
    date: row.occurredAt
  }
}

function mockRunToReaderTarget(run: ReportRun, automation: ReportAutomation): AutomationRunTarget {
  return {
    kind: 'automation',
    activityId: run.id,
    automationId: automation.id,
    title: automation.name,
    content: run.report,
    date: run.date
  }
}

function activityRunSubtitle(_row: Activity, automation: Automation): string {
  if (isReportAutomation(automation)) return 'Rapport'
  return 'Réponses'
}

export function buildAutomationRunEntries(
  automation: Automation,
  activityRows: Activity[],
  limit: number
): AutomationRunMenuEntry[] {
  if (activityRows.length > 0) {
    return [...activityRows]
      .sort((a, b) => new Date(b.occurredAt).getTime() - new Date(a.occurredAt).getTime())
      .slice(0, limit)
      .map((row) => ({
        id: row.id,
        date: row.occurredAt,
        label: formatRunMenuDate(row.occurredAt),
        subtitle: activityRunSubtitle(row, automation),
        target: activityRowToReaderTarget(row, automation)
      }))
  }

  const runs = trimRunsToLimit(automation.runs, limit)
  return runs.map((run) => ({
    id: run.id,
    date: run.date,
    label: formatRunMenuDate(run.date),
    subtitle: 'Rapport',
    target: mockRunToReaderTarget(run, automation)
  }))
}

export function automationRunLimit(automation: Automation): number {
  return automationMaxReports(automation)
}
