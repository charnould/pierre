import {
  type ActivityModule,
  type CreateActivityBody,
  loginFromEmail
} from '@pierre/shared/activities'
import type { OrgUser } from '@pierre/shared/users'
import { useRef, useState } from 'react'

import { serverApi } from '@/shared/api'
import { toast } from '@/shared/components/ui/toast'
import { type ActionDraft, buildActionActivity } from '@/shared/lib/activities/action-activity'
import {
  buildCaseAssignmentActivity,
  buildCaseBucketChangeActivity,
  buildCaseTagChangeActivity
} from '@/shared/lib/activities/case-activities'
import { parseEmlFile } from '@/shared/lib/activities/parse-eml'

export type CaseSubmissionKind =
  'note' | 'action' | 'assignment' | 'bucket' | 'eml' | 'tags' | 'field' | 'message'

export function useCaseActivityActions(params: {
  url: string | undefined
  module: ActivityModule
  ref: string
  userLogin: string
  refresh: () => Promise<void>
}) {
  const { url, module, ref, userLogin, refresh } = params
  const [submitting, setSubmitting] = useState<CaseSubmissionKind | null>(null)
  const submissionRef = useRef<CaseSubmissionKind | null>(null)

  async function run(kind: CaseSubmissionKind, task: () => Promise<boolean>): Promise<boolean> {
    if (submissionRef.current) return false
    submissionRef.current = kind
    setSubmitting(kind)
    try {
      const ok = await task()
      if (ok) await refresh()
      return ok
    } catch {
      toast.add({
        title: 'Impossible d’enregistrer la modification',
        type: 'error'
      })
      return false
    } finally {
      submissionRef.current = null
      setSubmitting(null)
    }
  }

  function createNote(content: string) {
    return run('note', async () => {
      const trimmed = content.trim()
      if (!url || !trimmed) return false
      const res = await serverApi.createActivity({
        url,
        module,
        targetRef: ref,
        type: 'note',
        content: trimmed
      })
      return Boolean(res?.data?.id)
    })
  }

  function createAction(draft: ActionDraft) {
    return run('action', async () => {
      if (!url) return false
      const res = await serverApi.createActivity({
        url,
        ...buildActionActivity(module, ref, draft)
      })
      if (!res?.data?.id) return false
      toast.add({ title: 'Tâche créée', type: 'success' })
      return true
    })
  }

  function patchAction(
    id: number,
    patch:
      | { operation: 'completeTask'; result?: string }
      | { operation: 'ignoreTask'; reason?: string }
      | {
          operation: 'updateTask'
          subject: string
          assignees: string[]
          dueOn: string
          content?: string | null
        }
      | {
          operation: 'reopenTask'
          assignees: string[]
          dueOn: string
          content?: string | null
        }
  ) {
    return run('action', async () => {
      if (!url) return false
      const res = await serverApi.patchActivity({ url, id, patch })
      return Boolean(res?.data?.id)
    })
  }

  function commitChangeOrNote(
    kind: 'tags' | 'bucket',
    activity: CreateActivityBody | null,
    comment: string,
    successTitle: string
  ) {
    return run(kind, async () => {
      const note = comment.trim()
      if (!url || (!activity && !note)) return false
      const payload: CreateActivityBody = activity ?? {
        module,
        targetRef: ref,
        type: 'note',
        content: note
      }
      const res = await serverApi.createActivity({ url, ...payload })
      if (!res?.data?.id) return false
      toast.add({
        title: activity ? successTitle : 'Note enregistrée',
        type: 'success'
      })
      return true
    })
  }

  function saveTags(
    tags: string[],
    previousTags: string[],
    comment: string,
    tagOptions?: readonly string[]
  ) {
    return commitChangeOrNote(
      'tags',
      buildCaseTagChangeActivity({
        module,
        ref,
        tags,
        previousTags,
        tagOptions,
        comment
      }),
      comment,
      'Tags enregistrés'
    )
  }

  function saveBucket(bucket: string, previousBucket: string | null, comment: string) {
    return commitChangeOrNote(
      'bucket',
      buildCaseBucketChangeActivity({
        module,
        ref,
        bucket,
        previousBucket,
        comment
      }),
      comment,
      'Panier enregistré'
    )
  }

  function assignReferent(user: OrgUser, comment: string) {
    return run('assignment', async () => {
      if (!url) return false
      const activity = buildCaseAssignmentActivity({
        module,
        ref,
        user,
        comment
      })
      if (!activity) return false
      const res = await serverApi.createActivity({ url, ...activity })
      if (!res?.data?.id) return false
      toast.add({ title: 'Référent affecté', type: 'success' })
      return true
    })
  }

  function changeField(
    field: Extract<CreateActivityBody, { type: 'changement' }>['field'],
    after: string | string[] | null,
    successTitle?: string,
    comment?: string
  ) {
    return run('field', async () => {
      if (!url) return false
      const res = await serverApi.createActivity({
        url,
        module,
        targetRef: ref,
        type: 'changement',
        field,
        ...(comment?.trim() ? { content: comment.trim() } : {}),
        after
      })
      if (!res?.data?.id) return false
      if (successTitle) toast.add({ title: successTitle, type: 'success' })
      return true
    })
  }

  function importEml(file: File) {
    return run('eml', async () => {
      if (!url) return false
      const email = await parseEmlFile(file)
      const subject = email?.subject.trim() ?? ''
      const body = email?.body.trim() ?? ''
      if (!email || (!subject && !body)) {
        toast.add({ title: 'Fichier .eml illisible', type: 'error' })
        return false
      }
      const to = email.to.trim()
      const res = await serverApi.recordExternalCommunication({
        url,
        idempotencyKey: crypto.randomUUID(),
        direction: 'sortante',
        channel: 'email',
        module,
        targetRef: ref,
        ...(email.sentAt ? { occurredAt: email.sentAt } : {}),
        ...(to ? { recipient: to } : {}),
        content: { ...(subject ? { subject } : {}), body }
      })
      if (!res?.data?.id) return false
      toast.add({ title: 'Courriel importé', type: 'success' })
      return true
    })
  }

  function editNote(id: number, note: string) {
    return run('note', async () => {
      if (!url) return false
      const res = await serverApi.patchActivity({
        url,
        id,
        patch: { operation: 'editNote', content: note.trim() }
      })
      return Boolean(res?.data?.id)
    })
  }

  async function deleteActivity(id: number) {
    if (!url) return false
    const res = await serverApi.deleteActivity({ url, id })
    if (!res) return false
    await refresh()
    return true
  }

  async function boostActivity(id: number, emoji: string | null) {
    if (!url) return
    const res = await serverApi.patchActivity({
      url,
      id,
      patch: { operation: 'setBoost', emoji }
    })
    if (res?.data) await refresh()
  }

  async function reportAiNote(id: number, reason?: string): Promise<boolean> {
    if (!url) return false
    const trimmed = reason?.trim()
    const res = await serverApi.patchActivity({
      url,
      id,
      patch: {
        operation: 'reportAiNote',
        ...(trimmed ? { reason: trimmed } : {})
      }
    })
    if (!res?.data?.id) {
      toast.add({
        title: 'Impossible de signaler cette réponse',
        type: 'error'
      })
      return false
    }
    toast.add({ title: 'Réponse signalée', type: 'success' })
    await refresh()
    return true
  }

  return {
    submitting,
    createNote,
    createAction,
    patchAction,
    saveTags,
    saveBucket,
    assignReferent,
    changeField,
    importEml,
    editNote,
    deleteActivity,
    boostActivity,
    reportAiNote,
    author: userLogin ? `@${loginFromEmail(userLogin)}` : ''
  }
}
