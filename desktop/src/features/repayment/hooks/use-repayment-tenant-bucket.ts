import { useCallback, useMemo, useState } from 'react'

import type { TenantRepaymentRow } from '../lib/classify-tenants'
import { type RepaymentBucketId, resolveRepaymentBucket } from '../lib/repayment-bucket'

type OptimisticBuckets = Partial<Record<string, string>>

export function useRepaymentTenantBucket(rows: TenantRepaymentRow[]) {
  const [optimistic, setOptimistic] = useState<OptimisticBuckets>({})
  const persisted = useMemo(() => {
    const buckets = new Map<string, string>()
    for (const row of rows) {
      const value = row['bucket']
      if (typeof value === 'string') buckets.set(row.id_bail, value)
    }
    return buckets
  }, [rows])

  const getBucket = useCallback(
    (id_bail: string): RepaymentBucketId =>
      resolveRepaymentBucket(optimistic[id_bail] ?? persisted.get(id_bail)),
    [optimistic, persisted]
  )

  const setBucket = useCallback((id_bail: string, bucket: RepaymentBucketId) => {
    setOptimistic((prev) => ({ ...prev, [id_bail]: bucket }))
  }, [])

  const clearBucket = useCallback((id_bail: string, expected?: RepaymentBucketId) => {
    setOptimistic((prev) => {
      if (!(id_bail in prev)) return prev
      if (expected !== undefined && prev[id_bail] !== expected) return prev
      const next = { ...prev }
      delete next[id_bail]
      return next
    })
  }, [])

  return {
    clearBucket,
    getBucket,
    setBucket
  }
}
