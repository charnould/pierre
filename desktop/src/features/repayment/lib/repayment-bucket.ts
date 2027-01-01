import {
  departedPhase,
  RECLASSIFY_PHASE,
  resolveRepaymentPhase
} from '@pierre/shared/repayment-phases'

import {
  type CaseBucketOption,
  normalizeCaseBucketOptions
} from '@/shared/lib/activities/case-workflow-config'
import { repaymentSetup } from '@/shared/lib/instance-customization'

import type { TenantRepaymentRow } from './classify-tenants'

export { RECLASSIFY_PHASE }
export type RepaymentBucketId = string
export type RepaymentBucketSectionRows = {
  bucket: RepaymentBucketId
  rows: TenantRepaymentRow[]
}

export function repaymentBucketOptions(): CaseBucketOption[] {
  return normalizeCaseBucketOptions(
    repaymentSetup()
      .phases.map((p) => p.trim())
      .filter(Boolean)
      .map((p) => ({ id: p, label: p }))
  )
}

export function repaymentBucketIds() {
  return repaymentBucketOptions().map((o) => o.id)
}
export function defaultRepaymentPhase() {
  return repaymentBucketIds()[0] ?? RECLASSIFY_PHASE
}
export function departedRepaymentPhase() {
  return departedPhase(repaymentBucketIds())
}
function allBuckets() {
  return [...repaymentBucketOptions(), { id: RECLASSIFY_PHASE, label: RECLASSIFY_PHASE }]
}
export function isRepaymentBucketId(v: string): v is RepaymentBucketId {
  return allBuckets().some((o) => o.id === v)
}
export function getRepaymentBucketMeta(id: RepaymentBucketId): CaseBucketOption {
  return allBuckets().find((o) => o.id === id) ?? { id, label: id }
}
export function resolveRepaymentBucket(stored: string | undefined) {
  return resolveRepaymentPhase(stored, repaymentBucketIds())
}
export function isDepartedTenantRow(row: Record<string, unknown>) {
  return row['statut'] === 'ex-client'
}
export function resolveBucketForTenantRow(
  row: Record<string, unknown>,
  stored: string | undefined
) {
  return isDepartedTenantRow(row) ? departedRepaymentPhase() : resolveRepaymentBucket(stored)
}

export function groupRepaymentRowsByBucket(
  rows: TenantRepaymentRow[],
  getBucket: (row: TenantRepaymentRow) => RepaymentBucketId
): RepaymentBucketSectionRows[] {
  const ids = repaymentBucketIds()
  const map = new Map<RepaymentBucketId, TenantRepaymentRow[]>(ids.map((b) => [b, []]))
  const reclassify: TenantRepaymentRow[] = []
  for (const row of rows) (map.get(getBucket(row)) ?? reclassify).push(row)
  const sections = ids.map((bucket) => ({
    bucket,
    rows: map.get(bucket) ?? []
  }))
  if (reclassify.length > 0) sections.push({ bucket: RECLASSIFY_PHASE, rows: reclassify })
  return sections
}
