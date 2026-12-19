import { type CaseAssignment, deriveCaseAssignment } from '@/shared/lib/activities/case-activities'
import type { Activity } from '@/shared/types/activities'

import type { RepaymentActionId } from './repayment-action'
import { sortRepaymentActivitiesDesc } from './repayment-activity-order'
import { isRepaymentBucketId, type RepaymentBucketId } from './repayment-bucket'

export type RepaymentAdvancement = {
  bucket: RepaymentBucketId | null
  action: RepaymentActionId | null
}

export type RepaymentGestionnaireAssignment = CaseAssignment

export function deriveRepaymentAdvancementFromSorted(
  activities: readonly Activity[]
): RepaymentAdvancement {
  let bucket: RepaymentBucketId | null = null
  let action: RepaymentActionId | null = null

  for (const row of activities) {
    if (bucket === null && row.type === 'changement' && row.subject === 'etape') {
      const value = typeof row.details.apres === 'string' ? row.details.apres : null
      if (value && isRepaymentBucketId(value)) bucket = value
    }
    if (action === null && row.type === 'tache' && row.status === 'termine') {
      action = row.subject
    } else if (action === null && row.type === 'message_sortant' && row.details.action) {
      action = row.details.action
    }
    if (bucket !== null && action !== null) break
  }

  return { bucket, action }
}

export function deriveRepaymentAdvancement(activities: Activity[]): RepaymentAdvancement {
  return deriveRepaymentAdvancementFromSorted(sortRepaymentActivitiesDesc(activities))
}

/** Latest Pierre referent assignment from shared case activities. */
export function deriveRepaymentGestionnaireFromSorted(
  activities: readonly Activity[]
): RepaymentGestionnaireAssignment {
  return deriveCaseAssignment(activities)
}

export function deriveRepaymentGestionnaire(
  activities: Activity[]
): RepaymentGestionnaireAssignment {
  return deriveRepaymentGestionnaireFromSorted(sortRepaymentActivitiesDesc(activities))
}
