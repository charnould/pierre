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
  content: string
}

export type AutomationExecutor = (
  automation: AutomationRecord,
  context: { runToken: string; signal: AbortSignal }
) => Promise<ExecutorResult>

let activeExecutor: AutomationExecutor | null = executeAutomation
const activeRuns = new Map<string, AbortController>()

export function abortAutomationRun(id: string): void {
  activeRuns.get(id)?.abort()
}

/** Test / future agent hook. */
export function setAutomationExecutor(executor: AutomationExecutor): void {
  activeExecutor = executor
}

export function resetAutomationExecutor(): void {
  activeExecutor = null
}

function notifyRun(automation: AutomationRecord, result: ExecutorResult): void {
  const recipients = notificationRecipients(automation.owner, automation.mentions)
  createTrustedActivity({
    module: 'automatisations',
    targetRef: automation.id,
    type: 'automatisation',
    subject: automation.name,
    content: result.content,
    author: 'automatisation',
    recipients
  })
}

async function executeClaimed(
  id: string,
  runToken: string,
  options: { restorePaused?: boolean } = {}
): Promise<AutomationRecord | null> {
  const automation = getAutomationRaw(id)
  if (!automation) return null
  const executor = activeExecutor
  if (!executor) throw new AutomationsError('Automation executor is not configured', 'unavailable')
  const abort = new AbortController()
  activeRuns.set(id, abort)
  const heartbeat = setInterval(() => {
    try {
      if (!renewAutomationLease(id, runToken)) abort.abort()
    } catch {
      abort.abort()
    }
  }, 30_000)
  try {
    const result = await executor(automation, {
      runToken,
      signal: abort.signal
    })
    if (abort.signal.aborted || !renewAutomationLease(id, runToken)) {
      throw new Error('Automation lease lost')
    }
    notifyRun(automation, result)
    finalizeAutomationRun(id, runToken, 'success', options)
  } catch (error) {
    if (!abort.signal.aborted) {
      console.error('[automations.run]', error)
    }
    finalizeAutomationRun(id, runToken, 'error', options)
  } finally {
    if (activeRuns.get(id) === abort) activeRuns.delete(id)
    clearInterval(heartbeat)
  }
  return getAutomationRaw(id)
}

let schedulerActive = false

/** Reclaim crash-stuck `running` rows, then run all due automations. */
export async function runDueAutomations(): Promise<void> {
  if (!activeExecutor || schedulerActive) return
  schedulerActive = true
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
          const runToken = claimAutomation(id, dueBefore)
          if (runToken) await executeClaimed(id, runToken)
        })
      )
    }
  } finally {
    schedulerActive = false
  }
}

/** Manual run by owner or administrator — allowed while paused (restores paused, no next_run_at). */
export async function runAutomationNow(
  id: string,
  actor: CollaboratorActor
): Promise<AutomationRecord> {
  if (!activeExecutor) {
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
  const runToken = claimAutomationManual(id)
  if (!runToken) {
    throw new AutomationsError('Automation already running', 'conflict')
  }
  const result = await executeClaimed(id, runToken, { restorePaused })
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
