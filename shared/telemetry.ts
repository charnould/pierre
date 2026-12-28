import { z } from 'zod'

import type { LlmRunSummary, LlmUsageSummary, UsagePeriod } from './llm-usage'

export const TELEMETRY_EVENT_RE = /^[a-z][a-z0-9_]{1,31}\.[a-z][a-z0-9_]{1,31}$/
export const TELEMETRY_MAX_BATCH_SIZE = 200

export const TELEMETRY_EVENTS = [
  'ia.discussion',
  'ia.generation',
  'ia.mention',
  'ia.automatisation',
  'activite.note',
  'activite.tache',
  'canal.rcs',
  'canal.sms',
  'canal.email',
  'canal.courrier',
  'canal.erp',
  'operation.campagne',
  'operation.collecte',
  'modele.carl',
  'modele.mario',
  'modele.dictee',
  'donnees.otto_entrant',
  'donnees.otto_sortant'
] as const

export type TelemetryEvent = (typeof TELEMETRY_EVENTS)[number]

const TelemetryBatchItemSchema = z.object({
  event: z.string().regex(TELEMETRY_EVENT_RE),
  createdAt: z.string().regex(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z$/)
})

export const TelemetryBatchSchema = z.object({
  host: z.string().trim().min(1).max(255),
  events: z.array(TelemetryBatchItemSchema).min(1).max(TELEMETRY_MAX_BATCH_SIZE)
})

export type TelemetryActivitySummary = {
  total: number
  today: number
  daily: Array<{ date: string; count: number }>
  byEvent: Array<{ event: string; count: number }>
}

export type AdminStatistics = {
  period: UsagePeriod
  activity: TelemetryActivitySummary
  llm: LlmUsageSummary
  runs: LlmRunSummary[]
  totalRuns: number
}
