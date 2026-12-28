import type { Activity, HistoricalStageChange } from '@pierre/shared/activities'
import type {
  RepaymentCaseFile,
  RepaymentChronologyAction
} from '@pierre/shared/repayment-case-file'
import type { DocumentChronologyRow } from '@pierre/shared/repayment-document-fields'

type ChronologyActionItem = {
  kind: 'action'
  action: string
  date_realisation: string
  commentaire: string | null
}
type ChronologyPhaseItem = {
  kind: 'phase'
  phase: string
  date_realisation: string
  commentaire: string | null
}
export type ChronologyEntry = {
  key: string
  origin: number
  editable: boolean
  before?: string | null
  item: ChronologyActionItem | ChronologyPhaseItem
}

export function sortChronology(entries: readonly ChronologyEntry[]): ChronologyEntry[] {
  return entries
    .map((entry, index) => ({ entry, index }))
    .toSorted(
      (a, b) =>
        a.entry.item.date_realisation.localeCompare(b.entry.item.date_realisation) ||
        Number(a.entry.editable) - Number(b.entry.editable) ||
        a.entry.origin - b.entry.origin ||
        a.index - b.index
    )
    .map(({ entry }) => entry)
}

export function toDocumentChronologyRows(
  entries: readonly ChronologyEntry[]
): DocumentChronologyRow[] {
  return sortChronology(entries).map(({ key, item }) => ({
    key,
    kind: item.kind,
    label: item.kind === 'action' ? item.action : item.phase,
    date: item.date_realisation,
    commentaire: item.commentaire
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
  for (const { editable, item } of entries) {
    if (!editable) continue
    const label = (item.kind === 'action' ? item.action : item.phase).trim()
    if (!item.date_realisation || !label) return { ok: false }
    const commentaire = item.commentaire?.trim() || null
    if (item.kind === 'action') {
      actions.push({
        realisee_le: item.date_realisation,
        libelle_action: label,
        commentaire
      })
    } else {
      historicalStages.push({
        etape: label,
        date: item.date_realisation,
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
  const entries: ChronologyEntry[] = (caseFile?.chronologie ?? []).map((a, i) => ({
    key: `case-file-action:${i}:${a.realisee_le}`,
    origin: i,
    editable: true,
    item: {
      kind: 'action',
      action: a.libelle_action,
      date_realisation: a.realisee_le,
      commentaire: a.commentaire ?? null
    }
  }))
  for (const row of rows) {
    const completedOn = row.occurredAt.slice(0, 10)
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
          date_realisation: completedOn,
          commentaire: row.content ?? null
        }
      })
    } else if (row.type === 'tache' && row.status === 'termine') {
      entries.push({
        key: `task:${row.id}`,
        origin: row.id,
        editable: false,
        item: {
          kind: 'action',
          action: row.subject,
          date_realisation: completedOn,
          commentaire: row.details.resultat ?? row.content ?? null
        }
      })
    }
  }
  return sortChronology(entries)
}
