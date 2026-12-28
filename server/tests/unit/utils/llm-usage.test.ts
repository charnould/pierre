import { describe, expect, it } from 'bun:test'

import {
  type MeasuredRun,
  periodDays,
  projectTokens,
  summarizeUsage,
  USD_TO_EUR,
  usdToEur
} from '../../../../shared/llm-usage'
import { deltaSessionCounters, parseSessionCounters } from '../../../utils/llm-runs'

const ZONE = 'Europe/Paris'
const now = new Date('2024-03-15T12:00:00.000Z')

describe('session counters', () => {
  it('keeps only the consumption since the previous snapshot', () => {
    const before = parseSessionCounters({
      tokens: {
        input: 100,
        output: 20,
        cacheRead: 40,
        cacheWrite: 5,
        total: 165
      },
      cost: 0.2
    })
    const after = parseSessionCounters({
      tokens: {
        input: 130,
        output: 35,
        cacheRead: 40,
        cacheWrite: 8,
        total: 213
      },
      cost: 0.45,
      contextUsage: { tokens: 90, contextWindow: 200_000, percent: 0.045 }
    })
    expect(before && after && deltaSessionCounters(before, after)).toEqual({
      input: 30,
      output: 15,
      cacheRead: 0,
      cacheWrite: 3,
      total: 48,
      cost: 0.25,
      contextUsage: { tokens: 90, contextWindow: 200_000, percent: 0.045 }
    })
  })

  it('does not invent tokens when a snapshot is incomplete', () => {
    expect(parseSessionCounters({ tokens: { input: 1 } })).toBeNull()
    expect(parseSessionCounters({})).toBeNull()
  })
})

describe('usage projections & euro costs', () => {
  it('converts USD costs to EUR without rounding', () => {
    expect(usdToEur(null)).toBeNull()
    expect(usdToEur(1)).toBe(USD_TO_EUR)
    expect(usdToEur(0.1)).toBeCloseTo(0.092, 6)
  })

  it('generates inclusive calendar day keys across DST transitions', () => {
    const days = periodDays(new Date('2024-04-02T12:00:00.000Z'), '7d', ZONE)
    expect(days).toEqual([
      '2024-03-27',
      '2024-03-28',
      '2024-03-29',
      '2024-03-30',
      '2024-03-31',
      '2024-04-01',
      '2024-04-02'
    ])
  })

  it('projects tokens and euro costs for the current month and year from the first measured run', () => {
    const runs: MeasuredRun[] = [
      {
        startedAt: '2024-03-10T10:00:00.000Z',
        operation: 'chat',
        tokensTotal: 1000,
        costEur: 0.02
      },
      {
        startedAt: '2024-03-12T10:00:00.000Z',
        operation: 'workflow',
        tokensTotal: 500,
        costEur: 0.01
      },
      {
        startedAt: '2024-02-01T10:00:00.000Z',
        operation: 'automation',
        tokensTotal: 9000,
        costEur: 0.18
      },
      {
        startedAt: '2024-03-14T10:00:00.000Z',
        operation: 'chat',
        tokensTotal: null,
        costEur: null
      }
    ]
    const month = projectTokens(now, ZONE, runs, 'month')
    const year = projectTokens(now, ZONE, runs, 'year')
    expect(month.observedFrom).toBe('2024-03-10T10:00:00.000Z')
    expect(month.tokens).toBeGreaterThan(1500)
    expect(year.observedFrom).toBe('2024-02-01T10:00:00.000Z')
    expect(year.tokens).toBeGreaterThan(10500)

    const summary = summarizeUsage(now, ZONE, '7d', runs)
    expect(summary.monthTokens).toBe(1500)
    expect(summary.monthCostEur).toBeCloseTo(0.03, 6)
    expect(summary.monthCostProjectionEur).toBeGreaterThan(0.03)
    expect(summary.yearCostProjectionEur).toBeGreaterThan(0.21)
    expect(summary.costPerMillionTokensEur).toBeCloseTo(20, 4)
  })

  it('returns an unavailable projection when nothing was measured', () => {
    expect(projectTokens(now, ZONE, [], 'month')).toEqual({
      tokens: null,
      observedFrom: null
    })
    const summary = summarizeUsage(now, ZONE, '7d', [
      {
        startedAt: '2024-03-14T10:00:00.000Z',
        operation: 'chat',
        tokensTotal: null,
        costEur: null
      }
    ])
    expect(summary.monthTokens).toBeNull()
    expect(summary.monthCostEur).toBeNull()
    expect(summary.monthProjection).toBeNull()
    expect(summary.monthCostProjectionEur).toBeNull()
    expect(summary.costPerMillionTokensEur).toBeNull()
    expect(summary.daily.some((point) => point.tokens === null && point.costEur === null)).toBe(
      true
    )
  })

  it('keeps a real zero when the selected period has no treatment', () => {
    const summary = summarizeUsage(now, ZONE, '7d', [])
    expect(summary.monthTokens).toBe(0)
    expect(summary.monthCostEur).toBe(0)
    expect(summary.costPerMillionTokensEur).toBeNull()
    expect(summary.byOperation.map((item) => item.tokens)).toEqual([0, 0, 0, 0])
    expect(summary.byOperation.map((item) => item.costEur)).toEqual([0, 0, 0, 0])
  })
})
