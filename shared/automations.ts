import type { RecurrenceSchedule } from './schedule'

/** Lifecycle — does the scheduler pick this row up? */
export type AutomationLifecycleStatus = 'scheduled' | 'paused' | 'running'

/** Outcome of the last finished run. */
export type AutomationRunStatus = 'success' | 'error'

export type AutomationType = 'report'

type ReportAutomationConfig = {
  prompt: string
  maxReports: number
}

export type AutomationConfig = ReportAutomationConfig

type AutomationRecordBase = {
  id: string
  name: string
  description: string
  status: AutomationLifecycleStatus
  owner: string
  mentions: string[]
  schedule: RecurrenceSchedule
  nextRunAt: string | null
  lastRunAt: string | null
  lastRunStatus: AutomationRunStatus | null
  pinned?: boolean
}

export type AutomationRecord = AutomationRecordBase & {
  type: 'report'
  config: ReportAutomationConfig
}

export type CreateAutomationBody = {
  type: 'report'
  name: string
  description?: string
  mentions?: string[]
  schedule: RecurrenceSchedule
  prompt: string
  maxReports?: number
}

export type PatchAutomationBody = {
  name?: string
  description?: string
  mentions?: string[]
  status?: 'scheduled' | 'paused'
  schedule?: RecurrenceSchedule
  prompt?: string
  maxReports?: number
}
