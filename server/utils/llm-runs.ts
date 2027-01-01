import type { ActivityModule } from '../../shared/activities'
import {
  LLM_OPERATIONS,
  LLM_PAGE_SIZE,
  LLM_RUN_STATUSES,
  type LlmCompactionRecord,
  type LlmContextUsage,
  type LlmOperation,
  type LlmRun,
  type LlmRunDetails,
  type LlmRunStatus,
  type LlmRunSummary,
  type MeasuredRun,
  periodRange,
  summarizeUsage,
  type UsagePeriod,
  usdToEur
} from '../../shared/llm-usage'
import type { TelemetryEvent } from '../../shared/telemetry'
import { openDatastore, readDatastore } from './datastore-db'
import { timezone } from './setup-store'
import { recordTelemetry } from './telemetry'

const LLM_TELEMETRY_EVENT: Record<LlmOperation, TelemetryEvent> = {
  chat: 'ia.discussion',
  workflow: 'ia.generation',
  automation: 'ia.automatisation',
  mention: 'ia.mention'
}

export type SessionCounters = {
  input: number
  output: number
  cacheRead: number
  cacheWrite: number
  total: number
  cost: number | null
  contextUsage: LlmContextUsage | null
}

function number(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) ? value : null
}

export function parseSessionCounters(data: unknown): SessionCounters | null {
  if (!data || typeof data !== 'object') return null
  const record = data as Record<string, unknown>
  const tokens = record['tokens']
  if (!tokens || typeof tokens !== 'object') return null
  const source = tokens as Record<string, unknown>
  const input = number(source['input'])
  const output = number(source['output'])
  const total = number(source['total'])
  if (input == null || output == null || total == null) return null
  const rawContext =
    record['contextUsage'] && typeof record['contextUsage'] === 'object'
      ? (record['contextUsage'] as Record<string, unknown>)
      : null
  const contextWindow = rawContext ? number(rawContext['contextWindow']) : null
  return {
    input,
    output,
    cacheRead: number(source['cacheRead']) ?? 0,
    cacheWrite: number(source['cacheWrite']) ?? 0,
    total,
    cost: number(record['cost']),
    contextUsage:
      rawContext && contextWindow != null
        ? {
            tokens: number(rawContext['tokens']),
            contextWindow,
            percent: number(rawContext['percent'])
          }
        : null
  }
}

function clamp(after: number, before: number) {
  return Math.max(0, after - before)
}

export function deltaSessionCounters(
  before: SessionCounters,
  after: SessionCounters
): SessionCounters {
  return {
    input: clamp(after.input, before.input),
    output: clamp(after.output, before.output),
    cacheRead: clamp(after.cacheRead, before.cacheRead),
    cacheWrite: clamp(after.cacheWrite, before.cacheWrite),
    total: clamp(after.total, before.total),
    cost: before.cost != null && after.cost != null ? clamp(after.cost, before.cost) : null,
    contextUsage: after.contextUsage
  }
}

export function neutralError(error: unknown): string | null {
  const message = error instanceof Error ? error.message : typeof error === 'string' ? error : ''
  const clean = message.replace(/\s+/g, ' ').trim()
  return clean ? clean.slice(0, 300) : null
}

function jsonSafe(value: unknown): unknown {
  try {
    return JSON.parse(JSON.stringify(value ?? null)) as unknown
  } catch {
    return null
  }
}

const MAX_TOOL_PAYLOAD_CHARS = 4_000

function boundedJsonSafe(value: unknown): unknown {
  const safe = jsonSafe(value)
  if (safe === undefined || safe === null) return safe
  const serialized = typeof safe === 'string' ? safe : JSON.stringify(safe)
  if (!serialized || serialized.length <= MAX_TOOL_PAYLOAD_CHARS) return safe
  return `${serialized.slice(0, MAX_TOOL_PAYLOAD_CHARS)}… [tronqué, ${serialized.length} caractères]`
}

export type NewLlmRun = {
  operation: LlmOperation
  status: LlmRunStatus
  startedAt: string
  durationMs: number
  convId: string | null
  configId: string
  userEmail: string | null
  automationId: string | null
  module?: ActivityModule | null
  provider: string | null
  model: string
  responseModels: string[]
  reasoningEffort: string
  before: SessionCounters | null
  after: SessionCounters | null
  reasoning: string
  error: string | null
  tools: LlmRunDetails['tools']
  providerCost: number | null
  retryCount: number
  compactions: LlmCompactionRecord[]
}

