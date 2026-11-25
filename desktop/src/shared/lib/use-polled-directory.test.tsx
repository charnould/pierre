import { describe, expect, test } from 'bun:test'

import { spyWindowTimers } from '@test/spy-window-timers'
import { act } from 'react'
import { createRoot } from 'react-dom/client'

import { usePolledDirectory } from './use-polled-directory'

const flush = async () => {
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 0))
  })
}

describe('usePolledDirectory', () => {
  test('isolates scope keys atomically and keeps loading until first load completes', async () => {
    const snapshots: Array<{ loading: boolean; items: string[] }> = []
    let nextResult: Record<string, string[] | null> = {
      'https://a.test::alice': ['alpha', 'beta'],
      'https://b.test::alice': null,
      'https://b.test::bob': ['bob-only']
    }

    function Harness({ scopeKey, enabled = true }: { scopeKey: string | null; enabled?: boolean }) {
      const { items, loading } = usePolledDirectory<string>({
        scopeKey,
        enabled,
        intervalMs: 60_000,
        fetcher: async () => (scopeKey ? (nextResult[scopeKey] ?? null) : null)
      })
      snapshots.push({ loading, items })
      return (
        <div>
          <span data-loading>{loading ? 'yes' : 'no'}</span>
          <span data-items>{items.join(',')}</span>
        </div>
      )
    }

    const host = document.createElement('div')
    document.body.appendChild(host)
    const root = createRoot(host)

    try {
      // Unresolved scopeKey (e.g. before userLogin is ready) must not stay stuck in loading
      await act(async () => {
        root.render(<Harness scopeKey={null} />)
      })
      expect(host.querySelector('[data-loading]')?.textContent).toBe('no')
      expect(host.querySelector('[data-items]')?.textContent).toBe('')

      // Pausing polling before initial load completes keeps loading=true so lists behind modals don't flash Empty
      await act(async () => {
        root.render(<Harness scopeKey="https://a.test::alice" enabled={false} />)
      })
      expect(host.querySelector('[data-loading]')?.textContent).toBe('yes')
      expect(host.querySelector('[data-items]')?.textContent).toBe('')

      await act(async () => {
        root.render(<Harness scopeKey="https://a.test::alice" />)
      })
      await flush()

      expect(host.querySelector('[data-loading]')?.textContent).toBe('no')
      expect(host.querySelector('[data-items]')?.textContent).toBe('alpha,beta')

      // Switch to server B whose initial fetch fails (returns null) -> must not show server A's rows
      await act(async () => {
        root.render(<Harness scopeKey="https://b.test::alice" />)
      })
      await flush()

      expect(host.querySelector('[data-loading]')?.textContent).toBe('no')
      expect(host.querySelector('[data-items]')?.textContent).toBe('')

      // Switch user on same server -> isolates and fetches immediately
      await act(async () => {
        root.render(<Harness scopeKey="https://b.test::bob" />)
      })
      await flush()

      expect(host.querySelector('[data-items]')?.textContent).toBe('bob-only')

      // Re-enabling after failure refetches
      nextResult = { ...nextResult, 'https://b.test::alice': ['gamma'] }
      await act(async () => {
        root.render(<Harness scopeKey="https://b.test::alice" enabled={false} />)
      })
      await act(async () => {
        root.render(<Harness scopeKey="https://b.test::alice" enabled />)
      })
      await flush()

      expect(host.querySelector('[data-items]')?.textContent).toBe('gamma')
      expect(snapshots.some((snapshot) => snapshot.loading)).toBe(true)

      // Leaving a loaded scope and returning while paused must reset both rendered state and controller state
      await act(async () => {
        root.render(<Harness scopeKey={null} enabled={false} />)
      })
      await act(async () => {
        root.render(<Harness scopeKey="https://b.test::alice" enabled={false} />)
      })
      expect(host.querySelector('[data-loading]')?.textContent).toBe('yes')
      expect(host.querySelector('[data-items]')?.textContent).toBe('')
    } finally {
      await act(async () => {
        root.unmount()
      })
      host.remove()
    }
  })

  test('scopes resume freshness to disabled refreshes and reschedules on intervalMs change', async () => {
    let fetchCount = 0
    let latestRefresh: (() => Promise<void>) | null = null
    let latestSetItems: ((updater: (prev: string[]) => string[]) => void) | null = null

    function Harness({ scopeKey, enabled }: { scopeKey: string; enabled: boolean }) {
      const { items, refresh, setItems } = usePolledDirectory<string>({
        scopeKey,
        enabled,
        intervalMs: (rows) => (rows.includes('running') ? 3_000 : 15_000),
        fetcher: async () => {
          fetchCount += 1
          return [`fetch-${fetchCount}`]
        }
      })
      latestRefresh = refresh
      latestSetItems = setItems
      return <span data-items>{items.join(',')}</span>
    }

    const host = document.createElement('div')
    document.body.appendChild(host)
    const root = createRoot(host)

    const timers = spyWindowTimers((delay) => delay === 0)
    try {
      await act(async () => {
        root.render(<Harness scopeKey="https://a.test" enabled />)
      })
      await flush()
      expect(fetchCount).toBe(1)
      expect(timers.scheduled.map((entry) => entry.delay)).toEqual([15_000])

      // Dynamic interval transition reschedules timer to 3_000 without triggering an immediate extra fetch
      await act(async () => {
        latestSetItems?.(() => ['running'])
      })
      await flush()
      expect(fetchCount).toBe(1)
      expect(timers.scheduled[0]?.cleared).toBe(true)
      expect(timers.scheduled[1]?.delay).toBe(3_000)

      // Refreshing while enabled must not leave a marker that suppresses the next resume fetch
      await act(async () => {
        await latestRefresh?.()
      })
      expect(fetchCount).toBe(2)
      await act(async () => {
        root.render(<Harness scopeKey="https://a.test" enabled={false} />)
      })
      await act(async () => {
        root.render(<Harness scopeKey="https://a.test" enabled />)
      })
      await flush()
      expect(fetchCount).toBe(3)

      // Pausing (dialog opens), calling refresh() on save, then resuming right away -> only 1 fetch
      await act(async () => {
        root.render(<Harness scopeKey="https://a.test" enabled={false} />)
      })
      await act(async () => {
        await latestRefresh?.()
      })
      expect(fetchCount).toBe(4)

      await act(async () => {
        root.render(<Harness scopeKey="https://a.test" enabled />)
      })
      await flush()
      expect(fetchCount).toBe(4)

      // The successful disabled refresh marker is one-shot; a later resume refetches
      await act(async () => {
        root.render(<Harness scopeKey="https://a.test" enabled={false} />)
      })
      await act(async () => {
        root.render(<Harness scopeKey="https://a.test" enabled />)
      })
      await flush()
      expect(fetchCount).toBe(5)
    } finally {
      timers.restore()
      await act(async () => {
        root.unmount()
      })
      host.remove()
    }
  })

  test('refetches on resume when a failed disabled refresh follows a successful one', async () => {
    const responses: Array<string[] | null> = [['initial'], ['hydrated'], null, ['resumed']]
    let fetchIndex = 0
    let latestRefresh: (() => Promise<void>) | null = null

    function Harness({ enabled }: { enabled: boolean }) {
      const { items, refresh } = usePolledDirectory<string>({
        scopeKey: 'https://a.test',
        enabled,
        intervalMs: 60_000,
        fetcher: async () => responses[fetchIndex++] ?? null
      })
      latestRefresh = refresh
      return <span data-items>{items.join(',')}</span>
    }

    const host = document.createElement('div')
    document.body.appendChild(host)
    const root = createRoot(host)

    try {
      await act(async () => {
        root.render(<Harness enabled />)
      })
      await flush()
      expect(host.querySelector('[data-items]')?.textContent).toBe('initial')

      await act(async () => {
        root.render(<Harness enabled={false} />)
      })
      await act(async () => {
        await latestRefresh?.()
      })
      expect(host.querySelector('[data-items]')?.textContent).toBe('hydrated')
      await act(async () => {
        await latestRefresh?.()
      })
      expect(host.querySelector('[data-items]')?.textContent).toBe('hydrated')

      await act(async () => {
        root.render(<Harness enabled />)
      })
      await flush()
      expect(fetchIndex).toBe(4)
      expect(host.querySelector('[data-items]')?.textContent).toBe('resumed')
    } finally {
      await act(async () => {
        root.unmount()
      })
      host.remove()
    }
  })

  test('drops stale poll responses without clobbering state or timer armed by a newer refresh', async () => {
    const pending: Array<(rows: string[]) => void> = []
    let latestRefresh: (() => Promise<void>) | null = null

    function Harness() {
      const { items, refresh } = usePolledDirectory<string>({
        scopeKey: 'https://a.test',
        enabled: true,
        intervalMs: 15_000,
        fetcher: () =>
          new Promise<string[]>((resolve) => {
            pending.push(resolve)
          })
      })
      latestRefresh = refresh
      return <span data-items>{items.join(',')}</span>
    }

    const host = document.createElement('div')
    document.body.appendChild(host)
    const root = createRoot(host)

    const timers = spyWindowTimers((delay) => delay === 0)
    try {
      await act(async () => {
        root.render(<Harness />)
      })
      expect(pending).toHaveLength(1)

      // Trigger a newer refresh while the initial fetch is still in flight
      let refreshPromise: Promise<void> | undefined
      await act(async () => {
        refreshPromise = latestRefresh?.()
      })
      expect(pending).toHaveLength(2)

      // Newer refresh settles first -> sets items and arms timer #1
      await act(async () => {
        pending[1]?.(['fresh'])
        await refreshPromise
      })
      await flush()
      expect(host.querySelector('[data-items]')?.textContent).toBe('fresh')
      expect(timers.scheduled).toHaveLength(1)
      expect(timers.scheduled[0]?.cleared).toBe(false)

      // Stale initial fetch resolves late -> must not overwrite items or re-arm timer
      await act(async () => {
        pending[0]?.(['stale'])
      })
      await flush()
      expect(host.querySelector('[data-items]')?.textContent).toBe('fresh')
      expect(timers.scheduled).toHaveLength(1)
      expect(timers.scheduled[0]?.cleared).toBe(false)
    } finally {
      timers.restore()
      await act(async () => {
        root.unmount()
      })
      host.remove()
    }
  })

  test('executes poll cycles, retries on failure without dropping items, and cancels pending timer on refresh', async () => {
    const responses: Array<string[] | null> = [['idle'], ['running'], null, ['done']]
    let fetchIndex = 0
    let renderCount = 0
    let latestRefresh: (() => Promise<void>) | null = null

    function Harness() {
      renderCount += 1
      const { items, refresh } = usePolledDirectory<string>({
        scopeKey: 'https://a.test',
        enabled: true,
        intervalMs: (rows) => (rows.includes('running') ? 3_000 : 15_000),
        fetcher: async () => responses[fetchIndex++] ?? null
      })
      latestRefresh = refresh
      return <span data-items>{items.join(',')}</span>
    }

    const host = document.createElement('div')
    document.body.appendChild(host)
    const root = createRoot(host)

    const timers = spyWindowTimers((delay) => delay === 0)
    try {
      await act(async () => {
        root.render(<Harness />)
      })
      await flush()
      expect(host.querySelector('[data-items]')?.textContent).toBe('idle')
      expect(timers.scheduled.map((entry) => entry.delay)).toEqual([15_000])

      // Poll #1 fires -> returns 'running' -> arms 3_000ms timer directly
      const rendersBeforeSuccessfulPoll = renderCount
      await act(async () => {
        timers.scheduled[0]?.fn()
      })
      await flush()
      expect(host.querySelector('[data-items]')?.textContent).toBe('running')
      expect(timers.scheduled.map((entry) => entry.delay)).toEqual([15_000, 3_000])
      expect(renderCount).toBe(rendersBeforeSuccessfulPoll + 1)

      // Poll #2 fires and fails (null) -> keeps 'running' and still arms 3_000ms retry timer
      const rendersBeforeFailedPoll = renderCount
      await act(async () => {
        timers.scheduled[1]?.fn()
      })
      await flush()
      expect(host.querySelector('[data-items]')?.textContent).toBe('running')
      expect(timers.scheduled.map((entry) => entry.delay)).toEqual([15_000, 3_000, 3_000])
      expect(timers.scheduled[2]?.cleared).toBe(false)
      expect(renderCount).toBe(rendersBeforeFailedPoll)

      // Manual refresh while enabled cancels the pending 3_000ms timer and arms a fresh 15_000ms one
      await act(async () => {
        await latestRefresh?.()
      })
      await flush()
      expect(host.querySelector('[data-items]')?.textContent).toBe('done')
      expect(timers.scheduled[2]?.cleared).toBe(true)
      expect(timers.scheduled[3]?.delay).toBe(15_000)
      expect(timers.scheduled[3]?.cleared).toBe(false)
    } finally {
      timers.restore()
      await act(async () => {
        root.unmount()
      })
      host.remove()
    }
  })

  test('invalidates in-flight polls on pause and optimistic setItems without stalling timers', async () => {
    const pending: Array<(rows: string[] | null) => void> = []
    let latestSetItems: ((updater: (prev: string[]) => string[]) => void) | null = null

    function Harness({ enabled }: { enabled: boolean }) {
      const { items, loading, setItems } = usePolledDirectory<string>({
        scopeKey: 'https://a.test',
        enabled,
        intervalMs: (rows) => (rows.includes('running') ? 3_000 : 15_000),
        fetcher: () =>
          new Promise<string[] | null>((resolve) => {
            pending.push(resolve)
          })
      })
      latestSetItems = setItems
      return (
        <div>
          <span data-loading>{loading ? 'yes' : 'no'}</span>
          <span data-items>{items.join(',')}</span>
        </div>
      )
    }

    const host = document.createElement('div')
    document.body.appendChild(host)
    const root = createRoot(host)

    const timers = spyWindowTimers((delay) => delay === 0)
    try {
      await act(async () => {
        root.render(<Harness enabled />)
      })
      expect(pending).toHaveLength(1)

      // Pausing while initial fetch is in flight invalidates it -> late null does not break loading
      await act(async () => {
        root.render(<Harness enabled={false} />)
      })
      await act(async () => {
        pending[0]?.(null)
      })
      await flush()
      expect(host.querySelector('[data-loading]')?.textContent).toBe('yes')
      expect(host.querySelector('[data-items]')?.textContent).toBe('')

      // Resuming starts fetch #2; optimistic setItems while in flight drops stale fetch #2 and arms timer
      await act(async () => {
        root.render(<Harness enabled />)
      })
      expect(pending).toHaveLength(2)

      await act(async () => {
        latestSetItems?.(() => ['running'])
      })
      expect(host.querySelector('[data-items]')?.textContent).toBe('running')
      expect(timers.scheduled.map((entry) => entry.delay)).toEqual([3_000])

      await act(async () => {
        pending[1]?.(['stale-from-flight'])
      })
      await flush()
      expect(host.querySelector('[data-items]')?.textContent).toBe('running')
      expect(timers.scheduled).toHaveLength(1)
      expect(timers.scheduled[0]?.cleared).toBe(false)
    } finally {
      timers.restore()
      await act(async () => {
        root.unmount()
      })
      host.remove()
    }
  })
})
