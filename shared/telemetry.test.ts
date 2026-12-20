import { describe, expect, it } from 'bun:test'

import {
  TELEMETRY_EVENT_RE,
  TELEMETRY_EVENTS,
  TELEMETRY_MAX_BATCH_SIZE,
  TelemetryBatchSchema
} from './telemetry'

describe('shared telemetry contract', () => {
  it('matches every built-in famille.brique event with TELEMETRY_EVENT_RE', () => {
    expect(TELEMETRY_EVENTS).toHaveLength(16)
    expect(new Set(TELEMETRY_EVENTS).size).toBe(TELEMETRY_EVENTS.length)
    for (const event of TELEMETRY_EVENTS) {
      expect(TELEMETRY_EVENT_RE.test(event), event).toBe(true)
    }
  })

  it('accepts future famille.brique events and unknown extra fields (forward-compatible)', () => {
    const parsed = TelemetryBatchSchema.safeParse({
      host: 'ia.bailleur.fr',
      version: '2.0',
      events: [
        {
          event: 'donnees.otto_sortant',
          createdAt: '2026-12-20T12:00:00Z',
          extraField: 'ignored'
        }
      ]
    })
    expect(parsed.success).toBe(true)
  })

  it('rejects malformed event tokens, timestamps, empty batches and oversized batches', () => {
    for (const badEvent of [
      '',
      'chat',
      'IA.discussion',
      'ia.discussion.extra',
      'ia.écrire',
      'ia.note locataire',
      '1a.note',
      'a.note',
      'ia.a',
      `ia.${'a'.repeat(33)}`
    ]) {
      expect(TELEMETRY_EVENT_RE.test(badEvent), badEvent).toBe(false)
    }

    expect(
      TelemetryBatchSchema.safeParse({
        host: 'ia.bailleur.fr',
        events: []
      }).success
    ).toBe(false)

    expect(
      TelemetryBatchSchema.safeParse({
        host: 'ia.bailleur.fr',
        events: [{ event: 'ia.discussion', createdAt: '2026-12-20T12:00:00.000Z' }]
      }).success
    ).toBe(false)

    expect(
      TelemetryBatchSchema.safeParse({
        host: 'ia.bailleur.fr',
        events: Array.from({ length: TELEMETRY_MAX_BATCH_SIZE + 1 }, () => ({
          event: 'ia.discussion',
          createdAt: '2026-12-20T12:00:00Z'
        }))
      }).success
    ).toBe(false)
  })
})
