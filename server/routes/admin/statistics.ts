import { z } from 'zod'

import { USAGE_PERIODS } from '../../../shared/llm-usage'
import type { AdminStatistics } from '../../../shared/telemetry'
import type { AuthContext } from '../../utils/authenticate-user'
import { getLlmRun, listLlmRuns, llmUsage } from '../../utils/llm-runs'
import { summarizeTelemetry } from '../../utils/telemetry'

const PeriodQuerySchema = z.object({
  period: z.enum(USAGE_PERIODS).default('30d'),
  offset: z.coerce.number().int().min(0).optional()
})

function readQuery(c: AuthContext) {
  return PeriodQuerySchema.safeParse({
    period: c.req.query('period'),
    offset: c.req.query('offset')
  })
}

export function getStatistics(c: AuthContext) {
  const parsed = readQuery(c)
  if (!parsed.success) {
    return c.json({ error: { code: 'invalid_query', message: 'Période invalide.' } }, 400)
  }
  const { period } = parsed.data
  const now = new Date()
  const { runs, total } = listLlmRuns(period, 0, now)
  const data: AdminStatistics = {
    period,
    activity: summarizeTelemetry(period, now),
    llm: llmUsage(period, now),
    runs,
    totalRuns: total
  }
  return c.json({ data })
}

export function listStatisticsRuns(c: AuthContext) {
  const parsed = readQuery(c)
  if (!parsed.success) {
    return c.json({ error: { code: 'invalid_query', message: 'Période invalide.' } }, 400)
  }
  return c.json({
    data: listLlmRuns(parsed.data.period, parsed.data.offset ?? 0)
  })
}

export function getStatisticsRun(c: AuthContext) {
  const run = getLlmRun(c.req.param('id') ?? '')
  if (!run) return c.json({ error: { code: 'not_found', message: 'Traitement introuvable.' } }, 404)
  return c.json({ data: run })
}
