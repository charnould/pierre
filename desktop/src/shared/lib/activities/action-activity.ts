import {
  type Activity,
  type ActivityModule,
  type CreateActivityBody,
  type TaskActivity,
  type TaskStatus
} from '@/shared/types/activities'

export type ActionDraft =
  | {
      mode: 'planifier'
      action: string
      assignee: string
      dueOn: string
      note: string
    }
  | {
      mode: 'enregistrer'
      action: string
      resultat: string
    }

export function mapTodoForm(form: {
  action: string
  assignee: string
  dueOn: string
  note: string
}): Extract<ActionDraft, { mode: 'planifier' }> | null {
  const action = form.action.trim()
  if (!action) return null
  return {
    mode: 'planifier',
    action,
    assignee: form.assignee.trim(),
    dueOn: form.dueOn,
    note: form.note.trim()
  }
}

export function mapDoneActionForm(form: {
  action: string
  commentaire: string
}): Extract<ActionDraft, { mode: 'enregistrer' }> | null {
  const action = form.action.trim()
  if (!action) return null
  return {
    mode: 'enregistrer',
    action,
    resultat: form.commentaire.trim()
  }
}

export type ActionActivity = {
  row: TaskActivity
  event: 'tache'
  state: TaskStatus
  createdBy: string
}

export function listOpenActions(rows: readonly Activity[]): ActionActivity[] {
  return rows
    .flatMap((row) => {
      const parsed = parseActionActivity(row)
      return parsed && parsed.state === 'ouvert' ? [parsed] : []
    })
    .sort((a, b) => {
      const due = (a.row.dueOn ?? '').localeCompare(b.row.dueOn ?? '')
      if (due !== 0) return due
      return a.row.occurredAt.localeCompare(b.row.occurredAt)
    })
}

export function parseActionActivity(row: Activity): ActionActivity | null {
  if (row.type !== 'tache') return null
  return {
    row,
    event: 'tache',
    state: row.status,
    createdBy: row.author
  }
}

export function actionTimelineDate(row: Activity): string {
  return row.occurredAt
}

export function buildActionActivity(
  module: ActivityModule,
  targetRef: string,
  draft: ActionDraft
): CreateActivityBody {
  if (draft.mode === 'enregistrer') {
    return {
      module,
      targetRef,
      type: 'tache',
      status: 'termine',
      subject: draft.action.trim(),
      ...(draft.resultat.trim() ? { result: draft.resultat.trim() } : {})
    }
  }
  const assignee = draft.assignee.trim()
  const normalizedAssignee = assignee.startsWith('@')
    ? assignee
    : assignee.includes('@')
      ? `@${assignee.slice(0, assignee.indexOf('@')).toLowerCase()}`
      : `@${assignee.toLowerCase()}`
  return {
    module,
    targetRef,
    type: 'tache',
    status: 'ouvert',
    subject: draft.action.trim(),
    dueOn: draft.dueOn,
    assignees: [normalizedAssignee],
    ...(draft.note.trim() ? { content: draft.note.trim() } : {})
  }
}
