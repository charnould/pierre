import { Database } from 'bun:sqlite'

import type { Activity } from '../../shared/activities'
import {
  applySentBucketEffectWithDb,
  type DeliveryStatus,
  scheduleBulkFallbackWithDb,
  settleBulkItemForStatusWithDb
} from './bulk/jobs'
import { handleRichRcsStatusWithDb } from './bulk/rich-rcs'
import { projectCommunicationStatusWithDb, type UpdateStatusInput } from './communications/status'
import { completeOutboundDispatchWithDb } from './communications/storage'
import { openDatastore } from './datastore-db'

let transitionHook: (() => void) | null = null

export const setDeliveryStatusHookForTests = (hook: (() => void) | null): void => {
  transitionHook = hook
}

const isFallbackStatus = (type: string | undefined, status: string): boolean =>
  status === 'failed' ||
  status === 'echoue' ||
  (type === 'courrier' && status === 'returned') ||
  (type === 'lrar' && (status === 'returned' || status === 'refused')) ||
  ((type === 'lre' || type === 'ere') &&
    (status === 'refused' || status === 'expired' || status === 'unclaimed'))

export const updateStatusWithDb = (
  db: Database,
  input: UpdateStatusInput
): { activity: Activity; fallbackScheduled: boolean; projected: boolean } => {
  const result = projectCommunicationStatusWithDb(db, input)
  completeOutboundDispatchWithDb(db, input.activity_id)
  if (!result.transition) {
    return { activity: result.activity, fallbackScheduled: false, projected: false }
  }

  transitionHook?.()
  const { activity, status, occurredAt } = result.transition
  if (status === 'sent' || status === 'envoye') applySentBucketEffectWithDb(db, activity)
  const deliveryStatus = status as DeliveryStatus
  const richConsumed = handleRichRcsStatusWithDb(db, activity, deliveryStatus, occurredAt)
  if (!richConsumed) {
    settleBulkItemForStatusWithDb(db, activity, deliveryStatus, occurredAt)
  }
  const failed = isFallbackStatus(input.type, status)
  const fallbackScheduled =
    !richConsumed && failed ? scheduleBulkFallbackWithDb(db, activity, occurredAt) : false
  return { activity, fallbackScheduled, projected: true }
}

export const settleDelivery = (input: UpdateStatusInput): { activity: Activity } => {
  const db = openDatastore()
  let result: ReturnType<typeof updateStatusWithDb>
  try {
    db.run('BEGIN IMMEDIATE')
    result = updateStatusWithDb(db, input)
    db.run('COMMIT')
  } catch (error) {
    if (db.inTransaction) db.run('ROLLBACK')
    throw error
  } finally {
    db.close()
  }
  if (result!.fallbackScheduled) {
    queueMicrotask(() => {
      void import('./bulk/scheduler/queue').then(({ armBulkScheduler }) => armBulkScheduler())
    })
  }
  return { activity: result!.activity }
}

export const updateStatus = (input: UpdateStatusInput): Activity => settleDelivery(input).activity
