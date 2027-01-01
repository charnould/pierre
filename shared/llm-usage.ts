import type { ActivityModule } from './activities'
import { PROMPTS } from './prompts'
import { zonedDateParts } from './zoned-date'

export const LLM_OPERATIONS = ['chat', 'workflow', 'automation', 'mention'] as const
export type LlmOperation = (typeof LLM_OPERATIONS)[number]

export const LLM_RUN_STATUSES = ['success', 'error', 'aborted', 'timeout'] as const
export type LlmRunStatus = (typeof LLM_RUN_STATUSES)[number]

export const USAGE_PERIODS = ['7d', '30d', 'month', 'year'] as const
export type UsagePeriod = (typeof USAGE_PERIODS)[number]

export const LLM_OPERATION_LABELS: Record<LlmOperation, string> = {
  chat: 'Conversations',
  workflow: 'Générations',
  automation: 'Automatisations',
  mention: 'Mentions'
}

export const LLM_RUN_STATUS_LABELS: Record<LlmRunStatus, string> = {
  success: 'Réussi',
  error: 'Échec',
  aborted: 'Interrompu',
  timeout: 'Délai dépassé'
}

export const USAGE_PERIOD_LABELS: Record<UsagePeriod, string> = {
  '7d': '7 jours',
  '30d': '30 jours',
  month: 'Mois en cours',
  year: 'Année en cours'
}

export type LlmToolRecord = {
  name: string
  args: unknown
  result: unknown
  durationMs: number
  status: 'ok' | 'error'
}

export type LlmContextUsage = {
  tokens: number | null
  contextWindow: number
  percent: number | null
}

export type LlmCompactionRecord = {
  reason: 'manual' | 'threshold' | 'overflow' | 'unknown'
  status: 'success' | 'error' | 'aborted'
  tokensBefore: number | null
  estimatedTokensAfter: number | null
  error: string | null
}

export type LlmRunDetails = {
  convId: string | null
  configId: string
  userEmail: string | null
  automationId: string | null
  module?: ActivityModule | null
  provider: string | null
  model: string
  requestedModel?: string
  responseModels?: string[]
  reasoningEffort: string
  tokens: {
    input: number | null
    output: number | null
    cacheRead: number | null
    cacheWrite: number | null
  }
  cost: number | null
  providerCost?: number | null
  contextUsage?: LlmContextUsage | null
  retryCount?: number
  compactions?: LlmCompactionRecord[]
  reasoning: string
  error: string | null
  tools: LlmToolRecord[]
}

export const USD_TO_EUR = 0.92

export function usdToEur(usd: number | null | undefined): number | null {
  return usd == null ? null : usd * USD_TO_EUR
}

export type LlmRunSummary = {
  id: string
  startedAt: string
  operation: LlmOperation
  /** Compétence ou chatbot à l’origine du traitement. */
  configId: string
  status: LlmRunStatus
  durationMs: number
  tokensTotal: number | null
  costEur: number | null
  model: string
  reasoningEffort: string
  toolCount: number
}

/** « Générations · Synthèses ». Une conversation ou une compétence inconnue garde le libellé seul. */
export function llmRunLabel(run: Pick<LlmRunSummary, 'operation' | 'configId'>): string {
  const base = LLM_OPERATION_LABELS[run.operation]
  const prompt =
    run.operation === 'workflow' ? PROMPTS.find(({ id }) => id === run.configId) : undefined
  return prompt ? `${base} · ${prompt.label}` : base
}

export type LlmRun = LlmRunSummary & { details: LlmRunDetails }

type UsagePoint = {
  date: string
  tokens: number | null
  costEur: number | null
}
type UsageByOperation = {
  operation: LlmOperation
  tokens: number | null
  costEur: number | null
}

export type LlmUsageSummary = {
  period: UsagePeriod
  monthTokens: number | null
  monthCostEur: number | null
  monthProjection: number | null
  monthCostProjectionEur: number | null
  monthObservedFrom: string | null
  yearProjection: number | null
  yearCostProjectionEur: number | null
  yearObservedFrom: string | null
  costPerMillionTokensEur: number | null
  daily: UsagePoint[]
  byOperation: UsageByOperation[]
}

export type MeasuredRun = {
  startedAt: string
  operation: LlmOperation
  tokensTotal: number | null
  costEur: number | null
}

