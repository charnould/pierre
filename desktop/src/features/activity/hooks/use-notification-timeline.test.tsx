import { afterAll, beforeAll, describe, expect, test } from 'bun:test'

import { installDesktopTestDom, mockServerApi } from '@test/dom-harness'

import type { Activity } from '@/shared/types/activities'

import { useNotificationTimeline } from './use-notification-timeline'

let cleanupDom: () => void
beforeAll(() => {
  cleanupDom = installDesktopTestDom()
})
afterAll(() => cleanupDom())

function activity(id: number): Activity {
  return {
    id,
    createdAt: '2026-08-17T10:00:00',
    rattachement: 'tickets:REC-1',
    auteur: 'user:alice@pierre.test',
    id_client: null,
    id_locataire: null,
    id_lot: null,
    type: 'note.published',
    channel: null,
    mentions: [],
    contenu: JSON.stringify({ version: 1, text: 'hello' })
  }
}

describe('useNotificationTimeline', () => {
  test('keeps previous rows when a later refresh returns null', async () => {
    const { act } = await import('react')
    const { createRoot } = await import('react-dom/client')
    let payload: { data: Activity[] } | null = { data: [activity(1)] }
    const restore = mockServerApi({ getActivities: async () => payload as never })

    const renders: ReturnType<typeof useNotificationTimeline>[] = []
    function Harness() {
      renders.push(useNotificationTimeline('https://pierre.test', 'tickets', 'REC-1'))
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
})
