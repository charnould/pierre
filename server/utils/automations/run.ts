import type { AutomationRecord } from '../../../shared/automations'
import { createTrustedActivity } from '../activities/write'
import {
  canManageCollaboratorResource,
  type CollaboratorActor,
  notificationRecipients
} from '../collaborator-access'
import { executeAutomation } from './execute'
import {
  AutomationsError,
  claimAutomation,
  claimAutomationManual,
  finalizeAutomationRun,
  getAutomation,
  getAutomationRaw,
  listDueAutomationIds,
  listStuckRunningIds,
  renewAutomationLease,
  stopRunningAutomation
} from './store'

type ExecutorResult = {
  kind: 'report'
  contenu: string
}

export type AutomationExecutor = (
  automation: AutomationRecord,
  context: { runToken: string; signal: AbortSignal }
) => Promise<ExecutorResult>

let active_executor: AutomationExecutor | null = executeAutomation
const active_runs = new Map<string, AbortController>()

export function abortAutomationRun(id: string): void {
  active_runs.get(id)?.abort()
}

/** Test / future agent hook. */
export function setAutomationExecutor(executor: AutomationExecutor): void {
  active_executor = executor
}

export function resetAutomationExecutor(): void {
  active_executor = null
}

function notify_run(automation: AutomationRecord, result: ExecutorResult): void {
  const recipients = notificationRecipients(automation.owner, automation.mentions)
  createTrustedActivity({
    module: 'automatisations',
    targetRef: automation.id,
    type: 'automatisation',
    subject: automation.name,
    content: result.contenu,
    author: 'automatisation',
    recipients
  })
}

async function execute_claimed(
  id: string,
  run_token: string,
  options: { restorePaused?: boolean } = {}
): Promise<AutomationRecord | null> {
  const automation = getAutomationRaw(id)
  if (!automation) return null
  const executor = active_executor
  if (!executor) throw new AutomationsError('Automation executor is not configured', 'unavailable')
  const abort = new AbortController()
  active_runs.set(id, abort)
  const heartbeat = setInterval(() => {
    try {
      if (!renewAutomationLease(id, run_token)) abort.abort()
    } catch {
      abort.abort()
    }
  }, 30_000)
  try {
    const result = await executor(automation, { runToken: run_token, signal: abort.signal })
    if (abort.signal.aborted || !renewAutomationLease(id, run_token)) {
      throw new Error('Automation lease lost')
    }
    notify_run(automation, result)
    finalizeAutomationRun(id, run_token, 'success', options)
  } catch (error) {
    if (!abort.signal.aborted) {
      console.error('[automations.run]', error)
    }
    finalizeAutomationRun(id, run_token, 'error', options)
  } finally {
    if (active_runs.get(id) === abort) active_runs.delete(id)
    clearInterval(heartbeat)
  }
  return getAutomationRaw(id)
}

let scheduler_active = false

/** Reclaim crash-stuck `running` rows, then run all due automations. */
export async function runDueAutomations(): Promise<void> {
  if (!active_executor || scheduler_active) return
  scheduler_active = true
  try {
    const dueBefore = new Date().toISOString()
    for (const stale of listStuckRunningIds(dueBefore)) {
      finalizeAutomationRun(stale.id, stale.run_token, 'error', {
        leaseExpiredBefore: dueBefore
      })
    }
    const due = listDueAutomationIds(dueBefore)
    for (let offset = 0; offset < due.length; offset += 4) {
      await Promise.all(
        due.slice(offset, offset + 4).map(async (id) => {
          const run_token = claimAutomation(id, dueBefore)
          if (run_token) await execute_claimed(id, run_token)
        })
      )
    }
  } finally {
    scheduler_active = false
  }
}

/** Manual run by owner or administrator — allowed while paused (restores paused, no next_run_at). */
export async function runAutomationNow(
  id: string,
  actor: CollaboratorActor
): Promise<AutomationRecord> {
  if (!active_executor) {
    throw new AutomationsError('Automation executor is not configured', 'unavailable')
  }
  const automation = getAutomationRaw(id)
  if (!automation) {
    throw new AutomationsError('Automation not found', 'not_found')
  }
  if (!canManageCollaboratorResource(automation.owner, actor)) {
    throw new AutomationsError('Forbidden', 'forbidden')
  }
  const restorePaused = automation.status === 'paused'
  if (automation.status === 'running') {
    throw new AutomationsError('Automation already running', 'conflict')
  }
  const run_token = claimAutomationManual(id)
  if (!run_token) {
    throw new AutomationsError('Automation already running', 'conflict')
  }
  const result = await execute_claimed(id, run_token, { restorePaused })
  if (!result) throw new AutomationsError('Automation not found', 'not_found')
  return result
}

export function stopAutomationRun(id: string, actor: CollaboratorActor): AutomationRecord {
  const automation = getAutomation(id, actor)
  if (!automation) {
    throw new AutomationsError('Automation not found', 'not_found')
  }
  if (!canManageCollaboratorResource(automation.owner, actor)) {
    throw new AutomationsError('Forbidden', 'forbidden')
  }
  abortAutomationRun(id)
  stopRunningAutomation(id)
  return getAutomation(id, actor)!
}
