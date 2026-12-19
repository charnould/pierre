import { EyeOff, Pencil, Trash2 } from 'lucide-react'
import { type ReactNode, useId, useMemo, useState } from 'react'

import { CollaboratorPopoverPicker } from '@/shared/components/collaborator-popover-picker'
import { MentionTextarea } from '@/shared/components/inspector/mention-textarea'
import { TimelineTaskSurface } from '@/shared/components/timeline/timeline-envelope'
import { Button } from '@/shared/components/ui/button'
import { DatePicker } from '@/shared/components/ui/date-picker'
import { Field, FieldLabel } from '@/shared/components/ui/field'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/shared/components/ui/tooltip'
import { useOrgUsers } from '@/shared/hooks/use-org-users'
import type { ActionActivity } from '@/shared/lib/activities/action-activity'
import { resolveOrgUserFromFacetValue } from '@/shared/lib/org-user-list-item'
import { overdueDays } from '@/shared/lib/timeline/activity-notification-date'
import { parseActivityAuthor } from '@/shared/lib/timeline/parse-activity-author'
import { cn } from '@/shared/lib/utils'
import { loginFromEmail } from '@/shared/types/activities'
import type { OrgUser } from '@/shared/types/users'

type OpenActionRowProps = {
  actions: ActionActivity[]
  saving?: boolean
  userLogin?: string
  url?: string
  formatDate?: (value: string) => string
  onComplete?: (id: number) => void
  onIgnore?: (id: number, motif: string) => void
  onEdit?: (
    id: number,
    values: { action: string; assignee: string; dueOn: string; note: string }
  ) => void
  onDelete?: (id: number) => void
  className?: string
}

function matchesCurrentUser(identity: string | undefined, userLogin: string | undefined): boolean {
  const normalizedUser = userLogin ? loginFromEmail(userLogin) : ''
  if (!normalizedUser || !identity) return false
  return loginFromEmail(identity) === normalizedUser
}

function FlipRow({
  flipped,
  front,
  back
}: {
  flipped: boolean
  front: ReactNode
  back: ReactNode
}) {
  return <div className="min-w-0 p-px">{flipped ? back : front}</div>
}

function OpenActionIconButton({
  label,
  tooltip,
  disabled,
  onClick,
  children
}: {
  label: string
  tooltip: string
  disabled?: boolean
  onClick: () => void
  children: ReactNode
}) {
  return (
    <Tooltip>
      <TooltipTrigger
        render={
          <Button
            type="button"
            variant="ghost"
            size="icon-xs"
            className="mt-0.5 size-4"
            disabled={disabled}
            aria-label={label}
            onClick={onClick}
          />
        }
      >
        {children}
      </TooltipTrigger>
      <TooltipContent side="top">{tooltip}</TooltipContent>
    </Tooltip>
  )
}

function AssigneePicker({
  value,
  onChange,
  users,
  loading,
  saving
}: {
  value: string
  onChange: (identity: string) => void
  users: OrgUser[]
  loading: boolean
  saving: boolean
}) {
  const identity = parseActivityAuthor(value).id || value
  const selectedUser = useMemo(
    () => resolveOrgUserFromFacetValue(identity, users),
    [identity, users]
  )

  return (
    <CollaboratorPopoverPicker
      value={selectedUser}
      fallbackLogin={identity}
      users={users}
      loading={loading}
      disabled={saving}
      aria-label="Changer l’assigné"
      onChange={(user) => onChange(`@${user.login}`)}
    />
  )
}

function OpenActionEditFace({
  initialAssignee,
  initialDue,
  initialComment,
  saving,
  url,
  onCancel,
  onSave
}: {
  initialAssignee: string
  initialDue: string
  initialComment: string
  saving: boolean
  url?: string
  onCancel: () => void
  onSave: (values: { assignee: string; dueOn: string; note: string }) => void
}) {
  const dueId = useId()
  const commentId = useId()
  const { users, loading } = useOrgUsers(url)
  const [assignee, setAssignee] = useState(initialAssignee)
  const [due, setDue] = useState(initialDue)
  const [comment, setComment] = useState(initialComment)

  return (
    <div className="flex flex-col gap-3">
      <Field>
        <FieldLabel>Assigné à</FieldLabel>
        <AssigneePicker
          value={assignee}
          onChange={setAssignee}
          users={users}
          loading={loading}
          saving={saving}
        />
      </Field>
      <Field>
        <FieldLabel htmlFor={dueId}>Échéance</FieldLabel>
        <DatePicker
          id={dueId}
          value={due}
          onChange={setDue}
          disabled={saving}
          size="sm"
          aria-label="Échéance"
        />
      </Field>
      <Field>
        <FieldLabel htmlFor={commentId}>Note</FieldLabel>
        <MentionTextarea
          id={commentId}
          value={comment}
          onChange={setComment}
          placeholder="Optionnel. Tapez @ pour mentionner un collègue"
          disabled={saving}
          url={url}
        />
      </Field>
      <div className="flex justify-end gap-1.5">
        <Button type="button" variant="outline" size="xs" disabled={saving} onClick={onCancel}>
          Annuler
        </Button>
        <Button
          type="button"
          size="xs"
          disabled={saving || !assignee.trim() || !due.trim()}
          onClick={() => onSave({ assignee: assignee.trim(), dueOn: due, note: comment })}
        >
          Enregistrer
        </Button>
      </div>
    </div>
  )
}

