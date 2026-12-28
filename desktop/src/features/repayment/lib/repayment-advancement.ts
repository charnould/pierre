import type { Activity, RepaymentCaseFileActivity } from '@pierre/shared/activities'
import type { RepaymentCaseFile } from '@pierre/shared/repayment-case-file'

import { actionTimelineDate } from '@/shared/lib/activities/action-activity'
import { type CaseAssignment, deriveCaseAssignment } from '@/shared/lib/activities/case-activities'

import type { RepaymentActionId } from './repayment-action'
import { isRepaymentBucketId, type RepaymentBucketId } from './repayment-bucket'

export type RepaymentAdvancement = {
  bucket: RepaymentBucketId | null
  action: RepaymentActionId | null
}
export type RepaymentGestionnaireAssignment = CaseAssignment

export function sortRepaymentActivitiesDesc(activities: readonly Activity[]) {
  return [...activities].toSorted(
    (a, b) => actionTimelineDate(b).localeCompare(actionTimelineDate(a)) || b.id - a.id
  )
}

export function deriveRepaymentAdvancementFromSorted(
  activities: readonly Activity[]
): RepaymentAdvancement {
  let bucket: RepaymentBucketId | null = null
  let action: RepaymentActionId | null = null
  for (const row of activities) {
    if (bucket === null && row.type === 'changement' && row.subject === 'etape') {
      const v = typeof row.details.apres === 'string' ? row.details.apres : null
      if (v && isRepaymentBucketId(v)) bucket = v
    }
    if (action === null && row.type === 'tache' && row.status === 'termine') action = row.subject
    else if (action === null && row.type === 'message_sortant' && row.details.action)
      action = row.details.action
    if (bucket !== null && action !== null) break
  }
  return { bucket, action }
}

export function deriveRepaymentAdvancement(a: Activity[]) {
  return deriveRepaymentAdvancementFromSorted(sortRepaymentActivitiesDesc(a))
}
export function deriveRepaymentGestionnaireFromSorted(a: readonly Activity[]) {
  return deriveCaseAssignment(a)
}
export function deriveRepaymentGestionnaire(a: Activity[]) {
  return deriveCaseAssignment(sortRepaymentActivitiesDesc(a))
}

export function latestCaseFileActivity(rows: Activity[]): RepaymentCaseFileActivity | null {
  let latest: RepaymentCaseFileActivity | null = null
  for (const row of rows) {
    if (
      row.type === 'dossier_impayes' &&
      row.status !== 'cloture' &&
      (!latest || row.id > latest.id)
    )
      latest = row
  }
  return latest
}

export function parseRepaymentCaseFile(row: Activity): RepaymentCaseFile | null {
  return row.type === 'dossier_impayes' ? row.caseFile : null
}
