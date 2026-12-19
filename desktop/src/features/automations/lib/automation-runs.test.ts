import { describe, expect, test } from 'bun:test'

import { buildAutomationRunEntries } from '@/features/automations/lib/automation-runs'
import { recordToAutomation } from '@/features/automations/lib/automation-types'
import type { Activity } from '@/shared/types/activities'
import type { AutomationRecord } from '@/shared/types/automations'

type ReportAutomationRecord = Extract<AutomationRecord, { type: 'report' }>

const REPORT_HTML = '<article class="report"><h1>Appels 2026</h1></article>'

function record(): ReportAutomationRecord {
  return {
    id: 'a1',
    type: 'report',
    name: 'Veille',
    description: '',
    status: 'scheduled',
    owner: 'admin@pierre.test',
    mentions: ['bob'],
    schedule: { frequency: 'weekly', days: [1], hour: 8, minute: 0 },
    nextRunAt: null,
    lastRunAt: null,
    lastRunStatus: null,
    config: { prompt: '', maxReports: 6 }
  }
}

function activity(subject: string, content: string): Activity {
  return {
    id: 42,
    threadId: null,
    module: 'automatisations',
    type: 'automatisation',
    targetRef: 'a1',
    id_bail: null,
    id_lot: null,
    id_reclamation: null,
    id_client: null,
    occurredAt: '2026-06-10T14:00:00Z',
    updatedAt: null,
    author: 'automatisation',
    updatedBy: null,
    dueOn: null,
    channel: null,
    recipient: null,
    status: null,
    subject,
    content,
    details: null,
    mentions: [],
    idempotencyKey: null,
    externalId: null
  }
}

describe('buildAutomationRunEntries', () => {
  test('reads titled report HTML from subject and content', () => {
    const automation = recordToAutomation(record(), 'admin@pierre.test')
    const [entry] = buildAutomationRunEntries(
      automation,
      [activity('Veille locative', REPORT_HTML)],
      6
    )

    expect(entry?.target).toMatchObject({
      kind: 'automation',
      activityId: 42,
      automationId: 'a1',
      title: 'Veille locative',
      content: REPORT_HTML
    })
  })

  test('does not invent HTML when the activity has empty content', () => {
    const automation = recordToAutomation(record(), 'admin@pierre.test')
    const [entry] = buildAutomationRunEntries(automation, [activity('Veille locative', '')], 6)

    const target = entry?.target
    if (!target || target.kind !== 'automation') throw new Error('expected an automation run')
    expect(target.title).toBe('Veille locative')
    expect(target.content ?? '').not.toMatch(/<article\b/i)
    expect(target.content).not.toBe(REPORT_HTML)
  })
})
