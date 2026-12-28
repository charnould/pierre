import { afterAll, beforeAll, describe, expect, test } from 'bun:test'

import type { Activity } from '@pierre/shared/activities'
import { installDesktopTestDom, mockServerApi } from '@test/dom-harness'

import { useNotificationTimeline } from './use-notification-timeline'

let cleanupDom: () => void
beforeAll(() => {
  cleanupDom = installDesktopTestDom()
})
afterAll(() => cleanupDom())

function activity(id: number): Activity {
  return {
    id,
    threadId: null,
    module: 'reclamations',
    type: 'note',
    targetRef: 'REC-1',
    id_bail: null,
    id_lot: null,
    id_reclamation: 'REC-1',
    id_client: null,
    occurredAt: '2026-08-17T10:00:00Z',
    updatedAt: null,
    author: '@alice',
    updatedBy: null,
    dueOn: null,
    channel: null,
    recipient: null,
    status: null,
    subject: null,
    content: 'hello',
    details: null,
    mentions: [],
    idempotencyKey: null,
    externalId: null
  }
}

describe('useNotificationTimeline', () => {
  test('keeps previous rows when a later refresh returns null', async () => {
    const { act } = await import('react')
    const { createRoot } = await import('react-dom/client')
    let payload: { data: Activity[] } | null = { data: [activity(1)] }
    const restore = mockServerApi({
      getActivities: async () => payload as never
    })

    const renders: ReturnType<typeof useNotificationTimeline>[] = []
    function Harness() {
      renders.push(useNotificationTimeline('https://pierre.test', 'reclamations', 'REC-1'))
      return null
    }
    const container = document.createElement('div')
    document.body.append(container)
    const root = createRoot(container)
    try {
      await act(async () => {
        root.render(<Harness />)
      })
      expect(renders.at(-1)!.rows).toEqual([activity(1)])

      payload = null
      await act(async () => {
        await renders.at(-1)!.refresh()
      })
      expect(renders.at(-1)!.rows).toEqual([activity(1)])

      await act(async () => {
        root.unmount()
      })
      container.remove()
    } finally {
      restore()
    }
  })

  test('exposes agentBusy and calls onAgentSettled when agentBusy returns to false', async () => {
    const { act } = await import('react')
    const { createRoot } = await import('react-dom/client')
    let payload: { data: Activity[]; agentBusy: boolean } = {
      data: [activity(1)],
      agentBusy: true
    }
    let settledCount = 0
    const restore = mockServerApi({
      getActivities: async () => payload as never
    })

    const renders: ReturnType<typeof useNotificationTimeline>[] = []
    function Harness() {
      renders.push(
        useNotificationTimeline('https://pierre.test', 'reclamations', 'REC-1', true, () => {
          settledCount += 1
        })
      )
      return null
    }
    const container = document.createElement('div')
    document.body.append(container)
    const root = createRoot(container)
    try {
      await act(async () => {
        root.render(<Harness />)
      })
      expect(renders.at(-1)!.agentBusy).toBe(true)
      expect(settledCount).toBe(0)

      payload = { data: [activity(1), activity(2)], agentBusy: false }
      await act(async () => {
        await renders.at(-1)!.refresh()
      })
      expect(renders.at(-1)!.agentBusy).toBe(false)
      expect(renders.at(-1)!.rows).toHaveLength(2)
      expect(settledCount).toBe(1)

      await act(async () => {
        root.unmount()
      })
      container.remove()
    } finally {
      restore()
    }
  })
})
