import { describe, expect, test } from 'bun:test'

import { mockServerApi } from '@test/dom-harness'
import { act } from 'react'
import { createRoot } from 'react-dom/client'

import { useKnowledgeCatalog } from './use-knowledge-catalog'

describe('useKnowledgeCatalog', () => {
  test('loads the knowledge catalog once on mount without polling', async () => {
    let loads = 0
    const restore = mockServerApi({
      getAdminKnowledge: async () => {
        loads += 1
        return { data: { sources: [], coreDataTables: [], coreMeta: null } }
      }
    })

    function Probe() {
      useKnowledgeCatalog('https://pierre.test')
      return null
    }

    const host = document.createElement('div')
    document.body.append(host)
    const root = createRoot(host)
    try {
      await act(async () => {
        root.render(<Probe />)
        await Promise.resolve()
      })
      expect(loads).toBe(1)
      await act(async () => root.unmount())
      host.remove()
    } finally {
      restore()
    }
  })
})
