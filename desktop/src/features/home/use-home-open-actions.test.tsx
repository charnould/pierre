import { afterAll, beforeAll, describe, expect, test } from 'bun:test'

import type { ActivityListItem, GetActivitiesParams } from '@/shared/types/activities'

import { installDesktopTestDom, mockServerApi } from '../../../test/dom-harness'
import { useHomeOpenActions } from './use-home-open-actions'

let cleanupDom: () => void
beforeAll(() => {
  cleanupDom = installDesktopTestDom()
})
afterAll(() => cleanupDom())

function openTaskRow(id: number, title: string): ActivityListItem {
  return {
    id,
    createdAt: '2026-09-17T08:00:00.000Z',
    rattachement: 'repayment:LOC-1',
    auteur: 'user:alice@exemple.fr',
    id_client: null,
    id_locataire: 'LOC-1',
    id_lot: null,
    type: 'task.created',
    channel: null,
    mentions: [],
    contenu: JSON.stringify({
      version: 1,
      task: {
        title,
        state: 'open',
        assignee: { id: 'user:alice@exemple.fr', label: 'Alice' },
        due_date: '2026-09-18'
      }
    }),
    threadId: `thread-${id}`,
    revision: 1,
    my: null,
    read: false,
    reaction: null
  }
}

type ActionsApi = ReturnType<typeof useHomeOpenActions>

async function renderActions(mineRows: ActivityListItem[], delegatedRows: ActivityListItem[]) {
  const { act } = await import('react')
  const { createRoot } = await import('react-dom/client')
  const requests: GetActivitiesParams[] = []

  const restoreApi = mockServerApi({
    getActivities: async (params: GetActivitiesParams) => {
      requests.push(params)
      const source = params.assignee === 'me' ? mineRows : delegatedRows
      const offset = params.offset ?? 0
      const limit = params.limit ?? source.length
      return { data: source.slice(offset, offset + limit) }
    }
  })

  const renders: ActionsApi[] = []

  function Harness() {
    renders.push(
      useHomeOpenActions({
        url: 'https://pierre.test',
        enabled: true,
        mineLimit: 5,
        delegatedLimit: 5
      })
    )
    return null
  }

  const container = document.createElement('div')
  document.body.append(container)
  const root = createRoot(container)
  await act(async () => {
    root.render(<Harness />)
  })
  await act(async () => {
    await Promise.resolve()
    await Promise.resolve()
  })

  return {
    requests,
    last: () => renders[renders.length - 1]!,
    act,
    cleanup: async () => {
      restoreApi()
      await act(async () => {
        root.unmount()
      })
      container.remove()
    }
  }
}

describe('useHomeOpenActions', () => {
  test('fetches the first page with the home excerpt limits', async () => {
    const mineRows = Array.from({ length: 8 }, (_, index) =>
      openTaskRow(index + 1, `Mine ${index + 1}`)
    )
    const delegatedRows = Array.from({ length: 3 }, (_, index) =>
      openTaskRow(index + 100, `Delegated ${index + 1}`)
    )
    const harness = await renderActions(mineRows, delegatedRows)
    try {
      expect(harness.last().mine.map((action) => action.contenu.task.title)).toEqual([
        'Mine 1',
        'Mine 2',
        'Mine 3',
        'Mine 4',
        'Mine 5'
      ])
      expect(harness.last().delegated).toHaveLength(3)
      expect(harness.last().hasMoreMine).toBe(true)
      expect(harness.last().hasMoreDelegated).toBe(false)
      expect(harness.requests.filter((request) => request.assignee === 'me')).toEqual([
        expect.objectContaining({ limit: 5, offset: 0, assignee: 'me' })
      ])
    } finally {
      await harness.cleanup()
    }
  })

  test('load more appends the next page', async () => {
    const mineRows = Array.from({ length: 8 }, (_, index) =>
      openTaskRow(index + 1, `Mine ${index + 1}`)
    )
    const harness = await renderActions(mineRows, [])
    try {
      await harness.act(async () => {
        await harness.last().loadMoreMine()
      })
      expect(harness.last().mine).toHaveLength(8)
      expect(harness.last().hasMoreMine).toBe(false)
      expect(harness.requests.filter((request) => request.assignee === 'me').at(-1)).toEqual(
        expect.objectContaining({ limit: 5, offset: 5, assignee: 'me' })
      )
    } finally {
      await harness.cleanup()
    }
  })
})
