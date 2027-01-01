import type { Activity } from '@pierre/shared/activities'

import {
  canonicalizeCaseTags,
  normalizeCaseTagOptions,
  sameCaseTagSet
} from '@/shared/lib/activities/case-workflow-config'
import { repaymentSetup } from '@/shared/lib/instance-customization'
import type { ColumnValueStyle } from '@/shared/lib/ui-settings/tickets-table'

import { sortRepaymentActivitiesDesc } from './repayment-advancement'

export type RepaymentTagOption = { label: string; color: ColumnValueStyle }
export const REPAYMENT_TAG_COLOR: ColumnValueStyle = {
  bgColor: '#E8E8E8',
  textColor: '#333333'
}
export function repaymentTagOptions() {
  return normalizeCaseTagOptions(repaymentSetup().tags)
}
export function canonicalizeRepaymentTags(sel: readonly string[]) {
  return canonicalizeCaseTags(sel, repaymentTagOptions())
}
export function sameRepaymentTagSet(l: readonly string[], r: readonly string[]) {
  return sameCaseTagSet(l, r, repaymentTagOptions())
}
export function getRepaymentTagMeta(label: string): RepaymentTagOption {
  return {
    label,
    color: REPAYMENT_TAG_COLOR
  }
}

export function deriveRepaymentTagsFromSorted(activities: readonly Activity[]): string[] {
  const row = activities.find(
    (r) => r.type === 'changement' && r.subject === 'etiquettes' && Array.isArray(r.details.apres)
  )
  return row && row.type === 'changement' && Array.isArray(row.details.apres)
    ? canonicalizeRepaymentTags(row.details.apres)
    : []
}

export function deriveRepaymentTags(a: Activity[]) {
  return deriveRepaymentTagsFromSorted(sortRepaymentActivitiesDesc(a))
}