function offsetMs(date: Date, timeZone: string): number {
  const part = zonedDateParts(date, timeZone)
  const zonedAsUtc = Date.UTC(
    part.year,
    part.month - 1,
    part.day,
    part.hour,
    part.minute,
    part.second
  )
  return zonedAsUtc - date.getTime()
}

function zonedTime(
  year: number,
  month: number,
  day: number,
  timeZone: string,
  hour = 0,
  minute = 0,
  second = 0
): Date {
  const guess = Date.UTC(year, month - 1, day, hour, minute, second)
  const first = offsetMs(new Date(guess), timeZone)
  const corrected = offsetMs(new Date(guess - first), timeZone)
  return new Date(guess - corrected)
}

function calendarDate(date: Date, timeZone: string): { year: number; month: number; day: number } {
  const part = zonedDateParts(date, timeZone)
  return { year: part.year, month: part.month, day: part.day }
}

function formatCalendarDate(date: { year: number; month: number; day: number }): string {
  return `${date.year}-${String(date.month).padStart(2, '0')}-${String(date.day).padStart(2, '0')}`
}

export function dayKey(iso: string, timeZone: string): string {
  return formatCalendarDate(calendarDate(new Date(iso), timeZone))
}

function addDays(date: { year: number; month: number; day: number }, days: number) {
  const next = new Date(Date.UTC(date.year, date.month - 1, date.day + days))
  return {
    year: next.getUTCFullYear(),
    month: next.getUTCMonth() + 1,
    day: next.getUTCDate()
  }
}

function nextMonth(date: { year: number; month: number }) {
  return date.month === 12
    ? { year: date.year + 1, month: 1 }
    : { year: date.year, month: date.month + 1 }
}

export function periodRange(
  now: Date,
  period: UsagePeriod,
  timeZone: string
): { start: Date; end: Date } {
  const today = calendarDate(now, timeZone)
  const end = zonedTime(
    addDays(today, 1).year,
    addDays(today, 1).month,
    addDays(today, 1).day,
    timeZone
  )
  if (period === 'month') return { start: zonedTime(today.year, today.month, 1, timeZone), end }
  if (period === 'year') return { start: zonedTime(today.year, 1, 1, timeZone), end }
  const length = period === '7d' ? 6 : 29
  const startDay = addDays(today, -length)
  return {
    start: zonedTime(startDay.year, startDay.month, startDay.day, timeZone),
    end
  }
}

export function periodDays(now: Date, period: UsagePeriod, timeZone: string): string[] {
  const range = periodRange(now, period, timeZone)
  const todayKey = formatCalendarDate(calendarDate(now, timeZone))
  const days: string[] = []
  for (let cursor = calendarDate(range.start, timeZone); ; cursor = addDays(cursor, 1)) {
    const key = formatCalendarDate(cursor)
    if (key > todayKey) break
    days.push(key)
    if (key === todayKey) break
  }
  return days
}

function boundary(now: Date, timeZone: string, kind: 'month' | 'year') {
  const today = calendarDate(now, timeZone)
  const start =
    kind === 'month'
      ? zonedTime(today.year, today.month, 1, timeZone)
      : zonedTime(today.year, 1, 1, timeZone)
  const next = kind === 'month' ? nextMonth(today) : { year: today.year + 1, month: 1 }
  return { start, end: zonedTime(next.year, next.month, 1, timeZone) }
}

function sumMetric(
  runs: readonly MeasuredRun[],
  pick: (run: MeasuredRun) => number | null
): number | null {
  let sum = 0
  let count = 0
  for (const run of runs) {
    const value = pick(run)
    if (value != null) {
      sum += value
      count += 1
    }
  }
  if (count === 0) return runs.length === 0 ? 0 : null
  return sum
}

