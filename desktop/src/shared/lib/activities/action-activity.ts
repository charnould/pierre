import {
  type Activity,
  type ActivityModule,
  type CreateActivityBody,
  loginFromEmail,
  type TaskActivity,
  type TaskStatus
} from '@pierre/shared/activities'

export type ActionDraft =
  | {
      mode: 'planifier'
      action: string
      assignee: string
      dueOn: string
      note: string
    }
  | { mode: 'enregistrer'; action: string; resultat: string }

export type ActionActivity = {
  row: TaskActivity
  event: 'tache'
  state: TaskStatus
  createdBy: string
}

export function mapTodoForm(f: {
  action: string
  assignee: string
  dueOn: string
  note: string
}): Extract<ActionDraft, { mode: 'planifier' }> | null {
  return f.action.trim()
    ? {
        mode: 'planifier',
        action: f.action.trim(),
        assignee: f.assignee.trim(),
        dueOn: f.dueOn,
        note: f.note.trim()
      }
    : null
}

export function mapDoneActionForm(f: {
  action: string
  commentaire: string
}): Extract<ActionDraft, { mode: 'enregistrer' }> | null {
  return f.action.trim()
    ? {
        mode: 'enregistrer',
        action: f.action.trim(),
        resultat: f.commentaire.trim()
      }
    : null
}

export function parseActionActivity(row: Activity): ActionActivity | null {
  return row.type === 'tache'
    ? { row, event: 'tache', state: row.status, createdBy: row.author }
    : null
}

export function listOpenActions(rows: readonly Activity[]): ActionActivity[] {
  return rows
    .flatMap((r) => {
      const parsed = parseActionActivity(r)
      return parsed?.state === 'ouvert' ? [parsed] : []
    })
    .toSorted(
      (a, b) =>
        (a.row.dueOn ?? '').localeCompare(b.row.dueOn ?? '') ||
        a.row.occurredAt.localeCompare(b.row.occurredAt)
    )
}

export function actionTimelineDate(row: Activity): string {
  return row.occurredAt
}

export function buildActionActivity(
  module: ActivityModule,
  targetRef: string,
  draft: ActionDraft
): CreateActivityBody {
  const base = {
    module,
    targetRef,
    type: 'tache' as const,
    subject: draft.action.trim()
  }
  if (draft.mode === 'enregistrer') {
    const result = draft.resultat.trim()
    return { ...base, status: 'termine', ...(result ? { result } : {}) }
  }
  const content = draft.note.trim()
  return {
    ...base,
    status: 'ouvert',
    dueOn: draft.dueOn,
    assignees: [`@${loginFromEmail(draft.assignee)}`],
    ...(content ? { content } : {})
  }
}
