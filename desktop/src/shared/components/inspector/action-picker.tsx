import type { OrgUser } from '@pierre/shared/users'
import { type FormEvent, useId, useState } from 'react'

import { CollaboratorPopoverPicker } from '@/shared/components/collaborator-popover-picker'
import { ActionCombobox } from '@/shared/components/inspector/action-combobox'
import { InspectorComposeField } from '@/shared/components/inspector/inspector-compose-field'
import { InspectorComposeFooter } from '@/shared/components/inspector/inspector-compose-shell'
import { MentionTextarea } from '@/shared/components/inspector/mention-textarea'
import { Button } from '@/shared/components/ui/button'
import { DatePicker } from '@/shared/components/ui/date-picker'
import { useOrgUsers } from '@/shared/hooks/use-org-users'
import {
  type ActionDraft,
  mapDoneActionForm,
  mapTodoForm
} from '@/shared/lib/activities/action-activity'

export function ActionPicker(p: {
  intent: 'todo' | 'done'
  actionLabels: string[]
  url?: string
  defaultAssignee?: string | null
  todayIso: string
  saving?: boolean
  onCancel?: () => void
  onSave: (draft: ActionDraft) => void | Promise<boolean | void>
}) {
  const dueId = useId()
  const commentId = useId()
  const todayDate = p.todayIso.slice(0, 10)
  const saving = p.saving ?? false
  const { users, loading } = useOrgUsers(p.url)
  const defaultLower = p.defaultAssignee?.toLowerCase()
  const defaultUser =
    users.find(
      (u) => u.email.toLowerCase() === defaultLower || u.login.toLowerCase() === defaultLower
    ) ?? null
  const [actionLabel, setActionLabel] = useState('')
  const [comment, setComment] = useState('')
  const [pickedUser, setPickedUser] = useState<OrgUser | null | undefined>(undefined)
  const [dueOn, setDueOn] = useState(todayDate)
  const assignee = pickedUser === undefined ? defaultUser : pickedUser
  const assigneeId = (assignee?.email ?? p.defaultAssignee ?? '').trim()
  const canSave =
    actionLabel.trim().length > 0 &&
    (p.intent !== 'todo' || (assigneeId.length > 0 && dueOn.trim().length > 0))

  function handleSubmit(event: FormEvent) {
    event.preventDefault()
    if (saving) return
    const mapped =
      p.intent === 'todo'
        ? mapTodoForm({
            action: actionLabel.trim(),
            assignee: assignee?.email ?? p.defaultAssignee ?? '',
            dueOn: dueOn || todayDate,
            note: comment
          })
        : mapDoneActionForm({
            action: actionLabel.trim(),
            commentaire: comment
          })
    if (mapped) void p.onSave(mapped)
  }

  return (
    <form className="flex flex-col gap-4" onSubmit={handleSubmit}>
      <InspectorComposeField label="Action">
        <ActionCombobox
          value={actionLabel}
          items={p.actionLabels}
          disabled={saving}
          onValueChange={setActionLabel}
        />
      </InspectorComposeField>
      {p.intent === 'todo' && (
        <>
          <InspectorComposeField label="Qui">
            <CollaboratorPopoverPicker
              value={assignee}
              fallbackLogin={p.defaultAssignee ?? ''}
              users={users}
              loading={loading}
              disabled={saving}
              aria-label="Qui"
              onChange={setPickedUser}
            />
          </InspectorComposeField>
          <InspectorComposeField htmlFor={dueId} label="Quand">
            <DatePicker
              id={dueId}
              value={dueOn}
              onChange={setDueOn}
              disabled={saving}
              size="sm"
              aria-label="Quand"
            />
          </InspectorComposeField>
        </>
      )}
      <InspectorComposeField htmlFor={commentId} label="Note">
        <MentionTextarea
          id={commentId}
          value={comment}
          onChange={setComment}
          placeholder="Optionnel. Tapez @ pour mentionner un collègue"
          disabled={saving}
          url={p.url}
        />
      </InspectorComposeField>
      <InspectorComposeFooter onCancel={() => p.onCancel?.()} pending={saving}>
        <Button type="submit" size="sm" disabled={!canSave || saving}>
          {p.intent === 'todo' ? 'Planifier' : 'Consigner'}
        </Button>
      </InspectorComposeFooter>
    </form>
  )
}