function projectMetric(
  now: Date,
  timeZone: string,
  runs: readonly MeasuredRun[],
  kind: 'month' | 'year',
  pick: (run: MeasuredRun) => number | null
): { value: number | null; observedFrom: string | null } {
  const range = boundary(now, timeZone, kind)
  const startMs = range.start.getTime()
  const endMs = range.end.getTime()
  let sum = 0
  let observedFrom: string | null = null
  for (const run of runs) {
    const value = pick(run)
    if (value == null) continue
    const started = new Date(run.startedAt).getTime()
    if (started < startMs || started >= endMs) continue
    sum += value
    if (observedFrom === null || run.startedAt < observedFrom) observedFrom = run.startedAt
  }
  if (observedFrom === null) return { value: null, observedFrom: null }
  const elapsed = Math.max(1, now.getTime() - new Date(observedFrom).getTime())
  const remaining = Math.max(0, endMs - now.getTime())
  return { value: sum + (sum / elapsed) * remaining, observedFrom }
}

export function projectTokens(
  now: Date,
  timeZone: string,
  runs: MeasuredRun[],
  kind: 'month' | 'year'
): { tokens: number | null; observedFrom: string | null } {
  const projection = projectMetric(now, timeZone, runs, kind, (run) => run.tokensTotal)
  return {
    tokens: projection.value == null ? null : Math.round(projection.value),
    observedFrom: projection.observedFrom
  }
}

export function summarizeUsage(
  now: Date,
  timeZone: string,
  period: UsagePeriod,
  runs: MeasuredRun[]
): LlmUsageSummary {
  const month = boundary(now, timeZone, 'month')
  const monthStartMs = month.start.getTime()
  const monthEndMs = month.end.getTime()
  const monthRuns = runs.filter((run) => {
    const started = new Date(run.startedAt).getTime()
    return started >= monthStartMs && started < monthEndMs
  })
  const monthTokenProjection = projectTokens(now, timeZone, runs, 'month')
  const yearTokenProjection = projectTokens(now, timeZone, runs, 'year')
  const monthCostProjection = projectMetric(now, timeZone, runs, 'month', (run) => run.costEur)
  const yearCostProjection = projectMetric(now, timeZone, runs, 'year', (run) => run.costEur)

  const range = periodRange(now, period, timeZone)
  const rangeStartMs = range.start.getTime()
  const rangeEndMs = range.end.getTime()
  const visible: MeasuredRun[] = []
  const runsByDay = new Map<string, MeasuredRun[]>()
  const runsByOp = new Map<LlmOperation, MeasuredRun[]>()

  for (const run of runs) {
    const started = new Date(run.startedAt).getTime()
    if (started < rangeStartMs || started >= rangeEndMs) continue
    visible.push(run)
    const key = dayKey(run.startedAt, timeZone)
    const dayBucket = runsByDay.get(key)
    if (dayBucket) dayBucket.push(run)
    else runsByDay.set(key, [run])
    const opBucket = runsByOp.get(run.operation)
    if (opBucket) opBucket.push(run)
    else runsByOp.set(run.operation, [run])
  }

  const daily: UsagePoint[] = periodDays(now, period, timeZone).map((date) => {
    const dayRuns = runsByDay.get(date) ?? []
    return {
      date,
      tokens: sumMetric(dayRuns, (run) => run.tokensTotal),
      costEur: sumMetric(dayRuns, (run) => run.costEur)
    }
  })

  const periodTokens = sumMetric(visible, (run) => run.tokensTotal)
  const periodCostEur = sumMetric(visible, (run) => run.costEur)
  const costPerMillionTokensEur =
    periodTokens != null && periodTokens > 0 && periodCostEur != null
      ? (periodCostEur / periodTokens) * 1_000_000
      : null

  return {
    period,
    monthTokens: sumMetric(monthRuns, (run) => run.tokensTotal),
    monthCostEur: sumMetric(monthRuns, (run) => run.costEur),
    monthProjection: monthTokenProjection.tokens,
    monthCostProjectionEur: monthCostProjection.value,
    monthObservedFrom: monthTokenProjection.observedFrom,
    yearProjection: yearTokenProjection.tokens,
    yearCostProjectionEur: yearCostProjection.value,
    yearObservedFrom: yearTokenProjection.observedFrom,
    costPerMillionTokensEur,
    daily,
    byOperation: LLM_OPERATIONS.map((operation) => {
      const opRuns = runsByOp.get(operation) ?? []
      return {
        operation,
        tokens: sumMetric(opRuns, (run) => run.tokensTotal),
        costEur: sumMetric(opRuns, (run) => run.costEur)
      }
    })
  }
}

export const LLM_PAGE_SIZE = 50
