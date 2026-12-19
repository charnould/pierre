import type { HistoricalStageChange } from '@pierre/shared/activities'
import type {
  RepaymentCaseFile,
  RepaymentChronologyAction
} from '@pierre/shared/repayment-case-file'
import type { DocumentChronologyRow } from '@pierre/shared/repayment-document-fields'

import type { Activity } from '@/shared/types/activities'

export type ChronologyActionItem = {
  kind: 'action'
  action: string
  date_realisation: string
  commentaire: string | null
}

export type ChronologyPhaseItem = {
  kind: 'phase'
  phase: string
  date_realisation: string
  commentaire: string | null
}

type ChronologyItem = ChronologyActionItem | ChronologyPhaseItem

export type ChronologyEntry = {
  key: string
  origin: number
  editable: boolean
  before?: string | null
  item: ChronologyItem
}

export function sortChronology(entries: readonly ChronologyEntry[]): ChronologyEntry[] {
  return entries
    .map((entry, index) => ({ entry, index }))
    .sort((left, right) => {
      const byDate = left.entry.item.date_realisation.localeCompare(
        right.entry.item.date_realisation
      )
      if (byDate !== 0) return byDate
      if (left.entry.editable !== right.entry.editable) return left.entry.editable ? 1 : -1
      return left.entry.origin - right.entry.origin || left.index - right.index
    })
    .map(({ entry }) => entry)
}

export function toDocumentChronologyRows(
  entries: readonly ChronologyEntry[]
): DocumentChronologyRow[] {
  return sortChronology(entries).map((entry) => ({
    key: entry.key,
    kind: entry.item.kind,
    label: entry.item.kind === 'action' ? entry.item.action : entry.item.phase,
    date: entry.item.date_realisation,
    commentaire: entry.item.commentaire
  }))
}

export function prepareChronologyForSave(entries: readonly ChronologyEntry[]):
  | {
      ok: true
      actions: RepaymentChronologyAction[]
      historicalStages: HistoricalStageChange[]
    }
  | { ok: false } {
  const actions: RepaymentChronologyAction[] = []
  const historicalStages: HistoricalStageChange[] = []
  for (const entry of entries) {
    if (!entry.editable) continue
    const label = entry.item.kind === 'action' ? entry.item.action : entry.item.phase
    if (!entry.item.date_realisation || !label.trim()) return { ok: false }
    const commentaire = entry.item.commentaire?.trim() || null
    if (entry.item.kind === 'action') {
      actions.push({
        realisee_le: entry.item.date_realisation,
        libelle_action: entry.item.action.trim(),
        commentaire
      })
    } else {
      historicalStages.push({
        etape: entry.item.phase.trim(),
        date: entry.item.date_realisation,
        ...(commentaire ? { note: commentaire } : {})
      })
    }
  }
  return { ok: true, actions, historicalStages }
}

export function chronologyFromActivities(
  caseFile: RepaymentCaseFile | null | undefined,
  rows: readonly Activity[]
): ChronologyEntry[] {
  const entries: ChronologyEntry[] = []

  if (caseFile?.chronologie) {
    caseFile.chronologie.forEach((action, index) => {
      entries.push({
        key: `case-file-action:${index}:${action.realisee_le}`,
        origin: index,
        editable: true,
        item: {
          kind: 'action',
          action: action.libelle_action,
          date_realisation: action.realisee_le,
          commentaire: action.commentaire ?? null
        }
      })
    })
  }

  for (const row of rows) {
    if (row.type === 'changement' && row.subject === 'etape') {
      const phase = typeof row.details.apres === 'string' ? row.details.apres.trim() : ''
      if (!phase) continue
      entries.push({
        key: `phase:${row.id}`,
        origin: row.id,
        editable: false,
        before: typeof row.details.avant === 'string' ? row.details.avant : null,
        item: {
          kind: 'phase',
          phase,
          date_realisation: row.occurredAt.slice(0, 10),
          commentaire: row.content ?? null
        }
      })
      continue
    }
    if (row.type === 'tache' && row.status === 'termine') {
      entries.push({
        key: `task:${row.id}`,
        origin: row.id,
        editable: false,
        item: {
          kind: 'action',
          action: row.subject,
          date_realisation: row.occurredAt.slice(0, 10),
          commentaire: row.details.resultat ?? row.content ?? null
        }
      })
    }
  }

  return sortChronology(entries)
}