export function recordLlmRun(input: NewLlmRun): void {
  const delta = input.before && input.after ? deltaSessionCounters(input.before, input.after) : null
  const details: LlmRunDetails = {
    convId: input.convId,
    configId: input.configId,
    userEmail: input.userEmail,
    automationId: input.automationId,
    ...(input.module !== undefined ? { module: input.module } : {}),
    provider: input.provider,
    model: input.responseModels.at(-1) ?? input.model,
    requestedModel: input.model,
    responseModels: input.responseModels,
    reasoningEffort: input.reasoningEffort,
    tokens: {
      input: delta?.input ?? null,
      output: delta?.output ?? null,
      cacheRead: delta?.cacheRead ?? null,
      cacheWrite: delta?.cacheWrite ?? null
    },
    cost: delta?.cost ?? null,
    providerCost: input.providerCost,
    contextUsage: input.after?.contextUsage ?? null,
    retryCount: input.retryCount,
    compactions: input.compactions,
    reasoning: input.reasoning,
    error: input.error,
    tools: input.tools.map((tool) => ({
      ...tool,
      args: boundedJsonSafe(tool.args),
      result: boundedJsonSafe(tool.result)
    }))
  }
  using db = openDatastore()
  db.run(
    `INSERT INTO llm_runs (
       id, started_at, operation, status, duration_ms, tokens_total, payload
     ) VALUES (?, ?, ?, ?, ?, ?, ?)`,
    [
      Bun.randomUUIDv7(),
      input.startedAt,
      input.operation,
      input.status,
      input.durationMs,
      delta?.total ?? null,
      JSON.stringify(details)
    ]
  )
  if (input.status === 'success') {
    recordTelemetry(LLM_TELEMETRY_EVENT[input.operation], db)
  }
}

type SummaryRow = {
  id: string
  started_at: string
  operation: string
  status: string
  duration_ms: number
  tokens_total: number | null
  cost_usd: number | null
  config_id: string | null
  model: string | null
  reasoning_effort: string | null
  tool_count: number | null
}

function operation(value: string): LlmOperation {
  return LLM_OPERATIONS.find((item) => item === value) ?? 'chat'
}

function status(value: string): LlmRunStatus {
  return LLM_RUN_STATUSES.find((item) => item === value) ?? 'error'
}

function summary(row: SummaryRow): LlmRunSummary {
  return {
    id: row.id,
    startedAt: row.started_at,
    operation: operation(row.operation),
    configId: row.config_id ?? '',
    status: status(row.status),
    durationMs: row.duration_ms,
    tokensTotal: row.tokens_total,
    costEur: usdToEur(number(row.cost_usd)),
    model: row.model ?? '',
    reasoningEffort: row.reasoning_effort ?? '',
    toolCount: row.tool_count ?? 0
  }
}

function bounds(period: UsagePeriod, now: Date) {
  const range = periodRange(now, period, timezone())
  return { start: range.start.toISOString(), end: range.end.toISOString() }
}

export function listLlmRuns(
  period: UsagePeriod,
  offset: number,
  now = new Date()
): { runs: LlmRunSummary[]; total: number } {
  const range = bounds(period, now)
  const { db } = readDatastore()
  const total =
    db
      .query<{ total: number }, [string, string]>(
        `SELECT COUNT(*) AS total FROM llm_runs WHERE started_at >= ? AND started_at < ?`
      )
      .get(range.start, range.end)?.total ?? 0
  const rows = db
    .query<SummaryRow, [string, string, number, number]>(
      `SELECT id, started_at, operation, status, duration_ms, tokens_total,
              COALESCE(json_extract(payload, '$.providerCost'), json_extract(payload, '$.cost')) AS cost_usd,
              json_extract(payload, '$.configId') AS config_id,
              json_extract(payload, '$.model') AS model,
              json_extract(payload, '$.reasoningEffort') AS reasoning_effort,
              json_array_length(json_extract(payload, '$.tools')) AS tool_count
       FROM llm_runs
       WHERE started_at >= ? AND started_at < ?
       ORDER BY started_at DESC
       LIMIT ? OFFSET ?`
    )
    .all(range.start, range.end, LLM_PAGE_SIZE, Math.max(0, offset))
  return { total, runs: rows.map(summary) }
}

export function getLlmRun(id: string): LlmRun | null {
  const { db } = readDatastore()
  const row = db
    .query<SummaryRow & { payload: string }, [string]>(
      `SELECT id, started_at, operation, status, duration_ms, tokens_total, payload,
              COALESCE(json_extract(payload, '$.providerCost'), json_extract(payload, '$.cost')) AS cost_usd,
              json_extract(payload, '$.configId') AS config_id,
              json_extract(payload, '$.model') AS model,
              json_extract(payload, '$.reasoningEffort') AS reasoning_effort,
              json_array_length(json_extract(payload, '$.tools')) AS tool_count
       FROM llm_runs WHERE id = ?`
    )
    .get(id)
  if (!row) return null
  return { ...summary(row), details: JSON.parse(row.payload) as LlmRunDetails }
}

export function llmUsage(period: UsagePeriod, now = new Date()) {
  const zone = timezone()
  const start = periodRange(now, 'year', zone).start.toISOString()
  const { db } = readDatastore()
  const rows = db
    .query<
      {
        started_at: string
        operation: string
        tokensTotal: number | null
        costUsd: number | null
      },
      [string]
    >(
      `SELECT started_at, operation, tokens_total AS tokensTotal,
              COALESCE(json_extract(payload, '$.providerCost'), json_extract(payload, '$.cost')) AS costUsd
       FROM llm_runs WHERE started_at >= ?`
    )
    .all(start)
  const runs: MeasuredRun[] = rows.map((row) => ({
    startedAt: row.started_at,
    operation: operation(row.operation),
    tokensTotal: row.tokensTotal,
    costEur: usdToEur(number(row.costUsd))
  }))
  return summarizeUsage(now, zone, period, runs)
}
