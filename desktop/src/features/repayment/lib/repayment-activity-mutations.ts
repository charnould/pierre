import type { RepaymentNotificationChannel } from '@pierre/shared/notification-repayment'

import {
  buildCaseAssignmentActivity,
  buildCaseBucketChangeActivity,
  buildCaseTagChangeActivity
} from '@/shared/lib/activities/case-activities'
import type { CreateActivityBody } from '@/shared/types/activities'

import type { RepaymentBucketId } from './repayment-bucket'
import {
  canonicalizeRepaymentTags,
  repaymentTagOptions,
  sameRepaymentTagSet
} from './repayment-tags'

export type RepaymentMessageOptions = {
  subject?: string
  action?: string
  recipient?: string
  /** Communication déjà envoyée par une application extérieure à Pierre. */
  delivery?: 'external'
}

export function buildRepaymentMessageActivity(
  ref: string,
  comment: string,
  channel: RepaymentNotificationChannel,
  options?: RepaymentMessageOptions
): CreateActivityBody | null {
  const content = comment.trim()
  const subject = options?.subject?.trim() ?? ''
  const action = options?.action?.trim() ?? ''

  if (channel === 'email') {
    if (!action || (!subject && !content)) return null
  } else if (channel === 'rcs') {
    if (!action || !content) return null
  } else if (!content) {
    return null
  }

  if (channel === 'note') {
    return {
      module: 'impayes',
      targetRef: ref,
      type: 'note',
      content
    }
  }
  return null
}

export function buildRepaymentAssignmentActivity(
  ref: string,
  user: { login: string; email?: string },
  _previousHandle?: string | null,
  _origine?: 'manual',
  comment?: string
): CreateActivityBody | null {
  return buildCaseAssignmentActivity({
    module: 'impayes',
    ref,
    user,
    comment
  })
}

export type RepaymentAdvancementContext = {
  previousBucket: RepaymentBucketId | null
  id_bail?: string
}

export type RepaymentAdvancementOperation = {
  kind: 'bucket' | 'note'
  activity: CreateActivityBody
}

export function resolveAdvancementTenant<T extends { id_bail: string }>(
  rows: T[],
  selected: T | null,
  explicitId?: string
): { id_bail: string; row: T | null } | null {
  const leaseId = explicitId ?? selected?.id_bail
  if (!leaseId) return null
  const row =
    rows.find((entry) => entry.id_bail === leaseId) ??
    (selected?.id_bail === leaseId ? selected : null)
  return { id_bail: leaseId, row }
}

export function buildRepaymentAdvancementOperations({
  ref,
  bucket,
  comment,
  previousBucket
}: {
  ref: string
  bucket: RepaymentBucketId | null
  comment: string
} & Pick<RepaymentAdvancementContext, 'previousBucket'>): RepaymentAdvancementOperation[] {
  const operations: RepaymentAdvancementOperation[] = []
  const trimmedComment = comment.trim()

  if (bucket != null && bucket !== previousBucket) {
    const activity = buildCaseBucketChangeActivity({
      module: 'impayes',
      ref,
      bucket,
      previousBucket,
      comment: trimmedComment
    })
    if (!activity) return operations
    operations.push({
      kind: 'bucket',
      activity
    })
  }

  if (trimmedComment && operations.length === 0) {
    operations.push({
      kind: 'note',
      activity: {
        module: 'impayes',
        targetRef: ref,
        type: 'note',
        content: trimmedComment
      }
    })
  }

  return operations
}

export type RepaymentTagChangeOperation = {
  kind: 'tags' | 'note'
  activity: CreateActivityBody
}

export function buildRepaymentTagChangeOperations({
  ref,
  tags,
  previousTags,
  comment
}: {
  ref: string
  tags: readonly string[]
  previousTags: readonly string[]
  comment: string
}): RepaymentTagChangeOperation[] {
  const operations: RepaymentTagChangeOperation[] = []
  const nextTags = canonicalizeRepaymentTags(tags)
  const previous = canonicalizeRepaymentTags(previousTags)
  const trimmedComment = comment.trim()
  const tagsChanged = !sameRepaymentTagSet(nextTags, previous)

  if (tagsChanged) {
    const activity = buildCaseTagChangeActivity({
      module: 'impayes',
      ref,
      tags: nextTags,
      previousTags: previous,
      tagOptions: repaymentTagOptions(),
      comment: trimmedComment
    })
    if (!activity) return operations
    operations.push({
      kind: 'tags',
      activity
    })
  } else if (trimmedComment) {
    operations.push({
      kind: 'note',
      activity: {
        module: 'impayes',
        targetRef: ref,
        type: 'note',
        content: trimmedComment
      }
    })
  }

  return operations
}

export async function executeRepaymentTagChangeOperations(params: {
  operations: RepaymentTagChangeOperation[]
  createActivity: (activity: CreateActivityBody) => Promise<unknown>
}): Promise<boolean> {
  for (const operation of params.operations) {
    const res = await params.createActivity(operation.activity)
    if (!res) return false
  }
  return true
}

export async function executeRepaymentAdvancementOperations(params: {
  operations: RepaymentAdvancementOperation[]
  createActivity: (activity: CreateActivityBody) => Promise<unknown>
  onBucketStart?: () => void
  onBucketFail?: () => void
  onError?: (err: unknown) => void
}): Promise<{ allSucceeded: boolean; anySucceeded: boolean }> {
  let allSucceeded = true
  let anySucceeded = false

  for (const operation of params.operations) {
    if (operation.kind === 'bucket') params.onBucketStart?.()
    try {
      const res = await params.createActivity(operation.activity)
      if (res) {
        anySucceeded = true
      } else {
        allSucceeded = false
        if (operation.kind === 'bucket') params.onBucketFail?.()
      }
    } catch (err) {
      params.onError?.(err)
      allSucceeded = false
      if (operation.kind === 'bucket') params.onBucketFail?.()
    }
  }

  return { allSucceeded, anySucceeded }
}
