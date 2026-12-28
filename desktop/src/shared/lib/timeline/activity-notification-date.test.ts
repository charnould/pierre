import { describe, expect, it } from 'bun:test'

import {
  formatInspectorTimelineDateline,
  formatTimelineGutterDate,
  localTodayIso,
  overdueDays
} from './activity-notification-date'

describe('localTodayIso & overdueDays', () => {
  it('formats local civil date and computes positive overdue days without UTC drift', () => {
    expect(localTodayIso(new Date(2026, 11, 22, 0, 15, 0))).toBe('2026-12-22')
    expect(overdueDays('2026-12-18', '2026-12-22')).toBe(4)
    expect(overdueDays('2026-12-22', '2026-12-22')).toBe(0)
    expect(overdueDays('2026-12-25', '2026-12-22')).toBe(0)
    expect(overdueDays(null, '2026-12-22')).toBe(0)
  })
})

describe('formatInspectorTimelineDateline', () => {
  it('joins day · padded clock and keeps civil dates without clock', () => {
    const date = new Date(2026, 7, 17, 9, 8, 0)
    expect(formatInspectorTimelineDateline(date.toISOString())).toBe('17/08/2026 · 09h08')
    expect(formatInspectorTimelineDateline('2026-08-17')).toBe('17/08/2026')
  })
})

describe('formatTimelineGutterDate', () => {
  it('omits year within referenceYear, adds 2-digit year outside, and exposes dayKey', () => {
    const sameYear = new Date(2026, 11, 20, 15, 12, 0)
    const gutter = formatTimelineGutterDate(sameYear.toISOString(), 2026)
    expect(gutter.day).toContain('20')
    expect(gutter.day).not.toContain('26')
    expect(gutter.time).toBe('15h12')
    expect(gutter.dayKey).toBe('2026-12-20')

    const priorYear = formatTimelineGutterDate('2025-10-14', 2026)
    expect(priorYear.day).toContain('25')
    expect(priorYear.time).toBeNull()
    expect(priorYear.dayKey).toBe('2025-10-14')
  })
})
