import { readDatastore } from '../../datastore-db'
import { registerBulkSchedulerWake } from '../jobs'
import {
  bulkClockOverridden,
  bulkNow,
  type Clock,
  type Job,
  processJob,
  setTransportClockForTests
} from './transport'

const RETRY_MS = 60_000
const BULK_CONCURRENCY = 6

async function runPool<T>(items: readonly T[], limit: number, worker: (item: T) => Promise<void>) {
  let cursor = 0
  const workers = Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (cursor < items.length) {
      const item = items[cursor++]!
      await worker(item)
    }
  })
  await Promise.all(workers)
}

let timer: ReturnType<typeof setTimeout> | null = null
let drainPromise: Promise<void> | null = null
let stopped = false

export function setBulkClockForTests(override: Clock | null): void {
  if (timer) clearTimeout(timer)
  timer = null
  if (override) stopped = false
  setTransportClockForTests(override)
}

export async function drainBulkJobs(now?: Date): Promise<void> {
  if (drainPromise) return drainPromise
  async function run(): Promise<void> {
    while (true) {
      let jobs: Job[]
      try {
        const { db } = readDatastore()
        jobs = db
          .query<Job, [string]>(
            `SELECT id, bulk_operation_id, execution_id, item_id, attempts,
                    activity_id, payload
             FROM bulk_jobs
             WHERE report_status = 'in_progress'
               AND run_at IS NOT NULL
               AND run_at <= ?
             ORDER BY run_at, id
             LIMIT 100`
          )
          .all((now ?? bulkNow()).toISOString())
      } catch (error) {
        console.error('[bulk] lecture impossible', error)
        return
      }
      if (jobs.length === 0) break
      await runPool(jobs, BULK_CONCURRENCY, (job) => processJob(job))
    }
  }
  drainPromise = run()
  try {
    await drainPromise
  } finally {
    drainPromise = null
    armBulkScheduler()
  }
}

export function armBulkScheduler(): void {
  if (timer) clearTimeout(timer)
  timer = null
  if (stopped || bulkClockOverridden()) return
  try {
    const { db } = readDatastore()
    const next =
      db
        .query<{ run_at: string }, []>(
          `SELECT run_at FROM bulk_jobs
           WHERE report_status = 'in_progress' AND run_at IS NOT NULL
           ORDER BY run_at LIMIT 1`
        )
        .get()?.run_at ?? null
    if (!next) return
    const delay = Math.min(
      2_147_483_647,
      Math.max(0, new Date(next).getTime() - bulkNow().getTime())
    )
    timer = setTimeout(() => {
      timer = null
      void drainBulkJobs()
    }, delay)
  } catch (error) {
    console.error('[bulk] réarmement impossible', error)
    timer = setTimeout(() => {
      timer = null
      armBulkScheduler()
    }, RETRY_MS)
  }
}

export function startBulkScheduler(): void {
  stopped = false
  void drainBulkJobs()
}

export function stopBulkScheduler(): void {
  stopped = true
  if (timer) clearTimeout(timer)
  timer = null
}

registerBulkSchedulerWake(armBulkScheduler)
