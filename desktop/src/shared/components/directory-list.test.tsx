import { afterEach, beforeEach, describe, expect, test } from 'bun:test'

import { spyWindowTimers } from '@test/spy-window-timers'

import { BulkOperationsList } from '@/features/bulk/components/bulk-operations-list'

let previousApi: typeof window.api

beforeEach(() => {
  previousApi = window.api
  window.api = {
    getUsers: async () => ({ data: [] })
  } as unknown as typeof window.api
})

afterEach(() => {
  window.api = previousApi
})

describe('DirectoryListLoading', () => {
  test('waits 150ms before rendering the spinner and suppresses Empty and count while loading', async () => {
    const { act } = await import('react')
    const { createRoot } = await import('react-dom/client')

    const container = document.createElement('div')
    document.body.append(container)
    const root = createRoot(container)
    function renderList(loading: boolean) {
      return act(async () => {
        root.render(
          <BulkOperationsList
            url="https://example.test"
            bulkOperations={[]}
            loading={loading}
            query=""
            normalizedQuery=""
            onQueryChange={() => {}}
            sortKey="modified_desc"
            onSortKeyChange={() => {}}
            onSelect={() => {}}
            onOpenReports={() => {}}
            onNew={() => {}}
          />
        )
      })
    }

    const timers = spyWindowTimers()
    try {
      await renderList(true)

      // No Empty flash, no count label, no spinner before 150ms
      expect(container.querySelector('[data-slot="empty"]')).toBeNull()
      expect(container.textContent).not.toContain('0 traitement')
      expect(container.querySelector('[data-directory-loading-spinner]')).toBeNull()
      const delayed = timers.scheduled.find((entry) => entry.delay === 150)
      expect(delayed).toBeTruthy()

      await act(async () => {
        delayed?.fn()
      })
      expect(container.querySelector('[data-directory-loading-spinner]')).not.toBeNull()

      // Once loaded with 0 items, Empty and count appear immediately
      await renderList(false)
      expect(container.querySelector('[data-directory-loading-spinner]')).toBeNull()
      expect(container.querySelector('[data-slot="empty"]')).not.toBeNull()
      expect(container.textContent).toContain('0 traitements')

      // Fast load (<150ms): leaving loading before timer fires cancels it without showing a spinner
      timers.scheduled.length = 0
      await renderList(true)
      const fastTimer = timers.scheduled.find((entry) => entry.delay === 150)
      expect(fastTimer?.cleared).toBe(false)

      await renderList(false)
      expect(fastTimer?.cleared).toBe(true)
      expect(container.querySelector('[data-directory-loading-spinner]')).toBeNull()
    } finally {
      timers.restore()
      await act(async () => root.unmount())
      container.remove()
    }
  })
})
