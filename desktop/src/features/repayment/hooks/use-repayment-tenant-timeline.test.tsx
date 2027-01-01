import { afterAll, afterEach, beforeAll, describe, expect, test } from 'bun:test'

import type { ActivityListItem } from '@pierre/shared/activities'
import type { LedgerMovementRow } from '@pierre/shared/ledger'
import { installDesktopTestDom, mockServerApi } from '@test/dom-harness'

import { invalidateRepaymentTimelineCache } from '../lib/repayment-timeline-cache'
import { useRepaymentTenantTimeline } from './use-repayment-tenant-timeline'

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

function deferred<T>() {
  let resolve!: (value: T) => void
  const promise = new Promise<T>((done) => {
    resolve = done
  })
  return { promise, resolve }
}

function timelineResponse(movements: LedgerMovementRow[]) {
  return {
    data: { movements, notifications: [], openActionEvents: [] },
    errors: { movements: false, notifications: false, openActions: false }
  }
}

describe('useRepaymentTenantTimeline', () => {
  test('forced refresh supersedes an older request', async () => {
    const { act } = await import('react')
    const { createRoot } = await import('react-dom/client')
    const url = 'https://hook-ordering.test'
    invalidateRepaymentTimelineCache(url, 'CLI-1', 'LOC-1')

    const requests = [
      deferred<ReturnType<typeof timelineResponse>>(),
      deferred<ReturnType<typeof timelineResponse>>()
    ]
    let requestIndex = 0
    restoreApi = mockServerApi({
      getRepaymentTimeline: () => requests[requestIndex++]!.promise
    })

    const renders: ReturnType<typeof useRepaymentTenantTimeline>[] = []
    function Harness() {
      renders.push(useRepaymentTenantTimeline(url, 'CLI-1', 'LOC-1'))
      return null
    }

    const container = document.createElement('div')
    document.body.append(container)
    const root = createRoot(container)
    await act(async () => {
      root.render(<Harness />)
    })
    expect(requestIndex).toBe(1)

    let forcedRefresh!: Promise<{
      ok: boolean
      movementsError: boolean
      notificationsError: boolean
      openActionsError: boolean
    }>
    await act(async () => {
      forcedRefresh = renders.at(-1)!.refresh({ force: true })
      await Promise.resolve()
    })
    expect(requestIndex).toBe(2)

    requests[1]!.resolve(
      timelineResponse([{ exigible_le: '2026-06-01', variation_dette_ttc_en_euros: 200 }])
    )
    await act(async () => {
      await forcedRefresh
    })
    expect(renders.at(-1)!.movements[0]?.exigible_le).toBe('2026-06-01')

    requests[0]!.resolve(
      timelineResponse([{ exigible_le: '2026-05-01', variation_dette_ttc_en_euros: 100 }])
    )
    await act(async () => {
      await Promise.resolve()
      await Promise.resolve()
    })
    expect(renders.at(-1)!.movements[0]?.exigible_le).toBe('2026-06-01')

    await act(async () => {
      root.unmount()
    })
    container.remove()
  })

  test('keeps displayed rows while a forced refresh is in flight', async () => {
    const { act } = await import('react')
    const { createRoot } = await import('react-dom/client')
    const { setRepaymentTimelineCache, repaymentTimelineCacheKey } =
      await import('../lib/repayment-timeline-cache')
    const url = 'https://keep-ready.test'
    invalidateRepaymentTimelineCache(url, 'CLI-1', 'LOC-1')
    setRepaymentTimelineCache(repaymentTimelineCacheKey(url, 'CLI-1', 'LOC-1'), {
      movements: [{ exigible_le: '2026-06-01', variation_dette_ttc_en_euros: 10 }],
      notifications: [
        {
          id: 7,
          threadId: null,
          module: 'impayes',
          type: 'note',
          targetRef: 'LOC-1',
          id_bail: 'LOC-1',
          id_lot: null,
          id_reclamation: null,
          id_client: 'CLI-1',
          occurredAt: '2026-08-17T10:00:00Z',
          updatedAt: null,
          author: '@bob',
          updatedBy: null,
          dueOn: null,
          channel: null,
          recipient: null,
          status: null,
          subject: null,
          content: 'Relance',
          details: null,
          mentions: [],
          idempotencyKey: null,
          externalId: null,
          my: null,
          read: true,
          reaction: null,
          reactions: {}
        }
      ],
      openActionEvents: [],
      movementsError: false,
      notificationsError: false,
      openActionsError: false
    })

    const pending = deferred<ReturnType<typeof timelineResponse>>()
    restoreApi = mockServerApi({
      getRepaymentTimeline: () => pending.promise
    })

    const renders: ReturnType<typeof useRepaymentTenantTimeline>[] = []
    function Harness() {
      renders.push(useRepaymentTenantTimeline(url, 'CLI-1', 'LOC-1'))
      return null
    }

    const container = document.createElement('div')
    document.body.append(container)
    const root = createRoot(container)
    await act(async () => {
      root.render(<Harness />)
    })
    expect(renders.at(-1)!.initialLoading).toBe(false)
    expect(renders.at(-1)!.notifications).toHaveLength(1)

    await act(async () => {
      void renders.at(-1)!.refresh({ force: true })
      await Promise.resolve()
    })
    expect(renders.at(-1)!.initialLoading).toBe(false)
    expect(renders.at(-1)!.refreshing).toBe(true)
    expect(renders.at(-1)!.notifications[0]?.id).toBe(7)

    pending.resolve(
      timelineResponse([{ exigible_le: '2026-07-01', variation_dette_ttc_en_euros: 20 }])
    )
    await act(async () => {
      await Promise.resolve()
      await Promise.resolve()
    })

    await act(async () => {
      root.unmount()
    })
    container.remove()
  })

  test('applyActivityPatch projects appended note and reaction events without loading', async () => {
    const { act } = await import('react')
    const { createRoot } = await import('react-dom/client')
    const { setRepaymentTimelineCache, repaymentTimelineCacheKey } =
      await import('../lib/repayment-timeline-cache')
    const url = 'https://apply-patch.test'
    invalidateRepaymentTimelineCache(url, 'CLI-1', 'LOC-1')
    const note: ActivityListItem = {
      id: 8,
      threadId: null,
      module: 'impayes',
      type: 'note',
      targetRef: 'LOC-1',
      id_bail: 'LOC-1',
      id_lot: null,
      id_reclamation: null,
      id_client: 'CLI-1',
      occurredAt: '2026-08-17T10:00:00Z',
      updatedAt: null,
      author: '@bob',
      updatedBy: null,
      dueOn: null,
      channel: null,
      recipient: null,
      status: null,
      subject: null,
      content: 'Relance',
      details: null,
      mentions: [],
      idempotencyKey: null,
      externalId: null,
      my: null,
      read: true,
      reaction: null,
      reactions: {}
    }
    setRepaymentTimelineCache(repaymentTimelineCacheKey(url, 'CLI-1', 'LOC-1'), {
      movements: [],
      notifications: [note],
      openActionEvents: [],
      movementsError: false,
      notificationsError: false,
      openActionsError: false
    })
    restoreApi = mockServerApi({
      getRepaymentTimeline: async () => ({
        data: { movements: [], notifications: [note], openActionEvents: [] },
        errors: { movements: false, notifications: false, openActions: false }
      })
    })

    const renders: ReturnType<typeof useRepaymentTenantTimeline>[] = []
    function Harness() {
      renders.push(useRepaymentTenantTimeline(url, 'CLI-1', 'LOC-1'))
      return null
    }
    const container = document.createElement('div')
    document.body.append(container)
    const root = createRoot(container)
    await act(async () => {
      root.render(<Harness />)
    })

    await act(async () => {
      renders.at(-1)!.applyActivityPatch({
        ...note,
        reaction: '👏',
        reactions: { '@alice': '👏' }
      })
    })
    expect(renders.at(-1)!.initialLoading).toBe(false)
    expect(renders.at(-1)!.notifications[0]?.reaction).toBe('👏')

    await act(async () => {
      renders.at(-1)!.applyActivityPatch({
        ...note,
        updatedAt: '2026-09-14T10:02:00Z',
        updatedBy: '@bob',
        content: 'Relance corrigée',
        reaction: '👏',
        reactions: { '@alice': '👏' }
      })
    })
    expect(renders.at(-1)!.notifications[0]).toMatchObject({
      id: 8,
      content: 'Relance corrigée',
      reaction: '👏'
    })

    await act(async () => {
      root.unmount()
    })
    container.remove()
  })
})