export function OpenActionsCard({
  actions,
  saving = false,
  userLogin,
  url,
  formatDate = (value) => value,
  onComplete,
  onIgnore,
  onEdit,
  onDelete,
  className
}: OpenActionRowProps) {
  const [ignoringId, setIgnoringId] = useState<number | null>(null)
  const [ignoreReason, setIgnoreReason] = useState('')
  const [editingId, setEditingId] = useState<number | null>(null)

  if (actions.length === 0) return null

  return (
    <section
      className={cn('bg-background border-border w-full rounded-md border px-3 py-2.5', className)}
    >
      <div className="flex flex-col gap-2">
        <span className="sr-only">Actions à faire</span>
        {actions.map(({ row, createdBy }) => {
          const primaryAssignee = row.details.assignes[0] ?? ''
          const ignoring = ignoringId === row.id
          const editing = editingId === row.id
          const canEdit =
            matchesCurrentUser(createdBy, userLogin) ||
            row.details.assignes.some((assignee) => matchesCurrentUser(assignee, userLogin))
          const canDelete = onDelete != null && matchesCurrentUser(createdBy, userLogin)
          const dueLabel = row.dueOn ? formatDate(row.dueOn) : null
          return (
            <FlipRow
              key={row.id}
              flipped={editing}
              front={
                <TimelineTaskSurface
                  title={row.subject}
                  author={createdBy}
                  assignees={row.details.assignes}
                  dueLabel={dueLabel}
                  note={row.content}
                  overdueDays={overdueDays(row.dueOn)}
                  surface="plain"
                  completeEnabled
                  saving={saving}
                  onComplete={onComplete ? () => onComplete(row.id) : undefined}
                  trailing={
                    <>
                      {onIgnore ? (
                        <OpenActionIconButton
                          label={`Ignorer ${row.subject}`}
                          tooltip="Ignorer"
                          disabled={saving}
                          onClick={() => {
                            setIgnoringId(row.id)
                            setEditingId(null)
                            setIgnoreReason('')
                          }}
                        >
                          <EyeOff aria-hidden className="size-4" />
                        </OpenActionIconButton>
                      ) : null}
                      {onEdit && canEdit ? (
                        <OpenActionIconButton
                          label={`Modifier ${row.subject}`}
                          tooltip="Modifier"
                          disabled={saving}
                          onClick={() => {
                            setEditingId(row.id)
                            setIgnoringId(null)
                          }}
                        >
                          <Pencil aria-hidden className="size-4" />
                        </OpenActionIconButton>
                      ) : null}
                      {canDelete ? (
                        <OpenActionIconButton
                          label="Supprimer la tâche"
                          tooltip="Supprimer"
                          disabled={saving}
                          onClick={() => onDelete?.(row.id)}
                        >
                          <Trash2 aria-hidden className="size-4" />
                        </OpenActionIconButton>
                      ) : null}
                    </>
                  }
                  footer={
                    ignoring ? (
                      <div className="mt-1 flex flex-col gap-2">
                        <MentionTextarea
                          value={ignoreReason}
                          onChange={setIgnoreReason}
                          placeholder="Motif (optionnel)…"
                          disabled={saving}
                          url={url}
                        />
                        <div className="flex justify-end gap-2">
                          <Button
                            type="button"
                            variant="outline"
                            size="xs"
                            disabled={saving}
                            onClick={() => setIgnoringId(null)}
                          >
                            Annuler
                          </Button>
                          <Button
                            type="button"
                            size="xs"
                            disabled={saving}
                            onClick={() => onIgnore?.(row.id, ignoreReason)}
                          >
                            Ignorer
                          </Button>
                        </div>
                      </div>
                    ) : null
                  }
                />
              }
              back={
                <OpenActionEditFace
                  initialAssignee={primaryAssignee}
                  initialDue={row.dueOn ?? ''}
                  initialComment={row.content ?? ''}
                  saving={saving}
                  url={url}
                  onCancel={() => setEditingId(null)}
                  onSave={(values) =>
                    onEdit?.(row.id, {
                      action: row.subject,
                      ...values
                    })
                  }
                />
              }
            />
          )
        })}
      </div>
    </section>
  )
}
