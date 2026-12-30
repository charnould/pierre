import { z } from 'zod'

import { DEFAULT_INTERNAL_CAPABILITIES, normalizeCapabilities } from '../../../shared/access'
import type { AutomationConfig, AutomationRecord } from '../../../shared/automations'
import type { RecurrenceSchedule } from '../../../shared/schedule'
import { CapabilitySchema } from '../_schema'
import { RecurrenceScheduleSchema } from '../schedule'

const StoredReportConfigSchema = z
  .object({
    prompt: z.string(),
    max_reports: z.number().int().positive().max(100),
    capabilities: z.array(CapabilitySchema).default([...DEFAULT_INTERNAL_CAPABILITIES])
  })
  .strict()

const StoredAutomationConfigSchema = StoredReportConfigSchema
const LifecycleStatusSchema = z.enum(['scheduled', 'paused', 'running'])
const RunStatusSchema = z.enum(['success', 'error']).nullable()
const StoredAutomationStateSchema = z
  .object({
    type: z.literal('report'),
    status: LifecycleStatusSchema,
    last_run_status: RunStatusSchema,
    schedule: RecurrenceScheduleSchema,
    config: StoredReportConfigSchema
  })
  .strict()

type AutomationState = Pick<
  AutomationRecord,
  'type' | 'status' | 'lastRunStatus' | 'schedule' | 'config'
>

export function storedAutomationConfig(config: AutomationConfig) {
  return StoredReportConfigSchema.parse({
    prompt: config.prompt,
    max_reports: config.maxReports,
    capabilities: normalizeCapabilities(config.capabilities, 'internal')
  })
}

export function parseStoredAutomationConfig(raw: unknown): AutomationConfig {
  const stored = StoredAutomationConfigSchema.parse(raw)
  return {
    prompt: stored.prompt,
    maxReports: stored.max_reports,
    capabilities: normalizeCapabilities(stored.capabilities, 'internal')
  }
}

export function parseStoredRecurrenceSchedule(raw: string): RecurrenceSchedule {
  return RecurrenceScheduleSchema.parse(JSON.parse(raw))
}

export function parseStoredAutomationState(raw: unknown): AutomationState {
  const stored = StoredAutomationStateSchema.parse(raw)
  return {
    type: stored.type,
    status: stored.status,
    lastRunStatus: stored.last_run_status,
    schedule: stored.schedule,
    config: {
      prompt: stored.config.prompt,
      maxReports: stored.config.max_reports,
      capabilities: normalizeCapabilities(stored.config.capabilities, 'internal')
    }
  }
}
