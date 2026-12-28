import { loginFromEmail } from '@pierre/shared/activities'
import { EyeOff, type LucideIcon, Pencil, Trash2 } from 'lucide-react'
import { useId, useState } from 'react'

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

function matchesUser(id?: string, login?: string) {
  return Boolean(id && login && loginFromEmail(id) === loginFromEmail(login))
}

function OpenActionEditFace(p: {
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
  const { users, loading } = useOrgUsers(p.url)
  const [assignee, setAssignee] = useState(p.initialAssignee)
  const [due, setDue] = useState(p.initialDue)
  const [comment, setComment] = useState(p.initialComment)
  const identity = parseActivityAuthor(assignee).id || assignee

  return (
    <div className="flex flex-col gap-3">
      <Field>
        <FieldLabel>Assigné à</FieldLabel>
        <CollaboratorPopoverPicker
          value={resolveOrgUserFromFacetValue(identity, users)}
          fallbackLogin={identity}
          users={users}
          loading={loading}
          disabled={p.saving}
          aria-label="Changer l’assigné"
          onChange={(u) => setAssignee(`@${u.login}`)}
        />
      </Field>
      <Field>
        <FieldLabel htmlFor={dueId}>Échéance</FieldLabel>
        <DatePicker
          id={dueId}
          value={due}
          onChange={setDue}
          disabled={p.saving}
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
          disabled={p.saving}
          url={p.url}
        />
      </Field>
      <div className="flex justify-end gap-1.5">
        <Button type="button" variant="outline" size="xs" disabled={p.saving} onClick={p.onCancel}>
          Annuler
        </Button>
        <Button
          type="button"
          size="xs"
          disabled={p.saving || !assignee.trim() || !due.trim()}
          onClick={() => p.onSave({ assignee: assignee.trim(), dueOn: due, note: comment })}
        >
          Enregistrer
        </Button>
      </div>
    </div>
  )
}

export function OpenActionsCard(p: {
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
}) {
  const [ignoringId, setIgnoringId] = useState<number | null>(null)
  const [ignoreReason, setIgnoreReason] = useState('')
  const [editingId, setEditingId] = useState<number | null>(null)
  const saving = p.saving ?? false
  const formatDate = p.formatDate ?? ((v: string) => v)
  if (p.actions.length === 0) return null

  function iconBtn(label: string, tooltip: string, Icon: LucideIcon, onClick: () => void) {
    return (
      <Tooltip key={tooltip}>
        <TooltipTrigger
          render={
            <Button
              type="button"
              variant="ghost"
              size="icon-xs"
              className="mt-0.5 size-4"
              disabled={saving}
              aria-label={label}
              onClick={onClick}
            />
          }
        >
          <Icon aria-hidden className="size-4" />
        </TooltipTrigger>
        <TooltipContent side="top">{tooltip}</TooltipContent>
      </Tooltip>
    )
  }

  return (
    <section
      className={cn(
        'bg-background border-border w-full rounded-md border px-3 py-2.5',
        p.className
      )}
    >
      <div className="flex flex-col gap-2">
        <span className="sr-only">Actions à faire</span>
        {p.actions.map(({ row, createdBy }) => {
          const canEdit =
            matchesUser(createdBy, p.userLogin) ||
            row.details.assignes.some((a) => matchesUser(a, p.userLogin))
          return (
            <div key={row.id} className="min-w-0 p-px">
              {editingId === row.id ? (
                <OpenActionEditFace
                  initialAssignee={row.details.assignes[0] ?? ''}
                  initialDue={row.dueOn ?? ''}
                  initialComment={row.content ?? ''}
                  saving={saving}
                  url={p.url}
                  onCancel={() => setEditingId(null)}
                  onSave={(values) => p.onEdit?.(row.id, { action: row.subject, ...values })}
                />
              ) : (
                <TimelineTaskSurface
                  title={row.subject}
                  author={createdBy}
                  assignees={row.details.assignes}
                  dueLabel={row.dueOn ? formatDate(row.dueOn) : null}
                  note={row.content}
                  overdueDays={overdueDays(row.dueOn)}
                  surface="plain"
                  completeEnabled
                  saving={saving}
                  onComplete={p.onComplete ? () => p.onComplete?.(row.id) : undefined}
                  trailing={
                    <>
                      {p.onIgnore &&
                        iconBtn(`Ignorer ${row.subject}`, 'Ignorer', EyeOff, () => {
                          setIgnoringId(row.id)
                          setEditingId(null)
                          setIgnoreReason('')
                        })}
                      {p.onEdit &&
                        canEdit &&
                        iconBtn(`Modifier ${row.subject}`, 'Modifier', Pencil, () => {
                          setEditingId(row.id)
                          setIgnoringId(null)
                        })}
                      {p.onDelete &&
                        matchesUser(createdBy, p.userLogin) &&
                        iconBtn('Supprimer la tâche', 'Supprimer', Trash2, () =>
                          p.onDelete?.(row.id)
                        )}
                    </>
                  }
                  footer={
                    ignoringId === row.id ? (
                      <div className="mt-1 flex flex-col gap-2">
                        <MentionTextarea
                          value={ignoreReason}
                          onChange={setIgnoreReason}
                          placeholder="Motif (optionnel)…"
                          disabled={saving}
                          url={p.url}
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
                            onClick={() => p.onIgnore?.(row.id, ignoreReason)}
                          >
                            Ignorer
                          </Button>
                        </div>
                      </div>
                    ) : null
                  }
                />
              )}
            </div>
          )
        })}
      </div>
    </section>
  )
}
