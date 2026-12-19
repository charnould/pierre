import { useCallback, useRef, useState } from 'react'

import { serverApi } from '@/shared/api'
import { toast } from '@/shared/components/ui/toast'
import { type ActionDraft, buildActionActivity } from '@/shared/lib/activities/action-activity'
import {
  buildCaseAssignmentActivity,
  buildCaseBucketChangeActivity,
  buildCaseTagChangeActivity
} from '@/shared/lib/activities/case-activities'
import { parseEmlFile } from '@/shared/lib/activities/parse-eml'
import { type ActivityModule, loginFromEmail } from '@/shared/types/activities'
import type { OrgUser } from '@/shared/types/users'

export type CaseSubmissionKind = 'note' | 'action' | 'assignment' | 'bucket' | 'eml' | 'tags'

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

  const run = useCallback(
    async (kind: CaseSubmissionKind, task: () => Promise<boolean>): Promise<boolean> => {
      if (submissionRef.current) return false
      submissionRef.current = kind
      setSubmitting(kind)
      try {
        const ok = await task()
        if (ok) await refresh()
        return ok
      } catch {
        toast.add({ title: 'Impossible d’enregistrer la modification', type: 'error' })
        return false
      } finally {
        submissionRef.current = null
        setSubmitting(null)
      }
    },
    [refresh]
  )

  const createAction = useCallback(
    (draft: ActionDraft) =>
      run('action', async () => {
        if (!url || !serverApi.createActivity) return false
        const response = await serverApi.createActivity({
          url,
          ...buildActionActivity(module, ref, draft)
        })
        if (!response?.data?.id) return false
        toast.add({ title: 'Tâche créée', type: 'success' })
        return true
      }),
    [module, ref, run, url]
  )

  const patchAction = useCallback(
    async (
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
    ) =>
      run('action', async () => {
        if (!url || !serverApi.patchActivity) return false
        const response = await serverApi.patchActivity({ url, id, patch })
        return Boolean(response?.data?.id)
      }),
    [run, url]
  )

  const saveTags = useCallback(
    (tags: string[], previousTags: string[], comment: string, tagOptions?: readonly string[]) =>
      run('tags', async () => {
        if (!url || !serverApi.createActivity) return false
        const activity = buildCaseTagChangeActivity({
          module,
          ref,
          tags,
          previousTags,
          tagOptions,
          comment
        })
        const note = comment.trim()
        if (!activity && !note) return false
        const response = await serverApi.createActivity({
          url,
          ...(activity ?? {
            module,
            targetRef: ref,
            type: 'note' as const,
            content: note
          })
        })
        if (!response?.data?.id) return false
        toast.add({ title: activity ? 'Tags enregistrés' : 'Note enregistrée', type: 'success' })
        return true
      }),
    [module, ref, run, url]
  )

  const saveBucket = useCallback(
    (bucket: string, previousBucket: string | null, comment: string) =>
      run('bucket', async () => {
        if (!url || !serverApi.createActivity) return false
        const activity = buildCaseBucketChangeActivity({
          module,
          ref,
          bucket,
          previousBucket,
          comment
        })
        const note = comment.trim()
        if (!activity && !note) return false
        const response = await serverApi.createActivity({
          url,
          ...(activity ?? {
            module,
            targetRef: ref,
            type: 'note' as const,
            content: note
          })
        })
        if (!response?.data?.id) return false
        toast.add({ title: activity ? 'Panier enregistré' : 'Note enregistrée', type: 'success' })
        return true
      }),
    [module, ref, run, url]
  )

  const assignReferent = useCallback(
    (user: OrgUser, comment: string) =>
      run('assignment', async () => {
        if (!url || !serverApi.createActivity) return false
        const activity = buildCaseAssignmentActivity({
          module,
          ref,
          user,
          comment
        })
        if (!activity) return false
        const response = await serverApi.createActivity({ url, ...activity })
        if (!response?.data?.id) return false
        toast.add({ title: 'Référent affecté', type: 'success' })
        return true
      }),
    [module, ref, run, url]
  )

  const importEml = useCallback(
    (file: File) =>
      run('eml', async () => {
        if (!url || !serverApi.recordExternalCommunication) return false
        const email = await parseEmlFile(file)
        const subject = email?.subject.trim() ?? ''
        const body = email?.body.trim() ?? ''
        if (!email || (!subject && !body)) {
          toast.add({ title: 'Fichier .eml illisible', type: 'error' })
          return false
        }
        const to = email.to.trim()
        const response = await serverApi.recordExternalCommunication({
          url,
          idempotencyKey: crypto.randomUUID(),
          direction: 'sortante',
          channel: 'email',
          module,
          targetRef: ref,
          ...(email.sentAt ? { occurredAt: email.sentAt } : {}),
          ...(to ? { recipient: to } : {}),
          content: {
            ...(subject ? { subject } : {}),
            body
          }
        })
        if (!response?.data?.id) return false
        toast.add({ title: 'Courriel importé', type: 'success' })
        return true
      }),
    [module, ref, run, url]
  )

  const editNote = useCallback(
    (id: number, note: string) =>
      run('note', async () => {
        if (!url || !serverApi.patchActivity) return false
        const response = await serverApi.patchActivity({
          url,
          id,
          patch: { operation: 'editNote', content: note.trim() }
        })
        return Boolean(response?.data?.id)
      }),
    [run, url]
  )

  const deleteActivity = useCallback(
    async (id: number) => {
      if (!url || !serverApi.deleteActivity) return false
      const response = await serverApi.deleteActivity({ url, id })
      if (!response) return false
      await refresh()
      return true
    },
    [refresh, url]
  )

  const boostActivity = useCallback(
    async (id: number, emoji: string | null) => {
      if (!url || !serverApi.patchActivity) return
      const response = await serverApi.patchActivity({
        url,
        id,
        patch: { operation: 'setBoost', emoji }
      })
      if (response?.data) await refresh()
    },
    [refresh, url]
  )

  const reportAiNote = useCallback(
    async (id: number, reason?: string): Promise<boolean> => {
      if (!url || !serverApi.patchActivity) return false
      const trimmed = reason?.trim()
      const response = await serverApi.patchActivity({
        url,
        id,
        patch: { operation: 'reportAiNote', ...(trimmed ? { reason: trimmed } : {}) }
      })
      if (!response?.data?.id) {
        toast.add({ title: 'Impossible de signaler cette réponse', type: 'error' })
        return false
      }
      toast.add({ title: 'Réponse signalée', type: 'success' })
      await refresh()
      return true
    },
    [refresh, url]
  )

  return {
    submitting,
    createAction,
    patchAction,
    saveTags,
    saveBucket,
    assignReferent,
    importEml,
    editNote,
    deleteActivity,
    boostActivity,
    reportAiNote,
    author: userLogin ? `@${loginFromEmail(userLogin)}` : ''
  }
}
