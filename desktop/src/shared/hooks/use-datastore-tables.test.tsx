import { afterAll, beforeAll, describe, expect, test } from 'bun:test'

import type { DatastoreTableStatus } from '@/shared/types/datastore-tables'

import { installDesktopTestDom, mockServerApi } from '../../../test/dom-harness'
import { useDatastoreTables } from './use-datastore-tables'

let cleanupDom: () => void
beforeAll(() => {
  cleanupDom = installDesktopTestDom()
})
afterAll(() => cleanupDom())

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))

const TABLES: DatastoreTableStatus[] = [{ name: 'travaux', exists: true }]

describe('useDatastoreTables', () => {
  test('refetches when the view becomes visible', async () => {
    const { act } = await import('react')
    const { createRoot } = await import('react-dom/client')

    let calls = 0
    const restore = mockServerApi({
      getDatastoreTables: async () => {
        calls += 1
        return { data: { tables: TABLES } }
      }
    })

    function Harness({ hidden }: { hidden: boolean }) {
      useDatastoreTables('https://pierre.test', !hidden)
      return null
    }

    const container = document.createElement('div')
    document.body.append(container)
    const root = createRoot(container)

    try {
      await act(async () => {
        root.render(<Harness hidden />)
      })
      await act(async () => {
        await sleep(0)
      })
      expect(calls).toBe(0)

      await act(async () => {
        root.render(<Harness hidden={false} />)
      })
      await act(async () => {
        await sleep(0)
      })
      expect(calls).toBe(1)

      await act(async () => {
        root.unmount()
      })
      container.remove()
    } finally {
      restore()
    }
  })
})
