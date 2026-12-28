import { afterAll, afterEach, beforeAll, describe, expect, mock, test } from 'bun:test'

import type { ActivityListItem, GetActivitiesParams } from '@pierre/shared/activities'
import { installDesktopTestDom, mockServerApi } from '@test/dom-harness'

import { useNotifications } from './use-notifications'

let cleanupDom: () => void
let restoreApi: (() => void) | undefined

beforeAll(() => {
  cleanupDom = installDesktopTestDom()
})

afterEach(() => {
  restoreApi?.()
  restoreApi = undefined
})

afterAll(() => cleanupDom())

function activityRow(id: number): ActivityListItem {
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
    occurredAt: '2026-07-26T10:00:00Z',
    updatedAt: null,
    author: '@agent',
    updatedBy: null,
    dueOn: null,
    channel: null,
    recipient: null,
    status: null,
    subject: null,
    content: 'coucou',
    details: null,
    mentions: [{ actor: '@alice', role: 'mention' }],
    idempotencyKey: null,
    externalId: null,
    my: { actor: '@alice', role: 'mention' },
    read: false,
    reaction: null,
    reactions: {}
  }
}

type NotificationsApi = ReturnType<typeof useNotifications>

/**
 * Renders `useNotifications` and records the object it returns on every render,
 * so a test can compare references across renders.
 */
async function renderNotifications(rows: ActivityListItem[], unreadOnly = false) {
  const { act } = await import('react')
  const { createRoot } = await import('react-dom/client')
  const requests: GetActivitiesParams[] = []

  restoreApi?.()
  restoreApi = mockServerApi({
    getActivities: async (params: GetActivitiesParams) => {
      requests.push(params)
      const offset = params.offset ?? 0
      const limit = params.limit ?? rows.length
      return { data: rows.slice(offset, offset + limit) }
    }
  })

  const renders: NotificationsApi[] = []

  function Harness() {
    renders.push(useNotifications('https://pierre.test', 'alice@pierre.test', true, unreadOnly))
    return null
  }

  const container = document.createElement('div')
  document.body.append(container)
  const root = createRoot(container)

  async function render() {
    await act(async () => {
      root.render(<Harness />)
    })
  }

  await render()
  await act(async () => {
    await renders[renders.length - 1]!.refresh()
  })

  return {
    renders,
    requests,
    render,
    last: () => renders[renders.length - 1]!,
    cleanup: async () => {
      await act(async () => {
        root.unmount()
      })
      container.remove()
    }
  }
}

describe('useNotifications referential identity', () => {
  test('returns the same object across a re-render with unchanged inputs', async () => {
    const harness = await renderNotifications([activityRow(1)])

    const before = harness.last()
    const rendersBefore = harness.renders.length

    await harness.render()

    // The re-render really happened...
    expect(harness.renders.length).toBeGreaterThan(rendersBefore)
    // ...and it handed back the very same object.
    expect(harness.last()).toBe(before)

    await harness.cleanup()
  })

  test('returns a new object when the underlying rows change', async () => {
    const harness = await renderNotifications([activityRow(1)])

    const before = harness.last()
    expect(before.rows).toHaveLength(1)

    restoreApi?.()
    restoreApi = mockServerApi({
      getActivities: async () => ({ data: [activityRow(1), activityRow(2)] })
    })

    const { act } = await import('react')
    await act(async () => {
      await before.refresh()
    })

    expect(harness.last()).not.toBe(before)
    expect(harness.last().rows).toHaveLength(2)
    expect(harness.last().unreadCount).toBe(2)

    await harness.cleanup()
  })
})

describe('useNotifications inbox paging', () => {
  test('sends unreadOnly and the first page of 50', async () => {
    const harness = await renderNotifications([activityRow(1)], true)

    expect(harness.requests[0]).toEqual({
      url: 'https://pierre.test',
      inbox: true,
      unreadOnly: true,
      limit: 50,
      offset: 0
    })

    await harness.cleanup()
  })
})

describe('useNotifications markAllRead', () => {
  test('patches every unread row then refreshes the inbox once', async () => {
    const harness = await renderNotifications([activityRow(1), activityRow(2)])
    const patchActivity = mock(async ({ id }: { id: number }) => ({
      data: activityRow(id)
    }))
    const getActivities = mock(async () => ({
      data: [activityRow(1), activityRow(2)]
    }))
    restoreApi?.()
    restoreApi = mockServerApi({ getActivities, patchActivity })

    const { act } = await import('react')
    await act(async () => {
      await harness.last().markAllRead()
    })

    expect(patchActivity).toHaveBeenCalledTimes(2)
    expect(getActivities).toHaveBeenCalledTimes(1)

    await harness.cleanup()
  })
})

describe('useNotifications toggleBoost', () => {
  test('patches setBoost even without an existing mention row match', async () => {
    const harness = await renderNotifications([activityRow(1)])
    const patchActivity = mock(async () => ({ data: activityRow(1) }))
    restoreApi?.()
    restoreApi = mockServerApi({
      getActivities: async () => ({ data: [activityRow(1)] }),
      patchActivity
    })

    const { act } = await import('react')
    await act(async () => {
      await harness.last().toggleBoost(1, '👍')
    })

    expect(patchActivity).toHaveBeenCalledWith(
      expect.objectContaining({
        id: 1,
        patch: { operation: 'setBoost', emoji: '👍' }
      })
    )

    await harness.cleanup()
  })
})
